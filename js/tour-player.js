/**
 * Tour Player: state machine for step-by-step code tours.
 *
 * Modes
 *   idle     no tour running (stage closed)
 *   playing  steps auto-advance; body sentences reveal over time
 *   paused   manual stepping; clicking code / boxes opens a detour
 *   detour   explaining what the user clicked; "복귀" restores the paused step
 *
 * Rendering is delegated to TourStage. Viewer access goes through `actions`:
 *   buildScene(target)         -> Promise<scene|null>  code: { file|symbol, line, lines, marks }
 *                                                      diagram: { view, nodes }
 *   prepareStage()             -> { viewerEl, panZoom }  (viewer borrowed by the stage)
 *   releaseStage()             -> void                   (after the stage closes)
 *   currentViewId()            -> string
 *   lookupSymbol(token)        -> project symbol record | null
 *   getCodeContext(file, line) -> string (AI context)
 *   getNodeInfo(id)            -> node info | null
 */

import { TourStage, splitSentences } from './tour-stage.js';

const MIN_STEP_MS = 7000;
const MAX_STEP_MS = 17000;

function stepDurationMs(step) {
  const len = String(step?.text || '').length + String(step?.title || '').length;
  return Math.max(MIN_STEP_MS, Math.min(MAX_STEP_MS, 4800 + len * 80));
}

export class TourPlayer {
  constructor({ launcherEl, highlighter = null, actions = {} }) {
    this.launcherEl = launcherEl;
    this.actions = actions;

    this.data = null;
    this.tours = [];
    this.tour = null;
    this.stepIdx = 0;
    this.mode = 'idle';
    this.resumeAfterDetour = false;
    this.detourStack = [];
    this.aiCache = new Map();
    this.aiAbort = null;

    this.timer = null;
    this.sentenceTimers = [];
    this.stepStartedAt = 0;
    this.stepRemainingMs = 0;
    this.applySeq = 0;

    this.stage = new TourStage({
      highlighter,
      isSymbol: (tok) => this._isSymbol(tok),
      lookupSymbol: (tok) => this.actions.lookupSymbol?.(tok) || null,
      onTokenClick: (tok) => this.handleUserTarget({ kind: 'code', token: tok }),
      onControl: (ctl, ds) => this._onControl(ctl, ds),
      onHoverHold: (held) => this._onHoverHold(held)
    });
    this.hoverHeld = false;

    this.menuEl = null;
    this._bindLauncher();
    this._bindKeys();
  }

  /* ---------- public API ---------- */

  setData(data, highlighter = null) {
    this.stop();
    this.data = data;
    if (highlighter) this.stage.highlighter = highlighter;
    this.tours = Array.isArray(data?.tours) ? data.tours.filter((t) => t && Array.isArray(t.steps) && t.steps.length) : [];
    this.aiCache.clear();
    if (this.launcherEl) this.launcherEl.hidden = this.tours.length === 0;
  }

  isActive() {
    return this.mode !== 'idle';
  }

  start(tourId) {
    const tour = this.tours.find((t) => t.id === tourId) || this.tours[0];
    if (!tour) return;
    this._closeMenu();
    this.tour = tour;
    this.detourStack = [];
    const { viewerEl, panZoom } = this.actions.prepareStage?.() || {};
    this.stage.open({ tourTitle: tour.title, viewerEl, panZoom });
    this.mode = 'playing';
    this._goToStep(0);
  }

  async stop() {
    this._clearTimers();
    this._abortAi();
    const wasActive = this.mode !== 'idle';
    this.tour = null;
    this.mode = 'idle';
    this.detourStack = [];
    if (wasActive) {
      await this.stage.close();
      this.actions.releaseStage?.();
    }
  }

  play() {
    if (!this.tour) return;
    if (this.mode === 'detour') {
      this.returnToTour({ resume: true });
      return;
    }
    const atEnd = this.stepRemainingMs <= 0 && this.stepIdx === this.tour.steps.length - 1;
    this.mode = 'playing';
    if (atEnd) {
      this._goToStep(0);
      return;
    }
    this._startTimer(this.stepRemainingMs > 0 ? this.stepRemainingMs : stepDurationMs(this._step()));
    this._scheduleSentences();
    this._syncChrome();
  }

  pause() {
    if (this.mode !== 'playing') return;
    this._pauseTimer();
    this.mode = 'paused';
    this.stage.revealAllSentences();
    this._showStepCopy({ keepCopy: true });
    this._syncChrome();
  }

