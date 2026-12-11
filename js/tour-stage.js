/**
 * Tour Stage: full-screen, keynote-style presentation layer for code tours.
 *
 * Left column: eyebrow, large headline, body sentences that fade up one by one.
 * Right column: the visual scene.
 *   - code scene: dimmed source with a spotlight band over the explained range
 *     and underline marks drawn under key identifiers
 *   - diagram scene: the live Mermaid viewer is borrowed into the stage, the
 *     camera glides to the focused boxes and everything else recedes
 *
 * The stage only renders. State (steps, timing, detours) lives in TourPlayer.
 */

const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = {
  prev: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="6.5" y="5.5" width="4" height="13" rx="1" fill="currentColor"/><rect x="13.5" y="5.5" width="4" height="13" rx="1" fill="currentColor"/></svg>'
};

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function inlineMarkup(text) {
  return escapeHtml(text).replace(/`([^`]+)`/g, '<code>$1</code>');
}

/** Split Korean/English prose into sentences, keeping the punctuation. */
export function splitSentences(text) {
  const parts = String(text || '').match(/[^.!?。]+[.!?。]+["')\]]*\s*|[^.!?。]+$/g) || [];
  return parts.map((s) => s.trim()).filter(Boolean);
}

const reducedMotion = () => typeof window !== 'undefined'
  && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function tween(duration, onFrame) {
  if (reducedMotion() || duration <= 0) {
    onFrame(1);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const start = performance.now();
    const frame = (now) => {
      const t = Math.min(1, (now - start) / duration);
      onFrame(easeInOutCubic(t));
      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
}

function animate(el, keyframes, options) {
  if (!el || typeof el.animate !== 'function') return Promise.resolve();
  if (reducedMotion()) {
    const last = keyframes[keyframes.length - 1];
    Object.assign(el.style, last);
    return Promise.resolve();
  }
  const anim = el.animate(keyframes, { fill: 'forwards', ...options });
  return anim.finished.catch(() => {});
}

const sleep = (ms) => new Promise((r) => setTimeout(r, reducedMotion() ? 0 : ms));

export class TourStage {
  constructor({ highlighter = null, isSymbol = () => false, lookupSymbol = () => null, onTokenClick, onControl, onHoverHold } = {}) {
    this.highlighter = highlighter;
    this.isSymbol = isSymbol;
    this.lookupSymbol = lookupSymbol;
    this.onTokenClick = onTokenClick;
    this.onControl = onControl;
    this.onHoverHold = onHoverHold;
    this.hoverTimer = null;
    this.hoverSpan = null;

    this.viewerEl = null;
    this.viewerHome = null;
    this.panZoom = null;
    this.scene = null;           // { kind, path?, el? }
    this.copySeq = 0;
    this.sceneSeq = 0;
    this.idleTimer = null;

    this._build();
  }

  /* ---------- lifecycle ---------- */

  _build() {
    const root = document.createElement('div');
    root.className = 'ks';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', '코드 투어');
    root.innerHTML = `
      <div class="ks-top">
        <div class="ks-tour-title"></div>
        <button type="button" class="ks-exit" data-ctl="exit" title="투어 종료 (Esc)">종료</button>
      </div>
      <div class="ks-main">
        <div class="ks-copy"></div>
        <div class="ks-visual">
          <div class="ks-diagram-host"></div>
          <div class="ks-code-host"></div>
        </div>
      </div>
      <div class="ks-bottom">
        <div class="ks-segments"></div>
        <div class="ks-controls">
          <button type="button" class="ks-ctl" data-ctl="prev" title="이전 (←)">${ICONS.prev}</button>
          <button type="button" class="ks-ctl ks-ctl-main" data-ctl="toggle" title="재생 / 정지 (Space)">${ICONS.pause}</button>
          <button type="button" class="ks-ctl" data-ctl="next" title="다음 (→)">${ICONS.next}</button>
        </div>
      </div>`;
    document.body.appendChild(root);

    this.root = root;
    this.titleEl = root.querySelector('.ks-tour-title');
    this.copyEl = root.querySelector('.ks-copy');
    this.visualEl = root.querySelector('.ks-visual');
    this.diagramHost = root.querySelector('.ks-diagram-host');
    this.codeHost = root.querySelector('.ks-code-host');
    this.segmentsEl = root.querySelector('.ks-segments');
    this.bottomEl = root.querySelector('.ks-bottom');
    this.toggleBtn = root.querySelector('[data-ctl="toggle"]');

    this.tipEl = document.createElement('div');
    this.tipEl.className = 'ks-tip';
    this.tipEl.hidden = true;
    root.appendChild(this.tipEl);

    root.addEventListener('click', (e) => {
      const ctl = e.target.closest?.('[data-ctl]');
      if (ctl && root.contains(ctl)) {
        e.stopPropagation();
        this.onControl?.(ctl.dataset.ctl, ctl.dataset);
        return;
      }
      const tokEl = e.target.closest?.('.ks-code span.ks-sym');
      if (tokEl) {
        e.stopPropagation();
        this._hideTip();
        this.onTokenClick?.(tokEl.dataset.sym);
      }
    });
    root.addEventListener('mousemove', () => this._wakeControls());
    root.addEventListener('mouseover', (e) => {
      const sp = e.target.closest?.('.ks-code .ks-txt span[data-tok]');
      if (sp === this.hoverSpan) return;
      if (!sp) {
        this._scheduleHideTip();
        return;
      }
      this._scheduleShowTip(sp);
    });
    root.addEventListener('mouseleave', () => this._hideTip());
    root.querySelector('.ks-code-host').addEventListener('scroll', () => this._hideTip(), true);
    window.addEventListener('resize', () => {
      if (!this.root.hidden && this.scene?.kind === 'diagram') this._refocusCamera();
    });
  }

  open({ tourTitle, viewerEl, panZoom }) {
    this.root.hidden = false;
    document.body.classList.add('ks-open');
    this.titleEl.textContent = tourTitle || '';
    this.copyEl.innerHTML = '';
    this.codeHost.innerHTML = '';
    this.scene = null;
    this._borrowViewer(viewerEl, panZoom);
    animate(this.root, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: EASE_OUT });
    this._wakeControls();
  }

  async close() {
    if (this.root.hidden) return;
    await animate(this.root, [{ opacity: 1 }, { opacity: 0 }], { duration: 280, easing: 'ease-in' });
    this.root.hidden = true;
    this.root.getAnimations?.().forEach((a) => a.cancel());
    document.body.classList.remove('ks-open');
    this._hideTip();
    this._clearDiagramFocus();
    this._returnViewer();
    this.codeHost.innerHTML = '';
    this.copyEl.innerHTML = '';
    this.scene = null;
  }

  isOpen() {
    return !this.root.hidden;
  }

  setPanZoom(panZoom) {
    this.panZoom = panZoom || null;
  }

  /* ---------- chrome: segments + controls ---------- */

  renderSegments(total, current, { locked = false } = {}) {
    if (this.segmentsEl.childElementCount !== total) {
      this.segmentsEl.innerHTML = '';
      for (let i = 0; i < total; i += 1) {
        const seg = document.createElement('button');
        seg.type = 'button';
        seg.className = 'ks-seg';
        seg.dataset.ctl = 'goto';
        seg.dataset.step = String(i);
        seg.setAttribute('aria-label', `${i + 1}단계로 이동`);
        seg.innerHTML = '<span class="ks-seg-fill"></span>';
        this.segmentsEl.appendChild(seg);
      }
    }
    [...this.segmentsEl.children].forEach((seg, i) => {
      seg.classList.toggle('done', i < current);
      seg.classList.toggle('current', i === current);
      seg.disabled = locked;
      const fill = seg.firstElementChild;
      if (i !== current) {
        fill.style.transition = 'none';
        fill.style.width = i < current ? '100%' : '0%';
      }
    });
  }

  /** Drive the current segment's fill: running=true animates to 100% over remainingMs. */
  syncSegmentProgress(current, totalMs, remainingMs, running) {
    const seg = this.segmentsEl.children[current];
    if (!seg) return;
    const fill = seg.firstElementChild;
    const pct = totalMs > 0 ? Math.min(100, Math.max(0, ((totalMs - remainingMs) / totalMs) * 100)) : 0;
    fill.style.transition = 'none';
    fill.style.width = `${pct}%`;
    if (running && remainingMs > 0) {
      void fill.offsetWidth;
      fill.style.transition = `width ${remainingMs}ms linear`;
      fill.style.width = '100%';
    }
  }

  setControls({ mode, canPrev, canNext }) {
    this.root.dataset.mode = mode;
    this.toggleBtn.innerHTML = mode === 'playing' ? ICONS.pause : ICONS.play;
    this.root.querySelector('[data-ctl="prev"]').disabled = !canPrev || mode === 'detour';
    this.root.querySelector('[data-ctl="next"]').disabled = !canNext || mode === 'detour';
    this._wakeControls();
  }

  _wakeControls() {
    this.root.classList.remove('ks-idle');
    clearTimeout(this.idleTimer);
    if (this.root.dataset.mode === 'playing') {
      this.idleTimer = setTimeout(() => this.root.classList.add('ks-idle'), 2400);
    }
  }

  /* ---------- hover card ---------- */

  _scheduleShowTip(span) {
    clearTimeout(this.hoverTimer);
    this.hoverSpan = span;
    this.hoverTimer = setTimeout(() => this._showTip(span), this.tipEl.hidden ? 260 : 60);
  }

  _scheduleHideTip() {
    clearTimeout(this.hoverTimer);
    this.hoverSpan = null;
    this.hoverTimer = setTimeout(() => this._hideTip(), 140);
  }

  /** Hover info for a highlighter token: project symbols first, then the glossary. */
  _tipInfo(span) {
    const tok = span.getAttribute('data-tok') || '';
    const sym = span.dataset.sym || this._symbolOf(tok);
    const hl = this.highlighter;
    if (sym) {
      const info = hl?.getTokenHoverInfo?.(sym, '', (t) => this.lookupSymbol(t)) || {};
      return {
        title: sym,
        kind: info.kind || '심볼',
        sig: info.sig || '',
        desc: info.desc || '',
        file: info.file || '',
        clickable: true
      };
    }
    const parts = tok.split('.');
    const candidates = [tok, parts[parts.length - 1]];
    for (const c of candidates) {
      const info = hl?.getTokenHoverInfo?.(c, '', () => null);
      if (!info) continue;
      // Skip the generic "this is an identifier" fallbacks: they add noise, not meaning
      if (!info.sig && !info.file && /식별자입니다\.$|데코레이터입니다\.$/.test(info.desc || '')) continue;
      return { title: info.title || c, kind: info.kind || '', sig: info.sig || '', desc: info.desc || '', file: info.file || '', clickable: false };
    }
    return null;
  }

  _showTip(span) {
    if (!span.isConnected || this.root.hidden) return;
    const info = this._tipInfo(span);
    if (!info) {
      this._hideTip();
      return;
    }
    const wasHidden = this.tipEl.hidden;
    this.tipEl.innerHTML = `
      <div class="ks-tip-kind">${escapeHtml(info.kind)}</div>
      <div class="ks-tip-title">${escapeHtml(info.title)}</div>
      ${info.sig && info.sig !== info.title ? `<pre class="ks-tip-sig">${escapeHtml(info.sig)}</pre>` : ''}
      ${info.desc ? `<div class="ks-tip-desc">${inlineMarkup(info.desc)}</div>` : ''}
      ${info.file ? `<div class="ks-tip-file">${escapeHtml(info.file)}</div>` : ''}
      ${info.clickable ? '<div class="ks-tip-cta">클릭하면 이 흐름에서 이어서 설명합니다</div>' : ''}`;
    this.tipEl.hidden = false;

    // Position: below the token, flip above when there is no room, clamp to the viewport
    const r = span.getBoundingClientRect();
    const tw = this.tipEl.offsetWidth;
    const th = this.tipEl.offsetHeight;
    const gap = 10;
    let left = Math.min(Math.max(16, r.left - 12), window.innerWidth - tw - 16);
    let top = r.bottom + gap;
    let from = -6;
    if (top + th > window.innerHeight - 16) {
      top = r.top - th - gap;
      from = 6;
    }
    this.tipEl.style.left = `${Math.round(left)}px`;
    this.tipEl.style.top = `${Math.round(Math.max(16, top))}px`;
    if (wasHidden) {
      animate(this.tipEl, [
        { opacity: 0, transform: `translateY(${from}px) scale(0.98)` },
        { opacity: 1, transform: 'translateY(0) scale(1)' }
      ], { duration: 240, easing: EASE_OUT });
      this.onHoverHold?.(true);
    }
  }

  _hideTip() {
    clearTimeout(this.hoverTimer);
    this.hoverSpan = null;
    if (!this.tipEl || this.tipEl.hidden) return;
    this.tipEl.hidden = true;
    this.tipEl.getAnimations?.().forEach((a) => a.cancel());
    this.onHoverHold?.(false);
  }

  /* ---------- copy column ---------- */

  /**
   * Swap the copy column with a fade-down / fade-up.
   * html: inner markup; elements with [data-in] animate in with a stagger.
   */
  async showCopy(html) {
    const seq = ++this.copySeq;
    const old = this.copyEl.firstElementChild;
    if (old) {
      await animate(old, [
        { opacity: 1, transform: 'translateY(0)', filter: 'blur(0px)' },
        { opacity: 0, transform: 'translateY(-12px)', filter: 'blur(4px)' }
      ], { duration: 320, easing: 'cubic-bezier(0.4, 0, 1, 1)' });
    }
    if (seq !== this.copySeq) return;
    const wrap = document.createElement('div');
    wrap.className = 'ks-copy-inner';
    wrap.innerHTML = html;
    this.copyEl.innerHTML = '';
    this.copyEl.appendChild(wrap);
    const items = [...wrap.querySelectorAll('[data-in]')];
    items.forEach((el) => { el.style.opacity = '0'; });
    items.forEach((el, i) => {
      if (el.dataset.in === 'later') return;
      this._fadeUp(el, i * 90);
    });
  }

  _fadeUp(el, delay = 0) {
    el.dataset.shown = '1';
    return animate(el, [
      { opacity: 0, transform: 'translateY(18px)', filter: 'blur(6px)' },
      { opacity: 1, transform: 'translateY(0)', filter: 'blur(0px)' }
    ], { duration: 900, delay, easing: EASE_OUT });
  }

  /** Reveal the next hidden body sentence. Returns false when none remain. */
  revealNextSentence() {
    const next = this.copyEl.querySelector('[data-in="later"]:not([data-shown])');
    if (!next) return false;
    this._fadeUp(next);
    return true;
  }

  revealAllSentences() {
    let i = 0;
    this.copyEl.querySelectorAll('[data-in="later"]:not([data-shown])').forEach((el) => {
      this._fadeUp(el, i * 70);
      i += 1;
    });
  }

  stepCopyHtml({ stepNo, total, title, sentences, hint = '', warn = '' }) {
    const body = sentences.map((s, i) => `<span class="ks-sent" data-in="${i === 0 ? '' : 'later'}">${inlineMarkup(s)} </span>`).join('');
    return `
      <div class="ks-eyebrow" data-in>${String(stepNo).padStart(2, '0')} <span class="ks-eyebrow-of">/ ${String(total).padStart(2, '0')}</span></div>
      <h1 class="ks-headline" data-in>${inlineMarkup(title || '')}</h1>
      <p class="ks-body">${body}</p>
      ${warn ? `<div class="ks-warn" data-in>${escapeHtml(warn)}</div>` : ''}
      ${hint ? `<div class="ks-hint" data-in>${escapeHtml(hint)}</div>` : ''}`;
  }

  detourCopyHtml({ trail, info, stepLabel, ai, canAsk, canBack }) {
    const trailHtml = trail.map((t) => `<span>${escapeHtml(t)}</span>`).join('<span class="ks-trail-sep">›</span>');
    let aiHtml = '';
    if (ai?.state === 'loading' || ai?.state === 'done') {
      aiHtml = `<div class="ks-ai" data-in><div class="ks-ai-label">AI 설명</div><div class="ks-ai-text">${inlineMarkup(ai.text || '')}${ai.state === 'loading' ? '<span class="ks-caret"></span>' : ''}</div></div>`;
    } else if (ai?.state === 'error') {
      aiHtml = `<div class="ks-warn" data-in>AI 설명 실패: ${escapeHtml(ai.error || '')}</div>`;
    }
    return `
      <div class="ks-eyebrow ks-eyebrow-detour" data-in>곁가지 <span class="ks-trail">${trailHtml}</span></div>
      <h1 class="ks-headline ks-headline-mono" data-in>${escapeHtml(info.name)}</h1>
      <div class="ks-meta" data-in>
        <span class="ks-kind">${escapeHtml(info.kind || '')}</span>
        ${info.location ? `<span class="ks-loc">${escapeHtml(info.location)}</span>` : ''}
      </div>
      ${info.relation ? `<p class="ks-relation" data-in>${inlineMarkup(info.relation)}</p>` : ''}
      <div class="ks-notes" data-in>${(info.lines || []).map((l) => `<p>${inlineMarkup(l)}</p>`).join('')}</div>
      ${aiHtml}
      <div class="ks-detour-actions" data-in>
        <button type="button" class="ks-return" data-ctl="return" title="원래 설명으로 복귀 (Backspace)">
          <span class="ks-return-label">원래 설명으로 복귀</span>
          <span class="ks-return-sub">${escapeHtml(stepLabel)}</span>
        </button>
        <div class="ks-detour-sub">
          ${canAsk ? '<button type="button" class="ks-link" data-ctl="ask">AI에게 더 묻기</button>' : ''}
          ${canBack ? '<button type="button" class="ks-link" data-ctl="detour-back">이전 곁가지</button>' : ''}
        </div>
      </div>`;
  }

  /** Update AI text in place while streaming (no re-animation). */
  updateAiText(text, streaming) {
    const el = this.copyEl.querySelector('.ks-ai-text');
    if (!el) return false;
    el.innerHTML = inlineMarkup(text) + (streaming ? '<span class="ks-caret"></span>' : '');
    return true;
  }

  /* ---------- visual scenes ---------- */

  async showScene(scene) {
    if (!scene) return;
    this._hideTip();
    const seq = ++this.sceneSeq;
    if (scene.kind === 'code') await this._showCode(scene, seq);
    else if (scene.kind === 'diagram') await this._showDiagram(scene, seq);
  }

  async _swapLayers(showEl, hideEl) {
    const hideActive = hideEl.classList.contains('active');
    showEl.classList.add('active');
    const tasks = [
      animate(showEl, [
        { opacity: 0, transform: 'scale(1.015)', filter: 'blur(8px)' },
        { opacity: 1, transform: 'scale(1)', filter: 'blur(0px)' }
      ], { duration: 800, delay: hideActive ? 120 : 0, easing: EASE_OUT })
    ];
    if (hideActive) {
      tasks.push(animate(hideEl, [
        { opacity: 1, transform: 'scale(1)', filter: 'blur(0px)' },
        { opacity: 0, transform: 'scale(0.985)', filter: 'blur(8px)' }
      ], { duration: 420, easing: 'cubic-bezier(0.4, 0, 1, 1)' }).then(() => hideEl.classList.remove('active')));
    }
    await Promise.all(tasks);
  }

  /* ----- code ----- */

  async _showCode(scene, seq) {
    const samePath = this.scene?.kind === 'code' && this.scene.path === scene.path && this.codeHost.querySelector('.ks-code');
    if (!samePath) {
      this.codeHost.innerHTML = '';
      this.codeHost.appendChild(this._buildCodeEl(scene));
      this._clearDiagramFocus();
      this.scene = { kind: 'code', path: scene.path };
      const swap = this._swapLayers(this.codeHost, this.diagramHost);
      await Promise.race([swap, sleep(380)]);
      if (seq !== this.sceneSeq) return;
    } else {
      this.scene = { kind: 'code', path: scene.path };
      this._clearMarks();
    }
    await this._spotlight(scene, seq, { firstShow: !samePath });
  }

  _buildCodeEl(scene) {
    const el = document.createElement('div');
    el.className = 'ks-code';
    const [from, to] = scene.range;
    // Keep very large files light: render a window around the range
    let lo = scene.startLine;
    let hi = scene.startLine + scene.lines.length - 1;
    if (scene.lines.length > 600) {
      lo = Math.max(scene.startLine, from - 60);
      hi = Math.min(hi, to + 60);
    }
    const rows = [];
    for (let ln = lo; ln <= hi; ln += 1) {
      const text = scene.lines[ln - scene.startLine] ?? '';
      const html = this.highlighter ? (this.highlighter.highlightSignature(text) || ' ') : (escapeHtml(text) || ' ');
      rows.push(`<div class="ks-line" data-line="${ln}"><span class="ks-ln">${ln}</span><span class="ks-txt">${html}</span></div>`);
    }
    el.innerHTML = `
      <div class="ks-code-head"><span class="ks-file">${escapeHtml(scene.path)}</span>${scene.isFull ? '' : '<span class="ks-file-note">발췌</span>'}</div>
      <div class="ks-code-scroll"><div class="ks-code-inner"><div class="ks-band"></div>${rows.join('')}</div></div>`;
    el.querySelectorAll('.ks-txt span[data-tok]').forEach((sp) => {
      const sym = this._symbolOf(sp.getAttribute('data-tok'));
      if (sym) {
        sp.classList.add('ks-sym');
        sp.dataset.sym = sym;
      }
    });
    return el;
  }

  /** Resolve a highlighter token (may be dotted like this.inventory.reserveStock) to a known symbol. */
  _symbolOf(tok) {
    if (!tok) return null;
    if (this.isSymbol(tok)) return tok;
    const parts = tok.split('.');
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      if (parts[i] && parts[i] !== 'this' && this.isSymbol(parts[i])) return parts[i];
    }
    return null;
  }

  async _spotlight(scene, seq, { firstShow }) {
    const codeEl = this.codeHost.querySelector('.ks-code');
    if (!codeEl) return;
    const scroll = codeEl.querySelector('.ks-code-scroll');
    const band = codeEl.querySelector('.ks-band');
    const [from, to] = scene.range;
    const rows = [...codeEl.querySelectorAll('.ks-line')];
    const inRange = rows.filter((r) => {
      const ln = +r.dataset.line;
      return ln >= from && ln <= to;
    });

    codeEl.classList.add('ks-dim');
    rows.forEach((r) => r.classList.remove('on', 'ks-in'));
    if (seq !== this.sceneSeq || !inRange.length) return;
    inRange.forEach((r) => r.classList.add('ks-in'));
    this._fitRange(codeEl, inRange);

    // Camera: glide the range to ~42% of the viewport height
    const first = inRange[0];
    const last = inRange[inRange.length - 1];
    const top = first.offsetTop;
    const bottom = last.offsetTop + last.offsetHeight;
    const target = Math.max(0, Math.min(scroll.scrollHeight - scroll.clientHeight, (top + bottom) / 2 - scroll.clientHeight * 0.42));
    const startTop = scroll.scrollTop;
    const dist = target - startTop;
    const scrollDur = firstShow ? Math.min(900, 420 + Math.abs(dist) * 0.4) : Math.min(1100, 480 + Math.abs(dist) * 0.5);

    band.style.top = `${top}px`;
    band.style.height = `${bottom - top}px`;
    band.classList.add('on');
    await tween(scrollDur, (t) => { scroll.scrollTop = startTop + dist * t; });
    if (seq !== this.sceneSeq) return;

    inRange.forEach((r, i) => setTimeout(() => {
      if (seq === this.sceneSeq) r.classList.add('on');
    }, reducedMotion() ? 0 : i * 45));

    await sleep(260 + inRange.length * 45);
    if (seq !== this.sceneSeq) return;
    this._drawMarks(inRange, scene.marks || [], seq);
  }

  // Highlighted lines must be fully readable: shrink the code font (down to 78%), and if a line
  // still overflows, wrap only the highlighted lines. Lines outside the range keep their ellipsis.
  _fitRange(codeEl, inRange) {
    codeEl.style.setProperty('--ks-fit', '1');
    codeEl.classList.remove('ks-wrap');
    const need = Math.max(1, ...inRange.map((r) => {
      const txt = r.querySelector('.ks-txt');
      return txt && txt.clientWidth ? txt.scrollWidth / txt.clientWidth : 1;
    }));
    if (need <= 1.01) return;
    codeEl.style.setProperty('--ks-fit', String(Math.max(0.78, 1 / need)));
    const stillOver = inRange.some((r) => {
      const txt = r.querySelector('.ks-txt');
      return txt && txt.scrollWidth > txt.clientWidth + 1;
    });
    if (stillOver) codeEl.classList.add('ks-wrap');
  }

  _clearMarks() {
    this.codeHost.querySelectorAll('mark.ks-mark').forEach((m) => {
      const parent = m.parentNode;
      while (m.firstChild) parent.insertBefore(m.firstChild, m);
      parent.removeChild(m);
      parent.normalize();
    });
  }

  _drawMarks(rows, marks, seq) {
    if (!marks.length) return;
    const created = [];
    for (const mark of marks) {
      for (const row of rows) {
        const txt = row.querySelector('.ks-txt');
        if (!txt) continue;
        const walker = document.createTreeWalker(txt, NodeFilter.SHOW_TEXT);
        let node;
        let done = false;
        while (!done && (node = walker.nextNode())) {
          const idx = node.nodeValue.indexOf(mark);
          if (idx < 0) continue;
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, idx + mark.length);
          const el = document.createElement('mark');
          el.className = 'ks-mark';
          range.surroundContents(el);
          created.push(el);
          done = true;
        }
        if (done) break;
      }
    }
    created.forEach((el, i) => setTimeout(() => {
      if (seq === this.sceneSeq) el.classList.add('drawn');
    }, reducedMotion() ? 0 : i * 360));
  }

  /* ----- diagram ----- */

  _borrowViewer(viewerEl, panZoom) {
    if (!viewerEl) return;
    this.viewerEl = viewerEl;
    this.panZoom = panZoom || null;
    if (viewerEl.parentNode !== this.diagramHost) {
      this.viewerHome = { parent: viewerEl.parentNode, next: viewerEl.nextSibling };
      this.diagramHost.appendChild(viewerEl);
    }
    this.panZoom?.resize?.();
  }

  _returnViewer() {
    if (!this.viewerEl || !this.viewerHome) return;
    const { parent, next } = this.viewerHome;
    if (next && next.parentNode === parent) parent.insertBefore(this.viewerEl, next);
    else parent.appendChild(this.viewerEl);
    this.viewerHome = null;
    if (this.panZoom) {
      try {
        this.panZoom.resize();
        this.panZoom.fit();
        this.panZoom.center();
      } catch { /* instance was replaced by a newer render */ }
    }
  }

  _clearDiagramFocus() {
    if (!this.viewerEl) return;
    this.viewerEl.classList.remove('ks-focus');
    this.viewerEl.querySelectorAll('.ks-on').forEach((el) => el.classList.remove('ks-on'));
    this.viewerEl.querySelectorAll('#ksFlowLayer').forEach((el) => el.remove());
  }

  async _showDiagram(scene, seq) {
    this.panZoom = scene.panZoom || this.panZoom;
    this.focusNodeEls = scene.nodeEls || [];
    const wasDiagram = this.scene?.kind === 'diagram' && this.scene.viewId === scene.viewId;
    this.scene = { kind: 'diagram', viewId: scene.viewId };
    this.panZoom?.resize?.();

    if (!wasDiagram) {
      this._clearDiagramFocus();
      this.panZoom?.fit?.();
      this.panZoom?.center?.();
      await this._swapLayers(this.diagramHost, this.codeHost);
      if (seq !== this.sceneSeq) return;
      await sleep(150);
    } else {
      this._clearDiagramFocus();
    }
    if (seq !== this.sceneSeq) return;

    // Recede everything, then bring the focused boxes and their links forward
    this.viewerEl.classList.add('ks-focus');
    const camera = this._cameraTo(this.focusNodeEls, 1300);
    this.focusNodeEls.forEach((g, i) => setTimeout(() => {
      if (seq === this.sceneSeq) g.classList.add('ks-on');
    }, reducedMotion() ? 0 : 250 + i * 160));
    await camera;
    if (seq !== this.sceneSeq) return;
    this._drawFlow(scene.edgePaths || [], seq);
  }

  _drawFlow(paths, seq) {
    const svg = this.viewerEl?.querySelector('svg');
    if (!svg || !paths.length) return;
    const parent = svg.querySelector('.svg-pan-zoom_viewport') || svg;
    const layer = document.createElementNS(SVG_NS, 'g');
    layer.setAttribute('id', 'ksFlowLayer');
    paths.forEach((p, i) => {
      p.classList.add('ks-on');
      const d = p.getAttribute('d');
      if (!d) return;
      const wire = document.createElementNS(SVG_NS, 'path');
      wire.setAttribute('d', d);
      wire.setAttribute('class', 'ks-wire');
      wire.style.animationDelay = `${i * 180}ms`;
      layer.appendChild(wire);
    });
    const labels = parent.querySelector('g.edgeLabels');
    if (labels?.parentNode) labels.parentNode.insertBefore(layer, labels);
    else parent.appendChild(layer);
    if (seq !== this.sceneSeq) layer.remove();
  }

  _refocusCamera() {
    this.panZoom?.resize?.();
    this._cameraTo(this.focusNodeEls || [], 0);
  }

  /** Glide pan/zoom so the given node groups fill the visual area. */
  _cameraTo(nodeEls, duration) {
    const pz = this.panZoom;
    const svg = this.viewerEl?.querySelector('svg');
    if (!pz || !svg) return Promise.resolve();
    if (!nodeEls.length) {
      pz.fit();
      pz.center();
      return Promise.resolve();
    }
    const svgRect = svg.getBoundingClientRect();
    if (!svgRect.width || !svgRect.height) return Promise.resolve();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    nodeEls.forEach((g) => {
      const r = g.getBoundingClientRect();
      minX = Math.min(minX, r.left - svgRect.left);
      minY = Math.min(minY, r.top - svgRect.top);
      maxX = Math.max(maxX, r.right - svgRect.left);
      maxY = Math.max(maxY, r.bottom - svgRect.top);
    });
    // The host bleeds past the visual column on the right (CSS --ks-bleed); frame within the unbled part.
    const host = this.viewerEl.closest('.ks-diagram-host');
    const bleed = host ? parseFloat(getComputedStyle(host).getPropertyValue('--ks-bleed')) || 0 : 0;
    const W = svgRect.width - bleed;
    const H = svgRect.height;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const z0 = pz.getZoom();
    const p0 = pz.getPan();
    let f = Math.min((W * 0.84) / bw, (H * 0.7) / bh);
    // Keep some context: never zoom beyond 3.2x of the current scale, never below 0.6x
    f = Math.max(0.6, Math.min(f, 3.2));
    const maxZoom = 9.5;
    if (z0 * f > maxZoom) f = maxZoom / z0;

    // Screen-space interpolation of the focus point, geometric interpolation of scale
    const startX = W / 2 - p0.x;
    const startY = H / 2 - p0.y;
    const endX = cx - p0.x;
    const endY = cy - p0.y;
    return tween(duration, (t) => {
      const s = Math.pow(f, t);
      pz.zoom(z0 * s);
      pz.pan({
        x: W / 2 - (startX + (endX - startX) * t) * s,
        y: H / 2 - (startY + (endY - startY) * t) * s
      });
    });
  }
}
