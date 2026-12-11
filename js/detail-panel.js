/**
 * Controls the right-side detail drawer: multi-select node chips,
 * node details, VS Dark+ code tag linkification, and symbol drilldown stack.
 */

export class DetailPanelController {
  constructor({
    panelEl,
    dpOwnerEl,
    dpClEl,
    dpTitleEl,
    dpPathEl,
    dpVsLegendEl,
    dpBodyEl,
    registry,
    highlighter,
    symbols,
    onSelectionChange,
    onJumpView,
    onCloseRefit,
    onOpenInExplorer,
    resolveExplorerTarget
  }) {
    this.panelEl = panelEl;
    this.dpOwnerEl = dpOwnerEl;
    this.dpClEl = dpClEl;
    this.dpTitleEl = dpTitleEl;
    this.dpPathEl = dpPathEl;
    this.dpVsLegendEl = dpVsLegendEl;
    this.dpBodyEl = dpBodyEl;
    this.registry = registry;
    this.highlighter = highlighter;
    this.symbols = symbols || {};
    this.onSelectionChange = onSelectionChange;
    this.onJumpView = onJumpView;
    this.onCloseRefit = onCloseRefit;
    this.onOpenInExplorer = onOpenInExplorer;
    this.resolveExplorerTarget = resolveExplorerTarget || null;

    this.selectedIds = [];
    this.activeDetailId = null;
    this.detailStack = [];
    this.currentViewId = null;
    this.hoverTipEl = null;
    this.activePathClickTarget = null;

    this._renderSyntaxLegend();
    this._initHoverTooltip();
    this._bindHeaderPathClick();
  }

  _parseFileRef(rawRef) {
    const text = String(rawRef || '').trim();
    if (!text) return { file: '', line: null };
    const m = text.match(/^(.*?):(\d+)(?:-\d+)?$/);
    if (m) {
      return {
        file: m[1].trim(),
        line: parseInt(m[2], 10) || null
      };
    }
    return { file: text, line: null };
  }

  _triggerOpenInExplorer(payload) {
    if (!this.onOpenInExplorer || !payload) return;
    if (this.hoverTipEl) this.hoverTipEl.hidden = true;
    this.onOpenInExplorer(payload);
  }

  _bindHeaderPathClick() {
    if (!this.dpPathEl) return;
    this.dpPathEl.addEventListener('click', () => {
      if (!this.activePathClickTarget || !this.onOpenInExplorer) return;
      this._triggerOpenInExplorer(this.activePathClickTarget);
    });
  }

  _setHeaderPath(rawPath, symbolKey = null) {
    if (!this.dpPathEl) return;
    const text = String(rawPath || '').trim();
    this.dpPathEl.textContent = text;
    if (text && this.onOpenInExplorer) {
      const parsed = this._parseFileRef(text);
      this.activePathClickTarget = {
        file: parsed.file,
        line: parsed.line,
        symbol: symbolKey || null,
        dirQuery: parsed.file
      };
      this.dpPathEl.classList.add('dp-path-link');
      this.dpPathEl.title = '클릭하여 코드 구조 탐색기에서 열기';
    } else {
      this.activePathClickTarget = null;
      this.dpPathEl.classList.remove('dp-path-link');
      this.dpPathEl.removeAttribute('title');
    }
  }