  next() {
    if (!this.tour || this.mode === 'detour') return;
    if (this.stepIdx >= this.tour.steps.length - 1) {
      this._pauseTimer();
      this.stepRemainingMs = 0;
      this.mode = 'paused';
      this.stage.revealAllSentences();
      this._syncChrome();
      return;
    }
    this._goToStep(this.stepIdx + 1);
  }

  prev() {
    if (!this.tour || this.mode === 'detour' || this.stepIdx <= 0) return;
    this._goToStep(this.stepIdx - 1);
  }

  /**
   * The user clicked something while a tour is active.
   * target: { kind: 'code', token } | { kind: 'node', id }
   */
  async handleUserTarget(target) {
    if (!this.tour || this.mode === 'idle' || !target) return;
    if (target.kind === 'code' && !this._isSymbol(target.token)) return;
    if (this.mode === 'playing') {
      this._pauseTimer();
      this.hoverHeld = false;
      this.resumeAfterDetour = true;
    } else if (this.mode === 'paused') {
      this.resumeAfterDetour = false;
    }
    this.mode = 'detour';
    this._abortAi();

    const info = this._describeTarget(target);
    const entry = { target, info, scene: null, ai: { state: 'none', text: '' } };
    const cacheKey = this._aiCacheKey(target);
    if (this.aiCache.has(cacheKey)) entry.ai = { state: 'done', text: this.aiCache.get(cacheKey) };
    this.detourStack.push(entry);

    this._syncChrome();
    this._renderDetourCopy();
    const seq = ++this.applySeq;
    entry.scene = await this._buildDetourScene(target);
    if (seq !== this.applySeq || this.mode !== 'detour') return;
    if (entry.scene) await this.stage.showScene(entry.scene);
  }

  async backOneDetour() {
    if (this.mode !== 'detour' || this.detourStack.length < 2) return;
    this._abortAi();
    this.detourStack.pop();
    const top = this.detourStack[this.detourStack.length - 1];
    this._renderDetourCopy();
    const seq = ++this.applySeq;
    const scene = top.scene || await this._buildDetourScene(top.target);
    if (seq === this.applySeq && scene) await this.stage.showScene(scene);
  }

  async returnToTour({ resume = null } = {}) {
    if (!this.tour || this.mode !== 'detour') return;
    this._abortAi();
    this.detourStack = [];
    const shouldPlay = resume === null ? this.resumeAfterDetour : resume;
    this.mode = shouldPlay ? 'playing' : 'paused';
    this._syncChrome();
    this._showStepCopy({ revealAll: !shouldPlay });
    await this._applyCurrentScene();
    if (shouldPlay && this.mode === 'playing') {
      this._startTimer(this.stepRemainingMs > 0 ? this.stepRemainingMs : stepDurationMs(this._step()));
      this._scheduleSentences();
    }
  }

  /* ---------- step flow ---------- */

  _step() {
    return this.tour?.steps?.[this.stepIdx] || null;
  }

  async _goToStep(idx) {
    if (!this.tour) return;
    this.hoverHeld = false;
    this._clearTimers();
    this.stepIdx = Math.max(0, Math.min(idx, this.tour.steps.length - 1));
    this.stepRemainingMs = stepDurationMs(this._step());
    this.stepMissing = false;
    this._syncChrome();
    this._showStepCopy({ revealAll: this.mode !== 'playing' });
    const seq = this.applySeq + 1;
    await this._applyCurrentScene();
    if (seq !== this.applySeq || !this.tour) return;
    if (this.mode === 'playing') {
      this._startTimer(this.stepRemainingMs);
      this._scheduleSentences();
    }
  }

  async _applyCurrentScene() {
    const seq = ++this.applySeq;
    const step = this._step();
    if (!step) return;
    let scene = null;
    try {
      scene = await this.actions.buildScene?.(step);
    } catch {
      scene = null;
    }
    if (seq !== this.applySeq) return;
    const wantsVisual = !!(step.file || step.symbol || step.view || (step.nodes && step.nodes.length));
    if (!scene && wantsVisual && (step.file || step.symbol)) {
      this.stepMissing = true;
      this._showStepCopy({ keepCopy: true });
    }
    if (scene) await this.stage.showScene(scene);
  }