  _initHoverTooltip() {
    if (typeof document === 'undefined') return;
    if (!this.hoverTipEl) {
      const tip = document.createElement('div');
      tip.className = 'dp-hover-tip';
      tip.hidden = true;
      document.body.appendChild(tip);
      this.hoverTipEl = tip;
    }

    const showForSpan = (span) => {
      const tok = span.getAttribute('data-tok');
      if (!tok || !this.highlighter) return;
      const cls = Array.from(span.classList).find((c) => c.startsWith('vs-')) || '';
      const info = this.highlighter.getTokenHoverInfo(tok, cls);
      const explorerTarget = (!this.symbols[tok] && this.onOpenInExplorer && this.resolveExplorerTarget)
        ? this.resolveExplorerTarget(tok)
        : null;
      if (!info && !explorerTarget) {
        this.hoverTipEl.hidden = true;
        return;
      }
      if (info?.clickable || explorerTarget) span.classList.add('tok-clickable');

      this.hoverTipEl.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'dp-hover-head';
      const title = document.createElement('span');
      title.className = `dp-hover-title ${info?.cls || cls || ''}`;
      title.textContent = info?.title || explorerTarget?.symbol || tok;
      const kind = document.createElement('span');
      kind.className = 'dp-hover-kind';
      kind.textContent = info?.kind || 'Project Code';
      head.appendChild(title);
      head.appendChild(kind);
      this.hoverTipEl.appendChild(head);

      const fileLabel = info?.file || (explorerTarget ? `${explorerTarget.file}${explorerTarget.line ? `:${explorerTarget.line}` : ''}` : '');
      if (fileLabel) {
        const fEl = document.createElement('div');
        fEl.className = 'dp-hover-file';
        fEl.textContent = fileLabel;
        this.hoverTipEl.appendChild(fEl);
      }
      if (info?.sig) {
        const sEl = document.createElement('div');
        sEl.className = 'dp-hover-sig';
        sEl.textContent = info.sig;
        this.hoverTipEl.appendChild(sEl);
      }
      if (info?.desc) {
        const dEl = document.createElement('div');
        dEl.className = 'dp-hover-desc';
        dEl.textContent = info.desc;
        this.hoverTipEl.appendChild(dEl);
      }
      const isInExplorer = !!span.closest?.('#codeExplorerWorkspace');
      if (isInExplorer && (info?.clickable || explorerTarget)) {
        const hEl = document.createElement('div');
        hEl.className = 'dp-hover-hint';
        hEl.textContent = '클릭 · F12로 정의 이동 / Shift+F12 참조 찾기';
        this.hoverTipEl.appendChild(hEl);
      } else if (info?.clickable) {
        const hEl = document.createElement('div');
        hEl.className = 'dp-hover-hint';
        hEl.textContent = '클릭하여 심볼 상세로 이동';
        this.hoverTipEl.appendChild(hEl);
      } else if (explorerTarget) {
        const hEl = document.createElement('div');
        hEl.className = 'dp-hover-hint';
        hEl.textContent = '클릭하여 코드 구조 탐색기에서 이동';
        this.hoverTipEl.appendChild(hEl);
      }

      this.hoverTipEl.hidden = false;
      const rect = span.getBoundingClientRect();
      const tipRect = this.hoverTipEl.getBoundingClientRect();
      const pad = 10;
      let left = rect.left;
      if (left + tipRect.width > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - tipRect.width - pad);
      }
      let top = rect.top - tipRect.height - 8;
      if (top < pad) {
        top = Math.min(window.innerHeight - tipRect.height - pad, rect.bottom + 8);
      }
      this.hoverTipEl.style.left = `${left}px`;
      this.hoverTipEl.style.top = `${top}px`;
    };

    const hideTip = () => {
      if (this.hoverTipEl) this.hoverTipEl.hidden = true;
    };

    document.addEventListener('mouseover', (e) => {
      const span = e.target?.closest?.('.dp-sig-box span[data-tok], .dp-code-txt span[data-tok]');
      if (!span) return;
      showForSpan(span);
    });

    document.addEventListener('mouseout', (e) => {
      const span = e.target?.closest?.('.dp-sig-box span[data-tok], .dp-code-txt span[data-tok]');
      if (!span) return;
      hideTip();
    });