  _showStepCopy({ revealAll = false, keepCopy = false } = {}) {
    const step = this._step();
    if (!step) return;
    const sentences = splitSentences(step.text);
    const html = this.stage.stepCopyHtml({
      stepNo: this.stepIdx + 1,
      total: this.tour.steps.length,
      title: step.title || sentences[0] || '',
      sentences: step.title ? sentences : sentences.slice(1),
      hint: this.mode === 'paused' ? '코드의 심볼이나 다이어그램 박스를 누르면 이 흐름에 맞춰 이어서 설명합니다.' : '',
      warn: this.stepMissing ? '이 단계의 코드 위치를 찾지 못했습니다. 로컬 폴더를 연결하면 열릴 수 있습니다.' : ''
    });
    if (keepCopy) {
      // Update hint / warning without replaying the headline animation
      const inner = this.stage.copyEl.querySelector('.ks-copy-inner');
      if (inner) {
        const tmp = document.createElement('div');
        tmp.innerHTML = html;
        inner.querySelectorAll('.ks-hint, .ks-warn').forEach((el) => el.remove());
        tmp.querySelectorAll('.ks-warn, .ks-hint').forEach((el) => {
          inner.appendChild(el);
          this.stage._fadeUp(el);
        });
        return;
      }
    }
    this.stage.showCopy(html).then(() => {
      if (revealAll) setTimeout(() => this.stage.revealAllSentences(), 450);
    });
  }

  _scheduleSentences() {
    this.sentenceTimers.forEach(clearTimeout);
    this.sentenceTimers = [];
    const hidden = this.stage.copyEl.querySelectorAll('[data-in="later"]:not([data-shown])').length;
    if (!hidden) return;
    const window = Math.max(1200, this.stepRemainingMs * 0.55);
    const gap = window / (hidden + 1);
    for (let i = 1; i <= hidden; i += 1) {
      this.sentenceTimers.push(setTimeout(() => {
        if (this.mode === 'playing') this.stage.revealNextSentence();
      }, 900 + gap * i));
    }
  }

  _startTimer(ms) {
    if (this.timer) clearTimeout(this.timer);
    this.stepRemainingMs = ms;
    this.stepStartedAt = Date.now();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.stepRemainingMs = 0;
      if (this.mode === 'playing') this.next();
    }, ms);
    this.stage.syncSegmentProgress(this.stepIdx, stepDurationMs(this._step()), ms, true);
  }

  _pauseTimer() {
    if (this.timer) {
      const elapsed = Date.now() - this.stepStartedAt;
      this.stepRemainingMs = Math.max(0, this.stepRemainingMs - elapsed);
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.sentenceTimers.forEach(clearTimeout);
    this.sentenceTimers = [];
    if (this.tour) this.stage.syncSegmentProgress(this.stepIdx, stepDurationMs(this._step()), this.stepRemainingMs, false);
  }

  _clearTimers() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.sentenceTimers.forEach(clearTimeout);
    this.sentenceTimers = [];
  }

  _syncChrome() {
    if (!this.tour) return;
    const total = this.tour.steps.length;
    this.stage.renderSegments(total, this.stepIdx, { locked: this.mode === 'detour' });
    if (!this.timer) {
      this.stage.syncSegmentProgress(this.stepIdx, stepDurationMs(this._step()), this.stepRemainingMs, false);
    }
    this.stage.setControls({
      mode: this.mode,
      canPrev: this.stepIdx > 0,
      canNext: this.stepIdx < total - 1
    });
  }

  /** Hold the step timer while the user reads a hover card, then resume. */
  _onHoverHold(held) {
    if (held) {
      if (this.mode !== 'playing' || this.hoverHeld) return;
      this.hoverHeld = true;
      this._pauseTimer();
      return;
    }
    if (!this.hoverHeld) return;
    this.hoverHeld = false;
    if (this.mode === 'playing' && !this.timer) {
      this._startTimer(this.stepRemainingMs > 0 ? this.stepRemainingMs : 1200);
      this._scheduleSentences();
    }
  }

  _onControl(ctl, ds) {
    if (ctl === 'exit') this.stop();
    else if (ctl === 'prev') this.prev();
    else if (ctl === 'next') this.next();
    else if (ctl === 'toggle') (this.mode === 'playing' ? this.pause() : this.play());
    else if (ctl === 'return') this.returnToTour();
    else if (ctl === 'detour-back') this.backOneDetour();
    else if (ctl === 'ask') this._askAi();
    else if (ctl === 'goto' && this.mode !== 'detour') {
      const idx = parseInt(ds.step, 10);
      if (Number.isInteger(idx)) this._goToStep(idx);
    }
  }

  /* ---------- detours ---------- */

  _isSymbol(tok) {
    if (!tok) return false;
    return !!(this.data?.symbols?.[tok] || this.actions.lookupSymbol?.(tok));
  }

  async _buildDetourScene(target) {
    try {
      if (target.kind === 'node') {
        return await this.actions.buildScene?.({ view: this.actions.currentViewId?.(), nodes: [target.id] });
      }
      return await this.actions.buildScene?.({ symbol: target.token, detour: true });
    } catch {
      return null;
    }
  }

  _renderDetourCopy() {
    const entry = this.detourStack[this.detourStack.length - 1];
    if (!entry) return;
    const step = this._step();
    this.stage.showCopy(this.stage.detourCopyHtml({
      trail: this.detourStack.map((d) => d.info.name),
      info: entry.info,
      stepLabel: `${this.stepIdx + 1}. ${step?.title || ''}`,
      ai: entry.ai,
      canAsk: this._aiAvailable() && entry.ai.state !== 'loading' && entry.ai.state !== 'done',
      canBack: this.detourStack.length > 1
    }));
  }

  _describeTarget(target) {
    const symbols = this.data?.symbols || {};
    const step = this._step();

    if (target.kind === 'node') {
      const node = this.actions.getNodeInfo?.(target.id) || {};
      const items = [];
      for (const sec of (node.sections || [])) {
        for (const it of (sec.items || [])) {
          if (items.length < 3) items.push(it);
        }
      }
      return {
        name: node.title || target.id,
        kind: '다이어그램 박스',
        location: node.path || node.meta || '',
        lines: [node.summary, ...items].filter(Boolean),
        relation: Array.isArray(step?.nodes) && step.nodes.includes(target.id) ? '지금 단계에서 강조한 박스입니다.' : ''
      };
    }

    const tok = target.token;
    const sym = symbols[tok];
    const rec = this.actions.lookupSymbol?.(tok) || null;
    const lines = [];
    if (Array.isArray(sym?.how)) lines.push(...sym.how);
    else if (rec?.doc) lines.push(rec.doc);
    if (!lines.length) lines.push('이 심볼에 대한 설명이 JSON에 없습니다. 오른쪽 코드에서 정의를 확인하세요.');
    return {
      name: tok,
      kind: sym?.kind || rec?.kind || '심볼',
      location: sym?.file || rec?.file || '',
      sig: sym?.sig || rec?.sig || '',
      lines,
      relation: this._symbolRelation(tok, step)
    };
  }

  _symbolRelation(tok, step) {
    const symbols = this.data?.symbols || {};
    const focus = step?.symbol || (step?.marks || []).find((m) => symbols[m]);
    if (!focus) return '';
    if (focus === tok) return `지금 단계에서 짚고 있는 \`${tok}\`입니다.`;
    const fromFocus = symbols[focus]?.related || [];
    const toFocus = symbols[tok]?.related || [];
    if (fromFocus.includes(tok) && toFocus.includes(focus)) return `지금 단계의 \`${focus}\`와 서로 연결된 심볼입니다.`;
    if (fromFocus.includes(tok)) return `지금 단계의 \`${focus}\`가 사용하는 심볼입니다.`;
    if (toFocus.includes(focus)) return `지금 단계의 \`${focus}\`를 사용하는 쪽입니다.`;
    return '';
  }

  _aiCacheKey(target) {
    const t = target.kind === 'node' ? `node:${target.id}` : `code:${target.token}`;
    return `${this.tour?.id || ''}#${this.stepIdx}#${t}`;
  }

  _aiAvailable() {
    return typeof window.__ARCH_TOUR_EXPLAIN__ === 'function'
      && (typeof window.__ARCH_TOUR_EXPLAIN_READY__ !== 'function' || window.__ARCH_TOUR_EXPLAIN_READY__());
  }

  _abortAi() {
    if (this.aiAbort) {
      try { this.aiAbort.abort(); } catch { /* ignore */ }
    }
    this.aiAbort = null;
    for (const e of this.detourStack) {
      if (e.ai.state === 'loading') e.ai = e.ai.text ? { state: 'done', text: e.ai.text } : { state: 'none', text: '' };
    }
  }

  async _askAi() {
    const entry = this.detourStack[this.detourStack.length - 1];
    if (!entry || !this._aiAvailable() || entry.ai.state === 'loading') return;
    const step = this._step();
    const scene = entry.scene;
    const loc = String(entry.info.location || '');
    const m = loc.match(/^(.*?):(\d+)$/);
    const file = scene?.path || (m ? m[1] : loc);
    const line = scene?.range?.[0] || (m ? parseInt(m[2], 10) : 1);

    const context = {
      tourTitle: this.tour.title,
      stepIndex: this.stepIdx + 1,
      stepCount: this.tour.steps.length,
      stepTitle: step?.title || '',
      stepText: step?.text || '',
      stepFocus: step?.symbol || step?.file || (step?.nodes || []).join(', '),
      target: {
        name: entry.info.name,
        kind: entry.info.kind,
        location: entry.info.location,
        sig: entry.info.sig || '',
        notes: entry.info.lines
      },
      codeContext: entry.target.kind === 'code' && file ? (this.actions.getCodeContext?.(file, line) || '') : ''
    };

    const controller = new AbortController();
    this.aiAbort = controller;
    entry.ai = { state: 'loading', text: '' };
    this._renderDetourCopy();

    try {
      const finalText = await window.__ARCH_TOUR_EXPLAIN__(context, {
        signal: controller.signal,
        onChunk: (text) => {
          if (this.aiAbort !== controller) return;
          entry.ai.text += text;
          this.stage.updateAiText(entry.ai.text, true);
        }
      });
      if (this.aiAbort !== controller) return;
      entry.ai = { state: 'done', text: String(finalText || entry.ai.text || '').trim() };
      this.aiCache.set(this._aiCacheKey(entry.target), entry.ai.text);
      this.stage.updateAiText(entry.ai.text, false);
      const askBtn = this.stage.copyEl.querySelector('[data-ctl="ask"]');
      if (askBtn) askBtn.remove();
    } catch (err) {
      if (controller.signal.aborted) return;
      entry.ai = { state: 'error', text: '', error: err?.message || 'AI 설명을 받지 못했습니다.' };
      this._renderDetourCopy();
    } finally {
      if (this.aiAbort === controller) this.aiAbort = null;
    }
  }

  /* ---------- launcher + keys ---------- */

  _bindLauncher() {
    if (!this.launcherEl) return;
    this.launcherEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.tours.length === 1) {
        this.start(this.tours[0].id);
        return;
      }
      if (this.menuEl && !this.menuEl.hidden) {
        this._closeMenu();
        return;
      }
      this._openMenu();
    });
    document.addEventListener('click', (e) => {
      if (this.menuEl && !this.menuEl.hidden && !this.menuEl.contains(e.target)) this._closeMenu();
    });
  }

  _openMenu() {
    if (!this.menuEl) {
      this.menuEl = document.createElement('div');
      this.menuEl.className = 'tour-menu';
      this.menuEl.setAttribute('role', 'menu');
      this.launcherEl.parentElement?.appendChild(this.menuEl);
    }
    this.menuEl.innerHTML = '';
    for (const t of this.tours) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tour-menu-item';
      btn.setAttribute('role', 'menuitem');
      const title = document.createElement('span');
      title.className = 'tour-menu-title';
      title.textContent = t.title;
      const meta = document.createElement('span');
      meta.className = 'tour-menu-meta';
      meta.textContent = `${t.steps.length}단계${t.description ? ` · ${t.description}` : ''}`;
      btn.append(title, meta);
      btn.addEventListener('click', () => this.start(t.id));
      this.menuEl.appendChild(btn);
    }
    this.menuEl.hidden = false;
  }

  _closeMenu() {
    if (this.menuEl) this.menuEl.hidden = true;
  }

  _bindKeys() {
    document.addEventListener('keydown', (e) => {
      if (!this.isActive()) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (this.mode === 'detour') this.returnToTour();
        else this.stop();
      } else if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        if (this.mode === 'playing') this.pause();
        else this.play();
      } else if (e.key === 'ArrowRight' && this.mode !== 'detour') {
        e.preventDefault();
        this.next();
      } else if (e.key === 'ArrowLeft' && this.mode !== 'detour') {
        e.preventDefault();
        this.prev();
      } else if (e.key === 'Backspace' && this.mode === 'detour') {
        e.preventDefault();
        this.returnToTour();
      }
    }, true);
  }
}