    document.addEventListener('click', (e) => {
      if (e.target?.closest?.('#codeExplorerWorkspace')) return;
      const span = e.target?.closest?.('.dp-sig-box span[data-tok], .dp-code-txt span[data-tok]');
      if (!span) return;
      const tok = span.getAttribute('data-tok');
      if (!tok) return;
      if (this.symbols[tok]) {
        hideTip();
        this.openSymbolDetail(tok);
      } else if (this.onOpenInExplorer && this.resolveExplorerTarget) {
        const target = this.resolveExplorerTarget(tok);
        if (target && target.file) {
          hideTip();
          this._triggerOpenInExplorer(target);
        }
      }
    });
  }

  updateContext({ registry, highlighter, symbols }) {
    this.registry = registry;
    this.highlighter = highlighter;
    this.symbols = symbols || {};
    this._renderSyntaxLegend();
  }

  setCurrentViewId(viewId) {
    this.currentViewId = viewId;
  }

  _renderSyntaxLegend() {
    if (!this.dpVsLegendEl) return;
    if (!this.highlighter || !this.highlighter.showLegend) {
      this.dpVsLegendEl.hidden = true;
      this.dpVsLegendEl.innerHTML = '';
      return;
    }

    this.dpVsLegendEl.hidden = false;
    this.dpVsLegendEl.innerHTML = '';
    for (const item of this.highlighter.getLegendItems()) {
      const span = document.createElement('span');
      span.className = `vs-chip vs-${item.key}`;
      const dot = document.createElement('i');
      dot.className = `vs-dot ${item.key}`;
      span.appendChild(dot);
      span.appendChild(document.createTextNode(item.label));
      this.dpVsLegendEl.appendChild(span);
    }
  }

  findSymbolKey(rawText) {
    const t = String(rawText || '').trim();
    if (this.symbols[t]) return t;
    const cleaned = t.replace(/\([^)]*\)$/, '').trim();
    if (this.symbols[cleaned]) return cleaned;
    return null;
  }

  linkifySymbolTags(container) {
    container.querySelectorAll('code').forEach((el) => {
      const key = this.findSymbolKey(el.textContent);
      el.classList.add(this.highlighter.classifyCodeToken(el.textContent, key));
      if (key) {
        el.classList.add('sym-link');
        el.title = `클릭하여 상세 보기: ${key}`;
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openSymbolDetail(key);
        });
        return;
      }

      if (this.onOpenInExplorer && this.resolveExplorerTarget) {
        const target = this.resolveExplorerTarget(el.textContent);
        if (target && target.file) {
          el.classList.add('sym-link');
          el.title = `코드 구조 탐색기에서 열기 (${target.file}${target.line ? `:${target.line}` : ''})`;
          el.addEventListener('click', (e) => {
            e.stopPropagation();
            this._triggerOpenInExplorer(target);
          });
        }
      }
    });
  }

  openSymbolDetail(symKey) {
    if (!this.symbols[symKey]) return;
    const top = this.detailStack[this.detailStack.length - 1];
    if (top && top.type === 'symbol' && top.key === symKey) return;
    this.detailStack.push({ type: 'symbol', key: symKey });
    this.render();
  }

  toggleNode(nodeId) {
    if (!this.registry.getNode(nodeId)) return;
    if (this.selectedIds.includes(nodeId)) {
      this.selectedIds = this.selectedIds.filter((id) => id !== nodeId);
      if (this.activeDetailId === nodeId) {
        this.activeDetailId = this.selectedIds.length
          ? this.selectedIds[this.selectedIds.length - 1]
          : null;
      }
    } else {
      this.selectedIds.push(nodeId);
      this.activeDetailId = nodeId;
    }
    this.refreshSelection();
  }

  pruneSelected(predicate) {
    this.selectedIds = this.selectedIds.filter(predicate);
    if (this.activeDetailId && !this.selectedIds.includes(this.activeDetailId)) {
      this.activeDetailId = this.selectedIds.length
        ? this.selectedIds[this.selectedIds.length - 1]
        : null;
    }
  }

  refreshSelection() {
    if (!this.selectedIds.length) {
      this.close();
      return;
    }
    if (!this.activeDetailId || !this.selectedIds.includes(this.activeDetailId)) {
      this.activeDetailId = this.selectedIds[this.selectedIds.length - 1];
    }
    this.detailStack = [{ type: 'node', id: this.activeDetailId }];
    this.render();
    this.onSelectionChange?.(this.selectedIds);
  }

  close() {
    this.selectedIds = [];
    this.activeDetailId = null;
    this.detailStack = [];
    const wasOpen = this.panelEl.classList.contains('open');
    this.panelEl.classList.remove('open');
    this.onSelectionChange?.([]);
    if (wasOpen) this.onCloseRefit?.();
  }

  _appendChipsBar() {
    if (!this.selectedIds.length) return;
    const chipsWrap = document.createElement('div');
    chipsWrap.className = 'dp-chips';

    this.selectedIds.forEach((id) => {
      const info = this.registry.getNode(id);
      const chip = document.createElement('div');
      chip.className = 'dp-chip' + (id === this.activeDetailId ? ' active' : '');

      const label = document.createElement('span');
      label.textContent = info?.title ? info.title.split('·')[0].trim() : id;
      chip.appendChild(label);

      const xBtn = document.createElement('span');
      xBtn.className = 'dp-chip-x';
      xBtn.textContent = '×';
      xBtn.title = '이 박스 선택 해제';
      xBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleNode(id);
      });
      chip.appendChild(xBtn);

      chip.addEventListener('click', () => {
        this.activeDetailId = id;
        this.detailStack = [{ type: 'node', id }];
        this.render();
        this.onSelectionChange?.(this.selectedIds);
      });
      chipsWrap.appendChild(chip);
    });

    this.dpBodyEl.appendChild(chipsWrap);
  }

  render() {
    if (!this.detailStack.length && this.activeDetailId) {
      this.detailStack = [{ type: 'node', id: this.activeDetailId }];
    }
    const current = this.detailStack[this.detailStack.length - 1];
    if (!current) {
      this.close();
      return;
    }

    const wasOpen = this.panelEl.classList.contains('open');
    this.dpBodyEl.innerHTML = '';

    if (current.type === 'symbol') {
      const sym = this.symbols[current.key];
      if (!sym) return;

      const badge = this.registry.getSymbolBadgeInfo(sym);
      this.dpOwnerEl.textContent = badge.label || 'Symbol';
      this.dpOwnerEl.className = 'dp-badge' + (badge.ownerId ? ` owner-${badge.ownerId}` : '');
      this.dpClEl.textContent = sym.kind || '';
      this.dpTitleEl.textContent = current.key;
      this.dpTitleEl.className = 'dp-title ' + this.highlighter.classifyCodeToken(current.key, current.key);
      this._setHeaderPath(sym.file || sym.snippet?.file || '', current.key);

      const backBar = document.createElement('div');
      backBar.className = 'dp-back-bar';

      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'dp-back-btn';
      backBtn.textContent = '← 뒤로';
      backBtn.addEventListener('click', () => {
        this.detailStack.pop();
        this.render();
      });

      const crumb = document.createElement('span');
      crumb.className = 'dp-breadcrumb';
      crumb.textContent = this.detailStack
        .map((it) => {
          if (it.type !== 'node') return it.key;
          const n = this.registry.getNode(it.id);
          return n?.title ? n.title.split('·')[0].trim() : it.id;
        })
        .join(' › ');

      backBar.appendChild(backBtn);
      backBar.appendChild(crumb);
      this.dpBodyEl.appendChild(backBar);

      if (sym.sig) {
        const sigEl = document.createElement('div');
        sigEl.className = 'dp-sig-box';
        sigEl.innerHTML = this.highlighter.highlightSignature(sym.sig);
        this.dpBodyEl.appendChild(sigEl);
      }

      if (sym.snippet && sym.snippet.code) {
        this.dpBodyEl.appendChild(this._buildSnippetCard(sym, current.key));
      } else if (sym.file) {
        const fileBar = this._buildFileOnlyBar(sym.file, current.key);
        if (fileBar) this.dpBodyEl.appendChild(fileBar);
      }

      if (Array.isArray(sym.how) && sym.how.length) {
        const secWrap = document.createElement('div');
        const st = document.createElement('div');
        st.className = 'dp-section-title';
        st.textContent = '동작 원리 · 역할';
        secWrap.appendChild(st);

        const ul = document.createElement('ul');
        ul.className = 'dp-list';
        sym.how.forEach((h) => {
          const li = document.createElement('li');
          li.innerHTML = this.highlighter.formatInlineCodeHtml(h);
          ul.appendChild(li);
        });
        secWrap.appendChild(ul);
        this.dpBodyEl.appendChild(secWrap);
      }

      if (Array.isArray(sym.related) && sym.related.length) {
        const relWrap = document.createElement('div');
        const st = document.createElement('div');
        st.className = 'dp-section-title';
        st.textContent = '관련 심볼 · 컴포넌트 (클릭 이동)';
        relWrap.appendChild(st);

        const box = document.createElement('div');
        box.className = 'dp-related-wrap';
        sym.related.forEach((rk) => {
          const c = document.createElement('code');
          c.textContent = rk;
          box.appendChild(c);
        });
        relWrap.appendChild(box);
        this.dpBodyEl.appendChild(relWrap);
      }

      this.linkifySymbolTags(this.dpBodyEl);
    } else {
      const info = this.registry.getNode(current.id);
      if (!info) return;

      const badge = this.registry.getNodeBadgeInfo(current.id);
      this.dpOwnerEl.textContent = badge.label;
      this.dpOwnerEl.className = 'dp-badge' + (badge.ownerId ? ` owner-${badge.ownerId}` : '');
      this.dpClEl.textContent = info.meta || '';
      this.dpTitleEl.textContent = info.title || current.id;
      this.dpTitleEl.className = 'dp-title';
      this._setHeaderPath(info.path || '', null);

      this._appendChipsBar();

      if (info.summary) {
        const sumEl = document.createElement('div');
        sumEl.className = 'dp-summary';
        sumEl.textContent = info.summary;
        this.dpBodyEl.appendChild(sumEl);
      }

      const flowHint = document.createElement('div');
      flowHint.className = 'dp-flow-hint';
      flowHint.innerHTML = '<span class="c-in">파란 점선 흐름</span> 입력 &nbsp;·&nbsp; <span class="c-out">노란 점선 흐름</span> 출력 &nbsp;·&nbsp; <span class="c-sym">코드 클릭 시 상세 이동</span>';
      this.dpBodyEl.appendChild(flowHint);

      (info.sections || []).forEach((sec) => {
        const secWrap = document.createElement('div');
        const st = document.createElement('div');
        st.className = 'dp-section-title';
        st.textContent = sec.title;
        secWrap.appendChild(st);

        const ul = document.createElement('ul');
        ul.className = 'dp-list';
        (sec.items || []).forEach((itemRaw) => {
          const li = document.createElement('li');
          li.innerHTML = this.highlighter.formatInlineCodeHtml(itemRaw);
          ul.appendChild(li);
        });
        secWrap.appendChild(ul);
        this.dpBodyEl.appendChild(secWrap);
      });

      this.linkifySymbolTags(this.dpBodyEl);

      const nodeSources = this._collectNodeCodeSources(this.dpBodyEl);
      if (nodeSources.length) {
        const srcWrap = document.createElement('div');
        const st = document.createElement('div');
        st.className = 'dp-section-title';
        st.textContent = '주요 코드 출처 (클릭하여 코드 보기)';
        srcWrap.appendChild(st);

        const list = document.createElement('div');
        list.className = 'dp-source-list';
        nodeSources.forEach(({ symKey, sym }) => {
          const row = document.createElement('div');
          row.className = 'dp-source-row';
          row.title = `${symKey} 코드 및 상세 보기`;

          const symEl = document.createElement('span');
          symEl.className = 'dp-source-sym ' + this.highlighter.classifyCodeToken(symKey, symKey);
          symEl.textContent = symKey;

          const fileEl = document.createElement('span');
          fileEl.className = 'dp-source-file';
          const filePath = sym.file || sym.snippet?.file || '';
          fileEl.appendChild(Object.assign(document.createElement('bdi'), { textContent: filePath }));
          if (filePath) fileEl.title = filePath;

          row.appendChild(symEl);
          row.appendChild(fileEl);
          row.addEventListener('click', () => this.openSymbolDetail(symKey));
          list.appendChild(row);
        });
        srcWrap.appendChild(list);
        this.dpBodyEl.appendChild(srcWrap);
      }

      if (info.jumpView && info.jumpView.viewId && info.jumpView.viewId !== this.currentViewId) {
        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'dp-jump';
        jumpBtn.textContent = info.jumpView.label || `${info.jumpView.viewId} 보기 →`;
        jumpBtn.addEventListener('click', () => this.onJumpView?.(info.jumpView.viewId));
        this.dpBodyEl.appendChild(jumpBtn);
      }
    }

    this.panelEl.classList.add('open');
    this.dpBodyEl.scrollTop = 0;
    if (!wasOpen) this.onCloseRefit?.();
  }

  _collectNodeCodeSources(container) {
    const seen = new Set();
    const out = [];
    container.querySelectorAll('code.sym-link').forEach((el) => {
      const key = this.findSymbolKey(el.textContent);
      if (!key || seen.has(key)) return;
      const sym = this.symbols[key];
      if (!sym || (!sym.file && !sym.snippet)) return;
      seen.add(key);
      out.push({ symKey: key, sym });
    });
    return out.slice(0, 8);
  }

  _renderCodeLines(container, codeText, startLine = 1, highlightLine = null, jumpMeta = null) {
    const lines = String(codeText || '').split(/\r?\n/);
    const canJump = !!(this.onOpenInExplorer && jumpMeta && jumpMeta.file);
    lines.forEach((line, idx) => {
      const lnNum = startLine + idx;
      const row = document.createElement('div');
      row.className = 'dp-code-line'
        + (highlightLine === lnNum ? ' highlight' : '')
        + (canJump ? ' dp-code-line-jump' : '');
      row.dataset.line = String(lnNum);
      if (canJump) {
        row.title = `클릭하여 탐색기에서 열기 (${jumpMeta.file}:${lnNum})`;
        row.addEventListener('click', (e) => {
          const sel = window.getSelection?.()?.toString?.() || '';
          if (sel.trim()) return;
          const tokSpan = e.target?.closest?.('.dp-code-txt span[data-tok]');
          if (tokSpan) {
            const tok = tokSpan.getAttribute('data-tok');
            if (tok && this.symbols[tok]) return;
            if (tok && this.resolveExplorerTarget && this.resolveExplorerTarget(tok)) return;
          }
          e.stopPropagation();
          this._triggerOpenInExplorer({
            file: jumpMeta.file,
            line: lnNum,
            symbol: jumpMeta.symbol || null
          });
        });
      }

      const lnEl = document.createElement('span');
      lnEl.className = 'dp-code-ln';
      lnEl.textContent = String(lnNum);

      const txtEl = document.createElement('span');
      txtEl.className = 'dp-code-txt';
      txtEl.innerHTML = this.highlighter.highlightSignature(line) || ' ';

      row.appendChild(lnEl);
      row.appendChild(txtEl);
      container.appendChild(row);
    });
  }

  _buildFileOnlyBar(fileRef, symbolKey = null) {
    const parsed = this._parseFileRef(fileRef);
    const cleanPath = parsed.file;
    const fullFiles = window.__ARCH_SOURCE_FILES__;
    const hasFull = !!(fullFiles && fullFiles.has(cleanPath));
    if (!cleanPath) return null;

    const card = document.createElement('div');
    card.className = 'dp-code-card';
    const bar = document.createElement('div');
    bar.className = 'dp-code-summary';
    bar.style.borderBottom = 'none';
    bar.style.cursor = 'default';

    const meta = document.createElement('span');
    meta.className = 'dp-code-meta' + (this.onOpenInExplorer ? ' dp-code-meta-link' : '');
    meta.textContent = `출처 · ${fileRef}`;
    if (this.onOpenInExplorer) {
      meta.title = '클릭하여 코드 구조 탐색기에서 열기';
      meta.addEventListener('click', (e) => {
        e.stopPropagation();
        this._triggerOpenInExplorer({
          file: cleanPath,
          line: parsed.line,
          symbol: symbolKey || null,
          dirQuery: cleanPath
        });
      });
    }

    const actions = document.createElement('div');
    actions.className = 'dp-code-actions';

    if (this.onOpenInExplorer) {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'dp-code-btn';
      openBtn.textContent = '탐색기에서 열기';
      openBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._triggerOpenInExplorer({
          file: cleanPath,
          line: parsed.line,
          symbol: symbolKey || null,
          dirQuery: cleanPath
        });
      });
      actions.appendChild(openBtn);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'dp-code-btn';
    copyBtn.textContent = '경로 복사';
    copyBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(fileRef);
        copyBtn.textContent = '복사됨';
        setTimeout(() => { copyBtn.textContent = '경로 복사'; }, 1200);
      } catch {
        // ignore
      }
    });
    actions.appendChild(copyBtn);

    if (hasFull) {
      const targetLine = parsed.line || 1;
      const fullBtn = document.createElement('button');
      fullBtn.type = 'button';
      fullBtn.className = 'dp-code-btn';
      fullBtn.textContent = '전체 파일';
      fullBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._openFullFileModal(cleanPath, targetLine);
      });
      actions.appendChild(fullBtn);
    }

    bar.appendChild(meta);
    bar.appendChild(actions);
    card.appendChild(bar);
    return card;
  }

  _buildSnippetCard(sym, symbolKey = null) {
    const sn = sym.snippet;
    const parsedFile = this._parseFileRef(sn.file || sym.file || '');
    const targetFile = parsedFile.file;
    const targetLine = sn.highlightLine || sn.startLine || parsedFile.line || 1;

    const details = document.createElement('details');
    details.className = 'dp-code-card';
    details.open = true;

    const summary = document.createElement('summary');
    summary.className = 'dp-code-summary';

    const meta = document.createElement('span');
    meta.className = 'dp-code-meta' + (this.onOpenInExplorer && targetFile ? ' dp-code-meta-link' : '');
    const rangeStr = sn.startLine && sn.endLine ? `L${sn.startLine}~L${sn.endLine}` : '';
    meta.textContent = `코드 출처 · ${sn.file || sym.file || ''}${rangeStr ? ` (${rangeStr})` : ''}`;
    meta.title = this.onOpenInExplorer && targetFile
      ? `${meta.textContent} — 클릭하여 탐색기에서 열기`
      : meta.textContent;
    if (this.onOpenInExplorer && targetFile) {
      meta.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._triggerOpenInExplorer({
          file: targetFile,
          line: targetLine,
          symbol: symbolKey || null,
          dirQuery: targetFile
        });
      });
    }

    const actions = document.createElement('div');
    actions.className = 'dp-code-actions';

    if (this.onOpenInExplorer && targetFile) {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'dp-code-btn';
      openBtn.textContent = '탐색기에서 열기';
      openBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._triggerOpenInExplorer({
          file: targetFile,
          line: targetLine,
          symbol: symbolKey || null,
          dirQuery: targetFile
        });
      });
      actions.appendChild(openBtn);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'dp-code-btn';
    copyBtn.textContent = '코드 복사';
    copyBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(sn.code || '');
        copyBtn.textContent = '복사됨';
        setTimeout(() => { copyBtn.textContent = '코드 복사'; }, 1200);
      } catch {
        // ignore
      }
    });
    actions.appendChild(copyBtn);

    const fullFiles = window.__ARCH_SOURCE_FILES__;
    if (sn.file && fullFiles && fullFiles.has(sn.file)) {
      const fullBtn = document.createElement('button');
      fullBtn.type = 'button';
      fullBtn.className = 'dp-code-btn';
      fullBtn.textContent = '전체 파일';
      fullBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._openFullFileModal(sn.file, sn.highlightLine || sn.startLine || 1);
      });
      actions.appendChild(fullBtn);
    }

    summary.appendChild(meta);
    summary.appendChild(actions);
    details.appendChild(summary);

    const scroll = document.createElement('div');
    scroll.className = 'dp-code-scroll';
    this._renderCodeLines(
      scroll,
      sn.code,
      sn.startLine || 1,
      sn.highlightLine || null,
      targetFile ? { file: targetFile, symbol: symbolKey || null } : null
    );
    details.appendChild(scroll);
    return details;
  }

  _openFullFileModal(filePath, highlightLine = 1) {
    const fullFiles = window.__ARCH_SOURCE_FILES__;
    const content = fullFiles?.get(filePath);
    if (!content) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'dp-file-modal-backdrop';

    const modal = document.createElement('div');
    modal.className = 'dp-file-modal';

    const head = document.createElement('div');
    head.className = 'dp-file-modal-head';
    const title = document.createElement('span');
    title.textContent = `${filePath} (L${highlightLine})`;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'dp-close';
    closeBtn.textContent = '×';
    const closeModal = () => backdrop.remove();
    closeBtn.addEventListener('click', closeModal);

    head.appendChild(title);
    head.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'dp-file-modal-body';
    this._renderCodeLines(body, content, 1, highlightLine);

    modal.appendChild(head);
    modal.appendChild(body);
    backdrop.appendChild(modal);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });

    document.body.appendChild(backdrop);
    const hlRow = body.querySelector(`.dp-code-line[data-line="${highlightLine}"]`);
    if (hlRow) hlRow.scrollIntoView({ block: 'center' });
  }
}
