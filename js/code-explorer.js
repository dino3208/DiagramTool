import { renderRawMermaidSvg, fitSimpleNodeBoxes } from './diagram-renderer.js';
import { parseEdges, matchEdgeElements } from './flow-highlighter.js';

/**
 * Code Structure Explorer (Pure Viewer Module).
 * 3-column IDE layout:
 *  - Left: Searchable folder/file tree
 *  - Center Top: Interactive Mermaid diagram (File Dependency Graph | Internal Symbol Graph)
 *  - Center Bottom: Per-file symbol/function outline
 *  - Right: Syntax-highlighted code viewer with line jump & IDE hover tooltips
 */

function escMermaidLabel(str) {
  return String(str || '').replace(/"/g, "'").replace(/[<>]/g, '').trim();
}

export class CodeExplorerController {
  constructor({ rootEl, highlighter, data }) {
    this.rootEl = rootEl;
    this.highlighter = highlighter;
    this.data = data || null;
    this.filesMap = new Map();
    this.symbolIndex = new Map(); // shortName -> [{ name, shortName, file, line, kind, calls: [] }]
    this.calledByMap = new Map(); // shortName -> [{ name, shortName, file, line }]
    this.activeFilePath = null;
    this.activeSymbolName = null;
    this.activeLine = 1;
    this.historyStack = [];
    this.forwardStack = [];
    this.hoveredToken = null;
    this.peekPopoverEl = null;
    this.searchQuery = '';
    this.onlyKeyFiles = false;
    this.treeMode = this._loadPref('ce_tree_mode', 'default') === 'ide' ? 'ide' : 'default';
    this.mergePublicPrivate = this._loadPref('ce_merge_pub_priv', '0') === '1';
    this.outlineSortMode = 'line'; // 'line' | 'importance'
    this.paneVisibility = { tree: true, graph: true, outline: true, code: true };
    this.expandedDirs = new Set();
    this.allDirPaths = new Set();
    this.graphMode = 'deps'; // 'deps' | 'symbols' | 'calls'
    this.graphRenderSeq = 0;
    this.graphPanZoom = null;
    this.graphNodeActions = new Map(); // mermaidNodeId -> () => void

    this._buildLayout();
    if (data) this.updateData(data, highlighter);
  }

  _buildLayout() {
    if (!this.rootEl) return;
    this.rootEl.innerHTML = `
      <div class="ce-layout-bar" data-ce="layoutBar" role="toolbar" aria-label="코드 탐색기 패널 표시 전환">
        <span class="ce-layout-bar-label">패널</span>
        <div class="ce-layout-toggles">
          <button type="button" class="ce-layout-btn active" data-pane="tree" aria-pressed="true">솔루션 탐색기</button>
          <button type="button" class="ce-layout-btn active" data-pane="graph" aria-pressed="true">그래프</button>
          <button type="button" class="ce-layout-btn active" data-pane="outline" aria-pressed="true">함수 목록</button>
          <button type="button" class="ce-layout-btn active" data-pane="code" aria-pressed="true">코드 미리보기</button>
        </div>
        <button type="button" class="ce-layout-reset-btn" data-ce="resetLayout" hidden>전체 표시</button>
      </div>

      <div class="ce-panes-row" data-ce="panesRow">
      <aside class="ce-tree-pane" data-ce="treePane">
        <div class="ce-pane-head">
          <span class="ce-pane-title">탐색기</span>
          <div class="ce-tree-head-right">
            <button type="button" class="ce-tree-tool-btn" data-ce="expandAll" title="모든 폴더 펼치기" aria-label="모든 폴더 펼치기"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 15l5 5 5-5M7 9l5-5 5 5"/></svg></button>
            <button type="button" class="ce-tree-tool-btn" data-ce="collapseAll" title="모든 폴더 접기" aria-label="모든 폴더 접기"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 20l5-5 5 5M7 4l5 5 5-5"/></svg></button>
            <span class="ce-pane-count" data-ce="fileCount">0개</span>
          </div>
        </div>
        <div class="ce-folder-bar" data-ce="folderBar" hidden>
          <button type="button" class="ce-folder-btn" data-ce="linkFolderBtn">로컬 폴더 연결</button>
        </div>
        <div class="ce-search-wrap">
          <div class="ce-tree-mode-bar" data-ce="treeModeBar" role="tablist" aria-label="파일 트리 보기 모드">
            <div class="ce-tree-mode-seg">
              <button type="button" class="ce-tree-mode-btn active" data-tmode="default" role="tab" aria-selected="true">기본</button>
              <button type="button" class="ce-tree-mode-btn" data-tmode="ide" role="tab" aria-selected="false">IDE (Source)</button>
            </div>
            <button type="button" class="ce-merge-pp-btn" data-ce="mergePpBtn" hidden aria-pressed="false" title="언리얼 Public / Private 폴더를 가상 병합해 .h와 .cpp를 한 폴더에 나란히 표시">Public/Private 병합</button>
          </div>
          <input type="text" class="ce-search-input" data-ce="search" placeholder="파일명 또는 심볼 검색..." />
          <div class="ce-tree-filter-row">
            <button type="button" class="ce-key-filter-btn" data-ce="keyFilter" aria-pressed="false" title="피참조 허브·아키텍처 심볼·진입점 핵심 파일만 모아보기">주요 파일만</button>
            <span class="ce-tree-legend" title="현재 선택된 파일 기준: 파랑=참조(입력), 노랑=피참조(출력)">
              <span class="ce-link-dot in"></span>입력
              <span class="ce-link-dot out"></span>출력
            </span>
          </div>
        </div>
        <div class="ce-tree-list" data-ce="treeList"></div>
      </aside>

      <div class="split-handle" data-ce="splitLeft" title="좌우로 드래그하여 파일 트리 너비 조절 (더블클릭 초기화)"></div>

      <section class="ce-mid-pane" data-ce="midPane">
        <div class="ce-mid-header">
          <div class="ce-mid-nav">
            <div class="ce-nav-btns">
              <button type="button" class="dp-back-btn ce-nav-btn" data-ce="backBtn" disabled title="뒤로 (Alt+←)" aria-label="뒤로"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></button>
              <button type="button" class="dp-back-btn ce-nav-btn" data-ce="forwardBtn" disabled title="앞으로 (Alt+→)" aria-label="앞으로"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg></button>
            </div>
            <span class="ce-active-path" data-ce="activePath">파일을 선택하세요</span>
          </div>
          <div class="ce-mid-tools">
            <div class="ce-graph-switch" data-ce="graphSwitch">
              <button type="button" class="ce-gmode-btn active" data-gmode="deps">파일 연결도</button>
              <button type="button" class="ce-gmode-btn" data-gmode="symbols">내부 구조도</button>
              <button type="button" class="ce-gmode-btn" data-gmode="calls">함수 호출 흐름</button>
            </div>
            <button type="button" class="dp-code-btn" data-ce="copyPathBtn" hidden>경로 복사</button>
          </div>
        </div>

        <div class="ce-graph-wrap" data-ce="graphWrap">
          <div class="ce-graph-canvas" data-ce="graphCanvas"></div>
          <div class="ce-graph-hint" data-ce="graphHint">박스 클릭: 연결 파일로 이동</div>
          <div class="ce-graph-zoom">
            <button type="button" class="zoom-btn" data-ce="zoomIn" title="확대" aria-label="확대">+</button>
            <button type="button" class="zoom-btn" data-ce="zoomOut" title="축소" aria-label="축소">&minus;</button>
            <button type="button" class="zoom-btn" data-ce="zoomReset" title="화면에 맞춤">맞춤</button>
          </div>
        </div>

        <div class="split-handle-h" data-ce="splitMidH" title="상하로 드래그하여 다이어그램·목록 비율 조절 (더블클릭 초기화)"></div>

        <div class="ce-outline-pane" data-ce="outlinePane">
          <div class="ce-outline-head">
            <span class="ce-pane-title" data-ce="outlineTitle">파일 내부 구조 · 함수 목록</span>
            <div class="ce-outline-head-right">
              <button type="button" class="ce-outline-sort-btn" data-ce="outlineSort" aria-pressed="false" title="줄 번호 순 / 중요도 순(핵심 심볼 · RPC · 피호출 · 호출 수) 전환">정렬: 줄 순서</button>
              <span class="ce-pane-count" data-ce="linkStats"></span>
            </div>
          </div>
          <div class="ce-outline-scroll" data-ce="midBody"></div>
        </div>
      </section>

      <div class="split-handle" data-ce="splitRight" title="좌우로 드래그하여 코드 뷰어 너비 조절 (더블클릭 초기화)"></div>

      <section class="ce-code-pane" data-ce="codePane">
        <div class="ce-pane-head">
          <span class="ce-pane-title" data-ce="codeHeadTitle">코드 미리보기</span>
          <span class="ce-pane-count" data-ce="codeModeBadge"></span>
        </div>
        <div class="ce-code-body" data-ce="codeBody"></div>
      </section>
      </div>
    `;

    this.els = {
      layoutBar: this.rootEl.querySelector('[data-ce="layoutBar"]'),
      resetLayoutBtn: this.rootEl.querySelector('[data-ce="resetLayout"]'),
      treePane: this.rootEl.querySelector('[data-ce="treePane"]'),
      midPane: this.rootEl.querySelector('[data-ce="midPane"]'),
      outlinePane: this.rootEl.querySelector('[data-ce="outlinePane"]'),
      codePane: this.rootEl.querySelector('[data-ce="codePane"]'),
      graphWrap: this.rootEl.querySelector('[data-ce="graphWrap"]'),
      splitLeft: this.rootEl.querySelector('[data-ce="splitLeft"]'),
      splitRight: this.rootEl.querySelector('[data-ce="splitRight"]'),
      splitMidH: this.rootEl.querySelector('[data-ce="splitMidH"]'),
      fileCount: this.rootEl.querySelector('[data-ce="fileCount"]'),
      expandAllBtn: this.rootEl.querySelector('[data-ce="expandAll"]'),
      collapseAllBtn: this.rootEl.querySelector('[data-ce="collapseAll"]'),
      folderBar: this.rootEl.querySelector('[data-ce="folderBar"]'),
      linkFolderBtn: this.rootEl.querySelector('[data-ce="linkFolderBtn"]'),
      treeModeBar: this.rootEl.querySelector('[data-ce="treeModeBar"]'),
      mergePpBtn: this.rootEl.querySelector('[data-ce="mergePpBtn"]'),
      search: this.rootEl.querySelector('[data-ce="search"]'),
      keyFilterBtn: this.rootEl.querySelector('[data-ce="keyFilter"]'),
      treeList: this.rootEl.querySelector('[data-ce="treeList"]'),
      backBtn: this.rootEl.querySelector('[data-ce="backBtn"]'),
      forwardBtn: this.rootEl.querySelector('[data-ce="forwardBtn"]'),
      activePath: this.rootEl.querySelector('[data-ce="activePath"]'),
      copyPathBtn: this.rootEl.querySelector('[data-ce="copyPathBtn"]'),
      graphSwitch: this.rootEl.querySelector('[data-ce="graphSwitch"]'),
      graphCanvas: this.rootEl.querySelector('[data-ce="graphCanvas"]'),
      graphHint: this.rootEl.querySelector('[data-ce="graphHint"]'),
      zoomIn: this.rootEl.querySelector('[data-ce="zoomIn"]'),
      zoomOut: this.rootEl.querySelector('[data-ce="zoomOut"]'),
      zoomReset: this.rootEl.querySelector('[data-ce="zoomReset"]'),
      outlineTitle: this.rootEl.querySelector('[data-ce="outlineTitle"]'),
      outlineSortBtn: this.rootEl.querySelector('[data-ce="outlineSort"]'),
      linkStats: this.rootEl.querySelector('[data-ce="linkStats"]'),
      midBody: this.rootEl.querySelector('[data-ce="midBody"]'),
      codeHeadTitle: this.rootEl.querySelector('[data-ce="codeHeadTitle"]'),
      codeModeBadge: this.rootEl.querySelector('[data-ce="codeModeBadge"]'),
      codeBody: this.rootEl.querySelector('[data-ce="codeBody"]')
    };

    this.els.search.addEventListener('input', () => {
      this.searchQuery = this.els.search.value.trim().toLowerCase();
      this._renderTree();
    });

    if (this.els.treeModeBar) {
      this.els.treeModeBar.querySelectorAll('.ce-tree-mode-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = btn.dataset.tmode === 'ide' ? 'ide' : 'default';
          if (this.treeMode === next) return;
          this.treeMode = next;
          this._savePref('ce_tree_mode', next);
          this._syncTreeModeUI();
          if (this.activeFilePath) this._expandAncestors(this.activeFilePath);
          this._renderTree();
        });
      });
    }
    if (this.els.mergePpBtn) {
      this.els.mergePpBtn.addEventListener('click', () => {
        this.mergePublicPrivate = !this.mergePublicPrivate;
        this._savePref('ce_merge_pub_priv', this.mergePublicPrivate ? '1' : '0');
        this._syncTreeModeUI();
        if (this.activeFilePath) this._expandAncestors(this.activeFilePath);
        this._renderTree();
      });
    }
    this._syncTreeModeUI();

    if (this.els.keyFilterBtn) {
      this.els.keyFilterBtn.addEventListener('click', () => {
        this.onlyKeyFiles = !this.onlyKeyFiles;
        this.els.keyFilterBtn.classList.toggle('active', this.onlyKeyFiles);
        this.els.keyFilterBtn.setAttribute('aria-pressed', String(this.onlyKeyFiles));
        this._renderTree();
      });
    }

    if (this.els.layoutBar) {
      this.els.layoutBar.querySelectorAll('.ce-layout-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pane = btn.dataset.pane;
          if (!pane || !(pane in this.paneVisibility)) return;
          const visibleCount = Object.values(this.paneVisibility).filter(Boolean).length;
          if (this.paneVisibility[pane] && visibleCount <= 1) return; // keep at least 1 pane open
          this.paneVisibility[pane] = !this.paneVisibility[pane];
          this._syncPaneVisibility();
        });
      });
    }
    if (this.els.resetLayoutBtn) {
      this.els.resetLayoutBtn.addEventListener('click', () => {
        this.paneVisibility = { tree: true, graph: true, outline: true, code: true };
        this._syncPaneVisibility();
      });
    }

    if (this.els.outlineSortBtn) {
      this.els.outlineSortBtn.addEventListener('click', () => {
        this.outlineSortMode = this.outlineSortMode === 'importance' ? 'line' : 'importance';
        const isImp = this.outlineSortMode === 'importance';
        this.els.outlineSortBtn.classList.toggle('active', isImp);
        this.els.outlineSortBtn.setAttribute('aria-pressed', String(isImp));
        this.els.outlineSortBtn.textContent = isImp ? '정렬: 중요도 순' : '정렬: 줄 순서';
        if (this.activeFilePath && this.filesMap.has(this.activeFilePath)) {
          this._renderOutline(this.filesMap.get(this.activeFilePath));
        }
      });
    }

    if (this.els.expandAllBtn) {
      this.els.expandAllBtn.addEventListener('click', () => {
        for (const p of this.allDirPaths) this.expandedDirs.add(p);
        this._renderTree();
      });
    }
    if (this.els.collapseAllBtn) {
      this.els.collapseAllBtn.addEventListener('click', () => {
        this.expandedDirs.clear();
        this._renderTree();
      });
    }

    if (this.els.linkFolderBtn) {
      this.els.linkFolderBtn.addEventListener('click', () => {
        window.__ARCH_LINK_FOLDER__?.();
      });
    }

    this.els.backBtn.addEventListener('click', () => this._goBack());
    if (this.els.forwardBtn) {
      this.els.forwardBtn.addEventListener('click', () => this._goForward());
    }

    this.els.copyPathBtn.addEventListener('click', async () => {
      if (!this.activeFilePath) return;
      try {
        await navigator.clipboard.writeText(this.activeFilePath);
        const orig = this.els.copyPathBtn.textContent;
        this.els.copyPathBtn.textContent = '복사됨';
        setTimeout(() => { this.els.copyPathBtn.textContent = orig; }, 1200);
      } catch {
        // ignore
      }
    });

    this.els.graphSwitch.querySelectorAll('.ce-gmode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.gmode;
        this.graphMode = (mode === 'symbols' || mode === 'calls') ? mode : 'deps';
        this.els.graphSwitch.querySelectorAll('.ce-gmode-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.gmode === this.graphMode);
        });
        if (this.activeFilePath && this.filesMap.has(this.activeFilePath)) {
          this._renderGraph(this.filesMap.get(this.activeFilePath));
        }
      });
    });

    this.els.zoomIn.addEventListener('click', () => this.graphPanZoom?.zoomIn());
    this.els.zoomOut.addEventListener('click', () => this.graphPanZoom?.zoomOut());
    this.els.zoomReset.addEventListener('click', () => {
      if (this.graphPanZoom) {
        this.graphPanZoom.resize();
        this.graphPanZoom.fit();
        this.graphPanZoom.center();
      }
    });

    if (typeof ResizeObserver === 'function' && this.els.graphCanvas) {
      let ceTimer = null;
      new ResizeObserver(() => {
        if (this.rootEl.hidden || !this.graphPanZoom) return;
        clearTimeout(ceTimer);
        ceTimer = setTimeout(() => {
          this.graphPanZoom?.resize();
          this.graphPanZoom?.fit();
          this.graphPanZoom?.center();
        }, 80);
      }).observe(this.els.graphCanvas);
    }

    // Pointer click delegation for diagram nodes (distinguishes click vs pan drag)
    let downState = null;
    this.els.graphCanvas.addEventListener('pointerdown', (e) => {
      const target = e.target?.closest ? e.target : e.target?.parentElement;
      const nodeG = target ? target.closest('g.node, g[data-id]') : null;
      downState = nodeG ? { x: e.clientX, y: e.clientY, node: nodeG } : null;
    }, true);

    this.els.graphCanvas.addEventListener('pointerup', (e) => {
      if (!downState?.node) return;
      const { x, y, node } = downState;
      downState = null;
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      if (dx * dx + dy * dy > 64) return;
      const nid = this._resolveGraphNodeId(node);
      if (nid && this.graphNodeActions.has(nid)) {
        this.graphNodeActions.get(nid)();
      }
    }, true);

    this._bindSplitters();
    this._bindCodeNavigation();
  }

  _bindCodeNavigation() {
    this.els.codeBody.addEventListener('mouseover', (e) => {
      const span = e.target?.closest?.('.dp-code-txt span[data-tok]');
      if (!span) return;
      const tok = span.getAttribute('data-tok');
      if (!tok) return;
      const lineRow = span.closest('.dp-code-line');
      const line = parseInt(lineRow?.dataset?.line || '0', 10) || this.activeLine || 1;
      this.hoveredToken = { tok, span, line };
      if (!span.classList.contains('tok-clickable')) {
        const defs = this._collectDefinitions(tok, line);
        if (defs.length) span.classList.add('tok-clickable');
      }
    });

    this.els.codeBody.addEventListener('mouseout', (e) => {
      const span = e.target?.closest?.('.dp-code-txt span[data-tok]');
      if (!span) return;
      if (this.hoveredToken?.span === span) {
        this.hoveredToken = null;
      }
    });

    // Go-to-definition click / Ctrl+click on project symbol & header tokens inside code preview
    this.els.codeBody.addEventListener('click', (e) => {
      const sel = window.getSelection?.()?.toString?.() || '';
      if (sel.trim()) return;

      const lineRow = e.target?.closest?.('.dp-code-line');
      const originLine = parseInt(lineRow?.dataset?.line || '0', 10) || this.activeLine || 1;
      if (lineRow) this.activeLine = originLine;

      const span = e.target?.closest?.('.dp-code-txt span[data-tok]');
      if (!span) return;
      const tok = span.getAttribute('data-tok');
      if (!tok) return;

      const jumped = this._triggerGoToDefinition(tok, span.getBoundingClientRect(), originLine);
      if (jumped) {
        e.stopPropagation();
      }
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('keydown', (e) => {
        if (!this.rootEl || this.rootEl.hidden) return;
        const tag = (e.target?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;

        if (e.key === 'Escape' && this.peekPopoverEl && !this.peekPopoverEl.hidden) {
          e.preventDefault();
          this._closePeekPopover();
          return;
        }
        if (e.altKey && e.key === 'ArrowLeft') {
          e.preventDefault();
          this._goBack();
          return;
        }
        if (e.altKey && e.key === 'ArrowRight') {
          e.preventDefault();
          this._goForward();
          return;
        }
        if (e.key === 'F12') {
          if (!this.hoveredToken?.tok) return;
          e.preventDefault();
          const { tok, span, line } = this.hoveredToken;
          const rect = span?.getBoundingClientRect?.() || this.els.codeBody.getBoundingClientRect();
          if (e.shiftKey) {
            this._triggerFindReferences(tok, rect, line);
          } else {
            this._triggerGoToDefinition(tok, rect, line);
          }
        }
      });

      document.addEventListener('mousedown', (e) => {
        if (!this.peekPopoverEl || this.peekPopoverEl.hidden) return;
        if (this.peekPopoverEl.contains(e.target)) return;
        this._closePeekPopover();
      });
    }
  }

  _syncNavButtons() {
    if (this.els.backBtn) {
      this.els.backBtn.disabled = this.historyStack.length === 0;
    }
    if (this.els.forwardBtn) {
      this.els.forwardBtn.disabled = this.forwardStack.length === 0;
    }
  }

  _getCurrentLocation() {
    const highlighted = this.els.codeBody?.querySelector?.('.dp-code-line.highlight');
    const hlLine = parseInt(highlighted?.dataset?.line || '0', 10);
    return {
      file: this.activeFilePath,
      line: this.activeLine || hlLine || 1,
      symbol: this.activeSymbolName || null
    };
  }

  _navigateTo(file, { line = 1, symbol = null, pushHistory = true, clearForward = true } = {}) {
    if (!file || !this.filesMap.has(file)) return false;
    const targetLine = line || 1;
    this._closePeekPopover();

    if (pushHistory && this.activeFilePath) {
      const cur = this._getCurrentLocation();
      if (cur.file !== file || cur.line !== targetLine) {
        this.historyStack.push(cur);
        if (this.historyStack.length > 60) this.historyStack.shift();
        if (clearForward) this.forwardStack = [];
      }
    }

    if (file === this.activeFilePath) {
      this.activeLine = targetLine;
      if (symbol) this.activeSymbolName = symbol;
      this._scrollToCodeLine(targetLine);
      this._syncNavButtons();
      return true;
    }

    this._selectFile(file, {
      pushHistory: false,
      highlightLine: targetLine,
      focusSymbol: symbol
    });
    this._syncNavButtons();
    return true;
  }

  _goBack() {
    if (!this.historyStack.length) return;
    this._closePeekPopover();
    if (this.activeFilePath) {
      this.forwardStack.push(this._getCurrentLocation());
      if (this.forwardStack.length > 60) this.forwardStack.shift();
    }
    const prev = this.historyStack.pop();
    if (!prev?.file) {
      this._syncNavButtons();
      return;
    }
    this._navigateTo(prev.file, {
      line: prev.line || 1,
      symbol: prev.symbol || null,
      pushHistory: false,
      clearForward: false
    });
  }

  _goForward() {
    if (!this.forwardStack.length) return;
    this._closePeekPopover();
    if (this.activeFilePath) {
      this.historyStack.push(this._getCurrentLocation());
      if (this.historyStack.length > 60) this.historyStack.shift();
    }
    const next = this.forwardStack.pop();
    if (!next?.file) {
      this._syncNavButtons();
      return;
    }
    this._navigateTo(next.file, {
      line: next.line || 1,
      symbol: next.symbol || null,
      pushHistory: false,
      clearForward: false
    });
  }

  _fileExtRole(filePath) {
    const clean = String(filePath || '').replace(/\\/g, '/');
    const name = clean.includes('/') ? clean.slice(clean.lastIndexOf('/') + 1) : clean;
    const dot = name.lastIndexOf('.');
    const base = (dot >= 0 ? name.slice(0, dot) : name).toLowerCase();
    const ext = (dot >= 0 ? name.slice(dot) : '').toLowerCase();
    let role = 'other';
    if (/^\.(?:h|hpp|hh|hxx|inl)$/.test(ext)) role = 'header';
    else if (/^\.(?:cpp|cc|cxx|c|mm)$/.test(ext)) role = 'impl';
    return { base, ext, role };
  }

  _collectDefinitions(rawTok, originLine = null) {
    if (!rawTok || !this.filesMap.size) return [];
    const headerRec = this._lookupProjectHeader(rawTok);
    if (headerRec && headerRec.targetFile && this.filesMap.has(headerRec.targetFile)) {
      return [{
        file: headerRec.targetFile,
        line: 1,
        name: headerRec.name,
        kind: '헤더',
        sig: headerRec.sig || headerRec.targetFile
      }];
    }

    const tok = String(rawTok).trim().replace(/\([^)]*\)\s*$/, '');
    const shortTok = this._shortSymName(tok);
    if (!shortTok) return [];

    const byKey = new Map();
    const addCandidate = (cand) => {
      if (!cand || !cand.file || !this.filesMap.has(cand.file)) return;
      const ln = cand.line || 1;
      const key = `${cand.file}:${ln}`;
      const prev = byKey.get(key);
      if (!prev || (!prev.sig && cand.sig)) {
        byKey.set(key, {
          file: cand.file,
          line: ln,
          name: cand.name || shortTok,
          kind: cand.kind || 'Symbol',
          sig: cand.sig || ''
        });
      }
    };

    // 1. Collect from symbolIndex (all scanned symbols across filesMap)
    const idxRecs = this.symbolIndex.get(shortTok) || [];
    for (const r of idxRecs) {
      const entry = this.filesMap.get(r.file);
      const fullSym = entry?.symbols?.find((s) => s.name === r.name && (s.line || 1) === (r.line || 1));
      addCandidate({
        file: r.file,
        line: r.line || 1,
        name: r.name,
        kind: r.kind || fullSym?.kind || 'Symbol',
        sig: fullSym?.sig || ''
      });
    }

    // 2. Collect from architecture data.symbols
    const symDict = this.data?.symbols || {};
    for (const [sKey, sym] of Object.entries(symDict)) {
      if (sKey !== tok && sKey !== shortTok && this._shortSymName(sKey) !== shortTok) continue;
      const rawRef = sym?.snippet?.file || sym?.file;
      const matched = this._matchFilePath(rawRef);
      if (!matched) continue;
      const m = String(sym?.file || '').match(/:(\d+)/);
      const ln = sym?.snippet?.highlightLine || (m ? parseInt(m[1], 10) : 1);
      addCandidate({
        file: matched,
        line: ln,
        name: sKey,
        kind: sym.kind || 'Symbol',
        sig: sym.sig || ''
      });
    }

    // 3. Direct file name match fallback
    if (!byKey.size) {
      const matchedFile = this._matchFilePath(tok);
      if (matchedFile) {
        addCandidate({ file: matchedFile, line: 1, name: matchedFile, kind: 'File', sig: matchedFile });
      }
    }

    const list = Array.from(byKey.values());
    if (list.length <= 1) return list;

    const curInfo = this._fileExtRole(this.activeFilePath);
    const curLine = originLine || this.activeLine || 1;
    const score = (c) => {
      let s = 0;
      const info = this._fileExtRole(c.file);
      const sameBase = curInfo.base && info.base === curInfo.base;
      const oppositeRole = (curInfo.role === 'header' && info.role === 'impl')
        || (curInfo.role === 'impl' && info.role === 'header');
      if (sameBase && oppositeRole) s += 100;
      else if (sameBase) s += 15;
      if (c.name === tok) s += 30;
      const isCurrentSpot = c.file === this.activeFilePath && Math.abs((c.line || 1) - curLine) <= 1;
      if (!isCurrentSpot) s += 20;
      return s;
    };

    list.sort((a, b) => score(b) - score(a) || a.file.localeCompare(b.file) || (a.line - b.line));
    return list;
  }

  _collectReferences(rawTok) {
    const tok = String(rawTok || '').trim().replace(/^[`"'<]+|[`"'>]+$/g, '').replace(/\([^)]*\)\s*$/, '');
    const shortTok = this._shortSymName(tok);
    if (!shortTok || !this.filesMap.size) return [];

    const byKey = new Map();
    const addRef = (item) => {
      if (!item?.file || !this.filesMap.has(item.file)) return;
      const ln = item.line || 1;
      const key = `${item.file}:${ln}`;
      const prev = byKey.get(key);
      if (!prev || (!prev.sig && item.sig)) {
        byKey.set(key, item);
      }
    };

    // 1. From calledByMap
    const callers = this.calledByMap.get(shortTok) || [];
    for (const c of callers) {
      addRef({
        file: c.file,
        line: c.line || 1,
        name: c.name || c.shortName,
        kind: '호출처',
        sig: c.label ? `${c.name} — ${c.label}` : `${c.name}()`
      });
    }

    // 2. Scan available full source files for exact token references
    const esc = shortTok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${esc}\\b`);
    const fullFiles = typeof window !== 'undefined' ? window.__ARCH_SOURCE_FILES__ : null;
    const defs = new Set(this._collectDefinitions(tok).map((d) => `${d.file}:${d.line}`));
    let scannedHits = 0;

    for (const entry of this.filesMap.values()) {
      if (scannedHits >= 60) break;
      const text = fullFiles?.get(entry.path) ?? entry.code ?? null;
      if (!text || !text.includes(shortTok)) continue;
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i];
        if (!re.test(lineText)) continue;
        const ln = i + 1;
        if (defs.has(`${entry.path}:${ln}`)) continue;
        addRef({
          file: entry.path,
          line: ln,
          name: shortTok,
          kind: '참조',
          sig: lineText.trim().slice(0, 120)
        });
        scannedHits += 1;
        if (scannedHits >= 60) break;
      }
    }

    return Array.from(byKey.values()).sort((a, b) => a.file.localeCompare(b.file) || (a.line - b.line));
  }

  _triggerGoToDefinition(tok, anchorRect, originLine = null) {
    if (originLine) this.activeLine = originLine;
    const defs = this._collectDefinitions(tok, originLine);
    if (!defs.length) return false;

    if (defs.length === 1) {
      return this._navigateTo(defs[0].file, {
        line: defs[0].line,
        symbol: defs[0].name
      });
    }

    const enriched = defs.map((d) => {
      const roleInfo = this._fileExtRole(d.file);
      const badge = roleInfo.role === 'header'
        ? '선언'
        : roleInfo.role === 'impl'
          ? '구현'
          : (d.kind || '정의');
      return { ...d, badge };
    });

    this._openPeekPopover({
      title: `정의 선택 · ${tok} (${enriched.length})`,
      items: enriched,
      anchorRect
    });
    return true;
  }

  _triggerFindReferences(tok, anchorRect, originLine = null) {
    if (originLine) this.activeLine = originLine;
    const refs = this._collectReferences(tok);
    this._openPeekPopover({
      title: `참조 찾기 · ${tok} (${refs.length})`,
      items: refs.map((r) => ({ ...r, badge: r.kind || '참조' })),
      anchorRect,
      emptyText: `'${tok}'에 대한 호출 또는 참조를 찾지 못했습니다.`
    });
    return true;
  }

  _ensurePeekPopover() {
    if (this.peekPopoverEl) return this.peekPopoverEl;
    const el = document.createElement('div');
    el.className = 'ce-peek-popover';
    el.hidden = true;
    document.body.appendChild(el);
    this.peekPopoverEl = el;
    return el;
  }

  _closePeekPopover() {
    if (this.peekPopoverEl) this.peekPopoverEl.hidden = true;
  }

  _openPeekPopover({ title, items, anchorRect, emptyText = '일치하는 항목이 없습니다.' }) {
    const pop = this._ensurePeekPopover();
    pop.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'ce-peek-head';
    const titleEl = document.createElement('span');
    titleEl.className = 'ce-peek-title';
    titleEl.textContent = title;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ce-peek-close';
    closeBtn.textContent = '×';
    closeBtn.title = '닫기 (Esc)';
    closeBtn.addEventListener('click', () => this._closePeekPopover());
    head.appendChild(titleEl);
    head.appendChild(closeBtn);
    pop.appendChild(head);

    const list = document.createElement('div');
    list.className = 'ce-peek-list';
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'ce-peek-empty';
      empty.textContent = emptyText;
      list.appendChild(empty);
    } else {
      items.forEach((item, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ce-peek-item' + (idx === 0 ? ' primary' : '');

        const topRow = document.createElement('div');
        topRow.className = 'ce-peek-item-top';

        const badge = document.createElement('span');
        badge.className = 'ce-peek-badge';
        badge.textContent = item.badge || item.kind || '정의';

        const loc = document.createElement('span');
        loc.className = 'ce-peek-loc';
        loc.textContent = `${item.file}:${item.line || 1}`;
        loc.title = `${item.file}:${item.line || 1}`;

        topRow.appendChild(badge);
        topRow.appendChild(loc);
        btn.appendChild(topRow);

        if (item.sig) {
          const sig = document.createElement('div');
          sig.className = 'ce-peek-sig';
          sig.textContent = item.sig;
          btn.appendChild(sig);
        }

        btn.addEventListener('click', () => {
          this._navigateTo(item.file, {
            line: item.line || 1,
            symbol: item.name || null
          });
        });
        list.appendChild(btn);
      });
    }
    pop.appendChild(list);

    pop.hidden = false;
    const pad = 12;
    const popRect = pop.getBoundingClientRect();
    let left = anchorRect ? anchorRect.left : (window.innerWidth - popRect.width) / 2;
    let top = anchorRect ? anchorRect.bottom + 6 : 120;
    if (left + popRect.width > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - popRect.width - pad);
    }
    if (top + popRect.height > window.innerHeight - pad) {
      top = Math.max(pad, (anchorRect ? anchorRect.top : window.innerHeight / 2) - popRect.height - 6);
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  _syncPaneVisibility() {
    const pv = this.paneVisibility;
    const midVisible = pv.graph || pv.outline;

    if (this.els.treePane) this.els.treePane.hidden = !pv.tree;
    if (this.els.midPane) this.els.midPane.hidden = !midVisible;
    if (this.els.graphWrap) this.els.graphWrap.hidden = !pv.graph;
    if (this.els.outlinePane) this.els.outlinePane.hidden = !pv.outline;
    if (this.els.codePane) this.els.codePane.hidden = !pv.code;

    // Expand single remaining pane cleanly
    if (this.els.graphWrap) {
      this.els.graphWrap.classList.toggle('ce-expand-full', pv.graph && !pv.outline);
    }
    if (this.els.codePane) {
      this.els.codePane.classList.toggle('ce-expand-full', pv.code && !midVisible);
    }
    if (this.els.treePane) {
      this.els.treePane.classList.toggle('ce-expand-full', pv.tree && !midVisible && !pv.code);
    }

    // Hide adjacent drag splitters when either side is hidden
    if (this.els.splitLeft) {
      this.els.splitLeft.hidden = !(pv.tree && (midVisible || pv.code));
    }
    if (this.els.splitRight) {
      this.els.splitRight.hidden = !(pv.code && midVisible);
    }
    if (this.els.splitMidH) {
      this.els.splitMidH.hidden = !(pv.graph && pv.outline);
    }

    if (this.els.layoutBar) {
      this.els.layoutBar.querySelectorAll('.ce-layout-btn').forEach((btn) => {
        const active = !!pv[btn.dataset.pane];
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }
    if (this.els.resetLayoutBtn) {
      const anyHidden = Object.values(pv).some((v) => !v);
      this.els.resetLayoutBtn.hidden = !anyHidden;
    }

    if (pv.graph) {
      this.refitGraph();
    }
  }

  _bindSplitters() {
    const bindHorizontal = (handle, targetPane, direction, minW, maxRatio, defaultCss) => {
      if (!handle || !targetPane) return;
      let dragging = false;
      let startX = 0;
      let startW = 0;

      handle.addEventListener('pointerdown', (e) => {
        dragging = true;
        startX = e.clientX;
        startW = targetPane.getBoundingClientRect().width;
        handle.classList.add('dragging');
        handle.setPointerCapture(e.pointerId);
      });
      handle.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const delta = direction === 'left' ? (e.clientX - startX) : (startX - e.clientX);
        const maxW = Math.max(minW + 80, this.rootEl.getBoundingClientRect().width * maxRatio);
        const nextW = Math.min(maxW, Math.max(minW, startW + delta));
        targetPane.style.width = `${Math.round(nextW)}px`;
      });
      const finish = () => {
        if (!dragging) return;
        dragging = false;
        handle.classList.remove('dragging');
        this.refitGraph();
      };
      handle.addEventListener('pointerup', finish);
      handle.addEventListener('pointercancel', finish);
      handle.addEventListener('dblclick', () => {
        targetPane.style.width = defaultCss;
        this.refitGraph();
      });
    };

    bindHorizontal(this.els.splitLeft, this.els.treePane, 'left', 150, 0.4, '');
    bindHorizontal(this.els.splitRight, this.els.codePane, 'right', 220, 0.65, '');

    const hHandle = this.els.splitMidH;
    const gWrap = this.els.graphWrap;
    const midPane = this.els.midPane;
    if (hHandle && gWrap && midPane) {
      let dragging = false;
      let startY = 0;
      let startH = 0;
      hHandle.addEventListener('pointerdown', (e) => {
        dragging = true;
        startY = e.clientY;
        startH = gWrap.getBoundingClientRect().height;
        hHandle.classList.add('dragging');
        hHandle.setPointerCapture(e.pointerId);
      });
      hHandle.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const midH = midPane.getBoundingClientRect().height;
        const maxH = Math.max(180, midH - 180);
        const nextH = Math.min(maxH, Math.max(130, startH + (e.clientY - startY)));
        gWrap.style.height = `${Math.round(nextH)}px`;
      });
      const finishH = () => {
        if (!dragging) return;
        dragging = false;
        hHandle.classList.remove('dragging');
        this.refitGraph();
      };
      hHandle.addEventListener('pointerup', finishH);
      hHandle.addEventListener('pointercancel', finishH);
      hHandle.addEventListener('dblclick', () => {
        gWrap.style.height = '52%';
        this.refitGraph();
      });
    }
  }

  _resolveGraphNodeId(g) {
    if (!g) return null;
    const dataId = g.getAttribute('data-id');
    if (dataId && this.graphNodeActions.has(dataId)) return dataId;
    const gid = g.id || '';
    const m = gid.match(/^flowchart-(.+)-\d+$/);
    if (m && this.graphNodeActions.has(m[1])) return m[1];
    for (const k of this.graphNodeActions.keys()) {
      if (new RegExp(`(?:^|[-_])${k}(?:[-_]|$)`).test(gid)) return k;
    }
    return null;
  }

  _normalizeFilePath(raw) {
    return String(raw || '').replace(/\\/g, '/').replace(/:\d+(?:-\d+)?$/, '').replace(/^\/+/, '').trim();
  }

  _rebuildProjectSymbolIndex() {
    this.projectSymbolIndex = new Map();
    for (const entry of this.filesMap.values()) {
      for (const sym of (entry.symbols || [])) {
        if (!sym || !sym.name) continue;
        const shortName = sym.name.includes('::') ? sym.name.split('::').pop() : sym.name;
        const rec = {
          name: sym.name,
          kind: sym.kind || 'Project Symbol',
          file: `${entry.path}:${sym.line || 1}`,
          targetFile: entry.path,
          line: sym.line || 1,
          sig: sym.sig || '',
          doc: sym.doc || sym.desc || '',
          clickable: true
        };
        const keys = shortName && shortName !== sym.name ? [sym.name, shortName] : [sym.name];
        for (const k of keys) {
          const prev = this.projectSymbolIndex.get(k);
          // Prefer entries with doc comments or header definitions
          if (!prev || (!prev.doc && rec.doc) || (prev.targetFile.endsWith('.cpp') && rec.targetFile.endsWith('.h'))) {
            this.projectSymbolIndex.set(k, rec);
          }
        }
      }
    }
  }

  _lookupProjectHeader(rawTok) {
    if (!this.filesMap || !rawTok) return null;
    const isQuoted = (rawTok.startsWith('"') && rawTok.endsWith('"')) || (rawTok.startsWith('<') && rawTok.endsWith('>'));
    if (!isQuoted) return null;
    const clean = rawTok.slice(1, -1).replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (!clean || !/\.(?:h|hpp|inl|c|cpp|ts|tsx|js|jsx|mjs)$/i.test(clean)) return null;

    let matched = this.filesMap.get(clean) || null;
    if (!matched && this.activeFilePath) {
      const dir = this.activeFilePath.includes('/') ? this.activeFilePath.slice(0, this.activeFilePath.lastIndexOf('/')) : '';
      if (dir) matched = this.filesMap.get(`${dir}/${clean}`) || null;
    }
    if (!matched) {
      const suffix = '/' + clean;
      for (const [p, entry] of this.filesMap.entries()) {
        if (p === clean || p.endsWith(suffix)) {
          matched = entry;
          break;
        }
      }
    }
    if (!matched) return null;

    const syms = matched.symbols || [];
    const previewNames = syms.slice(0, 5).map((s) => s.name).join(', ');
    const firstDoc = syms.find((s) => s.doc)?.doc || '';
    const summaryParts = [`프로젝트 헤더 파일 (심볼 ${syms.length}개)`];
    if (previewNames) summaryParts.push(`주요 심볼: ${previewNames}${syms.length > 5 ? ' …' : ''}`);
    if (firstDoc) summaryParts.push(firstDoc);

    return {
      name: matched.name,
      kind: 'Project Header',
      file: matched.path,
      targetFile: matched.path,
      line: 1,
      sig: `#include "${clean}"`,
      doc: summaryParts.join(' · '),
      clickable: true
    };
  }

  _lookupProjectSymbol(tok) {
    if (!tok) return null;
    const headerRec = this._lookupProjectHeader(tok);
    if (headerRec) return headerRec;
    if (!this.projectSymbolIndex) return null;
    return this.projectSymbolIndex.get(tok) || null;
  }

  _ensureEntry(filePath) {
    if (!this.filesMap.has(filePath)) {
      const idx = filePath.lastIndexOf('/');
      this.filesMap.set(filePath, {
        path: filePath,
        dir: idx >= 0 ? filePath.slice(0, idx) : '(root)',
        name: idx >= 0 ? filePath.slice(idx + 1) : filePath,
        imports: [],
        importedBy: [],
        symbols: []
      });
    }
    return this.filesMap.get(filePath);
  }

  refitGraph() {
    this._syncFolderBar();
    if (this.graphPanZoom) {
      setTimeout(() => {
        if (!this.graphPanZoom) return;
        this.graphPanZoom.resize();
        this.graphPanZoom.fit();
        this.graphPanZoom.center();
      }, 30);
    } else if (this.activeFilePath && this.filesMap.has(this.activeFilePath)) {
      this._renderGraph(this.filesMap.get(this.activeFilePath));
    }
  }

  _matchFilePath(rawFile) {
    if (!rawFile || !this.filesMap.size) return null;
    const clean = this._normalizeFilePath(rawFile).replace(/^\.\//, '');
    if (!clean) return null;
    if (this.filesMap.has(clean)) return clean;

    const cleanLow = clean.toLowerCase();
    const suffix = '/' + cleanLow;
    let partialMatch = null;
    for (const p of this.filesMap.keys()) {
      const pLow = p.toLowerCase();
      if (pLow === cleanLow) return p;
      if (pLow.endsWith(suffix)) return p;
      if (!partialMatch && !cleanLow.includes('/') && pLow.endsWith('/' + cleanLow)) {
        partialMatch = p;
      }
    }
    return partialMatch;
  }

  resolveCodeTarget(tokenText) {
    if (!this.filesMap || !this.filesMap.size) return null;
    let raw = String(tokenText || '').trim();
    if (!raw) return null;

    raw = raw.replace(/^[`"'<]+|[`"'>]+$/g, '').trim();
    if (!raw) return null;

    let explicitLine = null;
    const lineMatch = raw.match(/^(.*?):(\d+)(?:-\d+)?$/);
    if (lineMatch) {
      raw = lineMatch[1].trim();
      explicitLine = parseInt(lineMatch[2], 10) || null;
    }

    const matchedFile = this._matchFilePath(raw);
    if (matchedFile) {
      return { file: matchedFile, line: explicitLine || 1 };
    }

    const noParens = raw.replace(/\([^)]*\)\s*$/, '').trim();
    const candidates = [];
    if (noParens) candidates.push(noParens);
    if (noParens.includes('::')) {
      const tail = noParens.split('::').pop().trim();
      if (tail && !candidates.includes(tail)) candidates.push(tail);
    }
    if (noParens.includes('.')) {
      const tail = noParens.split('.').pop().trim();
      if (tail && !candidates.includes(tail)) candidates.push(tail);
    }

    if (this.projectSymbolIndex && this.projectSymbolIndex.size) {
      for (const c of candidates) {
        const rec = this.projectSymbolIndex.get(c);
        if (rec && rec.targetFile) {
          return {
            file: rec.targetFile,
            line: explicitLine || rec.line || 1,
            symbol: rec.name
          };
        }
      }
    }

    if (this.symbolIndex && this.symbolIndex.size) {
      for (const c of candidates) {
        const recs = this.symbolIndex.get(c);
        if (recs && recs.length) {
          const hit = recs.find((r) => r.name === noParens) || recs[0];
          if (hit && hit.file) {
            return {
              file: hit.file,
              line: explicitLine || hit.line || 1,
              symbol: hit.name
            };
          }
        }
      }
    }

    return null;
  }

  /** Public read-only helpers (used by the tour player) */
  lookupSymbol(tok) {
    if (!tok) return null;
    return this._lookupProjectSymbol(tok);
  }

  getCodeContext(file, line, radius = 12) {
    const path = this._matchFilePath(file || '') || file;
    const entry = path ? this.filesMap.get(path) : null;
    if (!entry) return '';
    const fullText = window.__ARCH_SOURCE_FILES__?.get(entry.path) ?? entry.code ?? null;
    if (fullText) {
      const lines = fullText.split(/\r?\n/);
      const center = Math.max(1, Math.min(line || 1, lines.length));
      const from = Math.max(1, center - radius);
      const to = Math.min(lines.length, center + radius);
      const out = [];
      for (let i = from; i <= to; i += 1) out.push(`${i}: ${lines[i - 1]}`);
      return out.join('\n');
    }
    const sym = entry.symbols.find((s) => s.line === line) || entry.symbols[0];
    return sym?.sig ? `${sym.line || 1}: ${sym.sig}` : '';
  }

  /**
   * Source lines for a file (full text when available, else the best snippet / signature).
   * Returns { path, startLine, lines, isFull, symbols } or null.
   */
  getFileLines(file, line = null) {
    const path = this._matchFilePath(file || '') || null;
    const entry = path ? this.filesMap.get(path) : null;
    if (!entry) return null;
    const symbols = (entry.symbols || []).map((s) => ({ name: s.name, line: s.line || 1 }));
    const fullText = window.__ARCH_SOURCE_FILES__?.get(entry.path) ?? entry.code ?? null;
    if (fullText) {
      return { path: entry.path, startLine: 1, lines: fullText.split(/\r?\n/), isFull: true, symbols };
    }
    const symbolsDict = this.data?.symbols || {};
    const near = entry.symbols.find((s) => s.line === line) || entry.symbols[0];
    const full = near ? symbolsDict[near.symKey || near.name] : null;
    if (full?.snippet?.code) {
      return { path: entry.path, startLine: full.snippet.startLine || 1, lines: full.snippet.code.split(/\r?\n/), isFull: false, symbols };
    }
    if (near?.sig) {
      return { path: entry.path, startLine: near.line || 1, lines: [near.sig], isFull: false, symbols };
    }
    return null;
  }

  openLocation({ file = '', line = null, symbol = null, dirQuery = '' } = {}) {
    if (!this.filesMap.size) return false;

    const matchedFile = this._matchFilePath(file);
    if (matchedFile) {
      if (!this.paneVisibility.code) {
        this.paneVisibility.code = true;
        this._syncPaneVisibility();
      }
      this._selectFile(matchedFile, {
        pushHistory: true,
        highlightLine: line || null,
        focusSymbol: symbol || null
      });
      if (line) {
        setTimeout(() => this._scrollToCodeLine(line), 40);
      }
      return true;
    }

    const rawDir = String(dirQuery || file || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+|\/+$/g, '').trim();
    if (rawDir) {
      const lowDir = rawDir.toLowerCase();
      const allPaths = Array.from(this.filesMap.keys()).sort();
      const dirHit = allPaths.find((p) => p.toLowerCase().startsWith(lowDir + '/') || p.toLowerCase().includes('/' + lowDir + '/'))
        || allPaths.find((p) => p.toLowerCase().includes(lowDir));
      if (dirHit) {
        if (!this.paneVisibility.code) {
          this.paneVisibility.code = true;
          this._syncPaneVisibility();
        }
        this._selectFile(dirHit, { pushHistory: true, highlightLine: line || null, focusSymbol: symbol || null });
        if (line) setTimeout(() => this._scrollToCodeLine(line), 40);
        return true;
      }
    }

    return false;
  }

  _syncFolderBar() {
    if (!this.els.folderBar || !this.els.linkFolderBtn) return;
    const canLink = typeof window.__ARCH_LINK_FOLDER__ === 'function';
    if (!canLink) {
      this.els.folderBar.hidden = true;
      return;
    }
    this.els.folderBar.hidden = false;
    const linkedCount = window.__ARCH_SOURCE_FILES__?.size || 0;
    this.els.linkFolderBtn.textContent = linkedCount > 0
      ? `로컬 폴더 연결됨 (${linkedCount}개) · 변경`
      : '로컬 폴더 연결';
    this.els.linkFolderBtn.classList.toggle('linked', linkedCount > 0);
  }

  updateData(data, highlighter) {
    this.data = data;
    this.highlighter = highlighter;
    this.filesMap = new Map();
    this.historyStack = [];
    this.forwardStack = [];
    this.activeFilePath = null;
    this.activeLine = 1;
    this._closePeekPopover();
    this._syncNavButtons();
    this._syncFolderBar();

    const idxFiles = data?.codeIndex?.files || {};
    for (const [rawPath, info] of Object.entries(idxFiles)) {
      const p = this._normalizeFilePath(rawPath);
      if (!p) continue;
      const entry = this._ensureEntry(p);
      entry.imports = Array.isArray(info.imports) ? [...info.imports] : [];
      entry.importedBy = Array.isArray(info.importedBy) ? [...info.importedBy] : [];
      if (typeof info.code === 'string') entry.code = info.code;
      entry.symbols = Array.isArray(info.symbols) ? info.symbols.map((s) => ({ ...s })) : [];
    }

    const symToFile = new Map();
    const symbolsDict = data?.symbols || {};
    for (const [symKey, sym] of Object.entries(symbolsDict)) {
      const rawRef = sym?.snippet?.file || sym?.file;
      const p = this._normalizeFilePath(rawRef);
      if (!p) continue;
      symToFile.set(symKey, p);

      const entry = this._ensureEntry(p);
      const lineMatch = String(sym?.file || '').match(/:(\d+)/);
      const line = sym?.snippet?.highlightLine || (lineMatch ? parseInt(lineMatch[1], 10) : 1);
      const existing = entry.symbols.find((s) => s.name === symKey || s.name.endsWith('::' + symKey));
      const relCalls = (Array.isArray(sym.related) ? sym.related : [])
        .filter((r) => r !== symKey)
        .map((r) => ({ name: r, label: '' }));
      if (existing) {
        existing.desc = Array.isArray(sym.how) && sym.how.length ? sym.how[0] : existing.desc;
        existing.symKey = symKey;
        if (!existing.sig && sym.sig) existing.sig = sym.sig;
        const byName = new Map();
        for (const c of (existing.calls || [])) {
          const obj = typeof c === 'string' ? { name: c, label: '' } : { name: c.name, label: c.label || '' };
          if (obj.name && obj.name !== symKey) byName.set(obj.name, obj);
        }
        for (const rc of relCalls) {
          if (!byName.has(rc.name)) byName.set(rc.name, rc);
        }
        existing.calls = Array.from(byName.values());
      } else {
        entry.symbols.push({
          name: symKey,
          symKey,
          kind: sym.kind || 'Symbol',
          line,
          sig: sym.sig || '',
          desc: Array.isArray(sym.how) && sym.how.length ? sym.how[0] : '',
          calls: relCalls
        });
      }
    }

    for (const [symKey, sym] of Object.entries(symbolsDict)) {
      const fromFile = symToFile.get(symKey);
      if (!fromFile || !Array.isArray(sym.related)) continue;
      const fromEntry = this.filesMap.get(fromFile);
      for (const rk of sym.related) {
        const toFile = symToFile.get(rk);
        if (!toFile || toFile === fromFile) continue;
        if (!fromEntry.imports.includes(toFile)) fromEntry.imports.push(toFile);
        const toEntry = this.filesMap.get(toFile);
        if (toEntry && !toEntry.importedBy.includes(fromFile)) {
          toEntry.importedBy.push(fromFile);
        }
      }
    }

    for (const entry of this.filesMap.values()) {
      entry.symbols.sort((a, b) => (a.line || 0) - (b.line || 0));
    }

    this._rebuildCallIndex();
    this._rebuildProjectSymbolIndex();
    if (this.highlighter?.setProjectSymbolLookup) {
      this.highlighter.setProjectSymbolLookup((tok) => this._lookupProjectSymbol(tok));
    }

    this.expandedDirs = new Set();
    const firstPath = this._pickInitialFilePath();
    if (firstPath) {
      this._expandAncestors(firstPath);
      this._selectFile(firstPath, { pushHistory: false });
    } else {
      this._renderTree();
      this.els.activePath.textContent = '표시할 소스 파일 정보가 없습니다.';
      this.els.graphCanvas.innerHTML = '<div class="ce-empty">스캔된 코드 파일 또는 심볼 출처가 없습니다.</div>';
      this.els.midBody.innerHTML = '';
      this.els.codeBody.innerHTML = '';
    }
  }

  _dirSortPriority(name) {
    const low = String(name || '').toLowerCase();
    if (/^(?:source|src|app|apps|core)$/.test(low)) return 0;
    if (/^(?:public|include|api|services|packages|js)$/.test(low)) return 1;
    if (/^(?:private|internal|lib|shared|tools)$/.test(low)) return 2;
    if (/^(?:plugins|thirdparty|vendor|external)$/.test(low)) return 4;
    return 3;
  }

  _pickInitialFilePath() {
    const paths = Array.from(this.filesMap.keys());
    if (!paths.length) return null;
    paths.sort((a, b) => {
      const pa = this._dirSortPriority(a.split('/')[0]);
      const pb = this._dirSortPriority(b.split('/')[0]);
      if (pa !== pb) return pa - pb;
      return a.localeCompare(b);
    });
    return paths[0];
  }

  _loadPref(key, fallback) {
    try {
      const v = window.localStorage?.getItem(key);
      return v == null ? fallback : v;
    } catch {
      return fallback;
    }
  }

  _savePref(key, value) {
    try {
      window.localStorage?.setItem(key, String(value));
    } catch {
      // ignore storage errors
    }
  }

  _syncTreeModeUI() {
    if (this.els.treeModeBar) {
      this.els.treeModeBar.querySelectorAll('.ce-tree-mode-btn').forEach((btn) => {
        const active = btn.dataset.tmode === this.treeMode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
      });
    }
    if (this.els.mergePpBtn) {
      this.els.mergePpBtn.hidden = this.treeMode !== 'ide';
      this.els.mergePpBtn.classList.toggle('active', this.mergePublicPrivate);
      this.els.mergePpBtn.setAttribute('aria-pressed', String(this.mergePublicPrivate));
    }
  }

  _isSourceEntry(filePath) {
    const p = String(filePath || '');
    return /^(?:Source|src)\//i.test(p) || /^Plugins\/[^/]+\/Source\//i.test(p);
  }

  _getTreeDirSegments(filePath, { mergePublicPrivate = false } = {}) {
    const parts = String(filePath || '').split('/');
    const dirs = parts.slice(0, -1);
    if (!mergePublicPrivate) return dirs;
    const out = [];
    for (let i = 0; i < dirs.length; i++) {
      const seg = dirs[i];
      if (i >= 1 && /^(?:public|private)$/i.test(seg)) continue;
      out.push(seg);
    }
    return out;
  }

  _compareFilesIde(a, b) {
    const splitName = (n) => {
      const s = String(n || '');
      const dot = s.lastIndexOf('.');
      return {
        base: (dot >= 0 ? s.slice(0, dot) : s).toLowerCase(),
        ext: (dot >= 0 ? s.slice(dot) : '').toLowerCase()
      };
    };
    const extRank = (ext) => {
      if (/^\.(?:h|hpp|hh|hxx|inl)$/.test(ext)) return 0;
      if (/^\.(?:cpp|cc|cxx|c|mm)$/.test(ext)) return 1;
      return 2;
    };
    const fa = splitName(a.name);
    const fb = splitName(b.name);
    const baseCmp = fa.base.localeCompare(fb.base, undefined, { sensitivity: 'base' });
    if (baseCmp !== 0) return baseCmp;
    const ra = extRank(fa.ext);
    const rb = extRank(fb.ext);
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  }

  _expandAncestors(filePath) {
    const addChain = (segs) => {
      let acc = '';
      for (let i = 0; i < segs.length; i++) {
        acc = acc ? `${acc}/${segs[i]}` : segs[i];
        this.expandedDirs.add(acc);
      }
    };
    const rawDirs = this._getTreeDirSegments(filePath, { mergePublicPrivate: false });
    addChain(rawDirs);
    if (this.mergePublicPrivate) {
      const mergedDirs = this._getTreeDirSegments(filePath, { mergePublicPrivate: true });
      addChain(mergedDirs);
    }
  }

  _buildFolderTree(entries, { mergePublicPrivate = false } = {}) {
    const root = { name: '', fullPath: '', dirs: new Map(), files: [], totalFiles: 0 };
    for (const entry of entries) {
      const dirSegs = this._getTreeDirSegments(entry.path, { mergePublicPrivate });
      let cur = root;
      cur.totalFiles++;
      for (let i = 0; i < dirSegs.length; i++) {
        const seg = dirSegs[i];
        const nextPath = cur.fullPath ? `${cur.fullPath}/${seg}` : seg;
        if (!cur.dirs.has(seg)) {
          cur.dirs.set(seg, { name: seg, fullPath: nextPath, dirs: new Map(), files: [], totalFiles: 0 });
        }
        cur = cur.dirs.get(seg);
        cur.totalFiles++;
      }
      cur.files.push(entry);
    }
    return root;
  }

  _getFileExtBadgeClass(filename) {
    const low = String(filename || '').toLowerCase();
    if (low.endsWith('.h') || low.endsWith('.hpp')) return 'ext-h';
    if (low.endsWith('.cpp') || low.endsWith('.cc') || low.endsWith('.c')) return 'ext-cpp';
    if (low.endsWith('.cs')) return 'ext-cs';
    if (low.endsWith('.ts') || low.endsWith('.tsx')) return 'ext-ts';
    if (low.endsWith('.js') || low.endsWith('.jsx') || low.endsWith('.mjs')) return 'ext-js';
    if (low.endsWith('.py')) return 'ext-py';
    return 'ext-other';
  }

  _computeFileImportance(entry) {
    if (!entry) return { isKey: false, reason: '' };
    const reasons = [];
    if ((entry.importedBy?.length || 0) >= 3) {
      reasons.push(`허브 파일 (피참조 ${entry.importedBy.length}곳)`);
    }
    const hasArchSym = (entry.symbols || []).some((s) => !!(s.symKey || this.data?.symbols?.[s.name]));
    if (hasArchSym) {
      reasons.push('아키텍처 핵심 심볼 포함');
    }
    if (/(?:^|\/)(?:main|index|app|server|GameMode|GameState|PlayerController|PlayerState|Character|Pawn|AbilitySystem|Subsystem|Manager|Controller)\b/i.test(entry.path)) {
      reasons.push('진입점 / 코어 모듈');
    }
    return { isKey: reasons.length > 0, reason: reasons.join(' · ') };
  }

  _renderTree() {
    const allEntries = Array.from(this.filesMap.values()).sort((a, b) => a.path.localeCompare(b.path));
    const q = this.searchQuery;
    let filtered = !q
      ? allEntries
      : allEntries.filter((e) => (
        e.path.toLowerCase().includes(q)
        || e.symbols.some((s) => s.name.toLowerCase().includes(q))
      ));

    if (this.onlyKeyFiles) {
      filtered = filtered.filter((e) => this._computeFileImportance(e).isKey);
    }

    this.els.fileCount.textContent = `${filtered.length}개`;
    this.els.treeList.innerHTML = '';
    this.allDirPaths = new Set();

    if (!filtered.length) {
      this.els.treeList.innerHTML = this.onlyKeyFiles
        ? '<div class="ce-empty">조건에 맞는 주요 파일이 없습니다. [★ 주요 파일만]을 해제해 보세요.</div>'
        : '<div class="ce-empty">일치하는 파일·심볼이 없습니다.</div>';
      return;
    }

    const activeEntry = this.activeFilePath ? this.filesMap.get(this.activeFilePath) : null;
    const activeImports = new Set(activeEntry?.imports || []);
    const activeImportedBy = new Set(activeEntry?.importedBy || []);
    const isIdeMode = this.treeMode === 'ide';
    const useMergePP = isIdeMode && this.mergePublicPrivate;

    const renderFileRow = (item) => {
      const imp = this._computeFileImportance(item);
      const isInLink = activeEntry && item.path !== activeEntry.path && activeImports.has(item.path);
      const isOutLink = activeEntry && item.path !== activeEntry.path && activeImportedBy.has(item.path);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ce-file-btn'
        + (item.path === this.activeFilePath ? ' active' : '')
        + (imp.isKey ? ' ce-file-key' : '');
      btn.title = imp.reason ? `${item.path}\n★ ${imp.reason}` : item.path;

      const left = document.createElement('span');
      left.className = 'ce-file-left';

      const dot = document.createElement('span');
      dot.className = `ce-file-dot ${this._getFileExtBadgeClass(item.name)}`;
      left.appendChild(dot);

      if (imp.isKey) {
        const star = document.createElement('span');
        star.className = 'ce-file-star';
        star.textContent = '•';
        star.title = imp.reason;
        left.appendChild(star);
      }

      const nameSpan = document.createElement('span');
      nameSpan.className = 'ce-file-name';
      nameSpan.textContent = item.name;
      left.appendChild(nameSpan);
      btn.appendChild(left);

      const right = document.createElement('span');
      right.className = 'ce-file-right';
      if (isInLink) {
        const inDot = document.createElement('span');
        inDot.className = 'ce-link-dot in';
        inDot.title = '현재 파일이 참조(입력)';
        right.appendChild(inDot);
      }
      if (isOutLink) {
        const outDot = document.createElement('span');
        outDot.className = 'ce-link-dot out';
        outDot.title = '현재 파일을 참조(출력)';
        right.appendChild(outDot);
      }
      if (item.symbols.length > 0) {
        const cntSpan = document.createElement('span');
        cntSpan.className = 'ce-file-sym-cnt';
        cntSpan.textContent = String(item.symbols.length);
        right.appendChild(cntSpan);
      }
      if (right.childNodes.length) btn.appendChild(right);

      btn.addEventListener('click', () => this._selectFile(item.path, { pushHistory: true }));
      return btn;
    };

    const sortDirs = (dirsMap, depth) => {
      const arr = Array.from(dirsMap.values());
      if (isIdeMode) {
        return arr.sort((a, b) => {
          if (depth === 0) {
            const pa = /^(?:source|src)$/i.test(a.name) ? 0 : (/^plugins$/i.test(a.name) ? 1 : 2);
            const pb = /^(?:source|src)$/i.test(b.name) ? 0 : (/^plugins$/i.test(b.name) ? 1 : 2);
            if (pa !== pb) return pa - pb;
          }
          return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        });
      }
      return arr.sort((a, b) => {
        const pa = this._dirSortPriority(a.name);
        const pb = this._dirSortPriority(b.name);
        if (pa !== pb) return pa - pb;
        return a.name.localeCompare(b.name);
      });
    };

    const sortFiles = (filesArr) => (
      isIdeMode
        ? [...filesArr].sort((a, b) => this._compareFilesIde(a, b))
        : [...filesArr].sort((a, b) => a.name.localeCompare(b.name))
    );

    const renderDirNode = (node, depth, { autoExpandRoot = false } = {}) => {
      // Compact intermediate single-child folder chains only in default mode (keep IDE mode 1-level-per-folder)
      let displayName = node.name;
      let cur = node;
      const compactedPaths = [cur.fullPath];
      while (!isIdeMode && depth >= 1 && cur.files.length === 0 && cur.dirs.size === 1) {
        const onlyChild = cur.dirs.values().next().value;
        displayName += '/' + onlyChild.name;
        cur = onlyChild;
        compactedPaths.push(cur.fullPath);
      }

      const dirKey = cur.fullPath;
      this.allDirPaths.add(dirKey);

      const group = document.createElement('details');
      group.className = `ce-dir-group ce-depth-${Math.min(depth, 5)}${depth === 0 ? ' ce-dir-root' : ''}`;
      const isExpanded = !!q
        || this.onlyKeyFiles
        || (autoExpandRoot && depth === 0)
        || compactedPaths.some((p) => this.expandedDirs.has(p));
      group.open = isExpanded;

      const sum = document.createElement('summary');
      sum.className = 'ce-dir-title';
      sum.title = cur.fullPath;

      const labelSpan = document.createElement('span');
      labelSpan.className = 'ce-dir-label';
      labelSpan.textContent = displayName;

      const cntSpan = document.createElement('span');
      cntSpan.className = 'ce-dir-count';
      cntSpan.textContent = String(cur.totalFiles);

      sum.appendChild(labelSpan);
      sum.appendChild(cntSpan);
      group.appendChild(sum);

      group.addEventListener('toggle', () => {
        if (q) return;
        if (group.open) {
          for (const p of compactedPaths) this.expandedDirs.add(p);
        } else {
          for (const p of compactedPaths) this.expandedDirs.delete(p);
        }
      });

      const childrenWrap = document.createElement('div');
      childrenWrap.className = 'ce-dir-children';

      const subDirs = sortDirs(cur.dirs, depth + 1);
      for (const sub of subDirs) {
        childrenWrap.appendChild(renderDirNode(sub, depth + 1));
      }

      const files = sortFiles(cur.files);
      for (const item of files) {
        childrenWrap.appendChild(renderFileRow(item));
      }

      group.appendChild(childrenWrap);
      return group;
    };

    const sourceEntries = isIdeMode ? filtered.filter((e) => this._isSourceEntry(e.path)) : [];
    const hasSourceFocus = isIdeMode && sourceEntries.length > 0;

    if (hasSourceFocus) {
      const otherEntries = filtered.filter((e) => !this._isSourceEntry(e.path));
      const srcRoot = this._buildFolderTree(sourceEntries, { mergePublicPrivate: useMergePP });

      const topSrcDirs = sortDirs(srcRoot.dirs, 0);
      for (const dirNode of topSrcDirs) {
        this.els.treeList.appendChild(renderDirNode(dirNode, 0, { autoExpandRoot: true }));
      }

      if (otherEntries.length) {
        const otherRoot = this._buildFolderTree(otherEntries, { mergePublicPrivate: false });
        const otherKey = '__ce_other_group__';
        this.allDirPaths.add(otherKey);
        const activeInOther = !!(this.activeFilePath && !this._isSourceEntry(this.activeFilePath));

        const otherGroup = document.createElement('details');
        otherGroup.className = 'ce-dir-group ce-depth-0 ce-dir-root ce-dir-other';
        otherGroup.open = !!q || this.onlyKeyFiles || activeInOther || this.expandedDirs.has(otherKey);

        const sum = document.createElement('summary');
        sum.className = 'ce-dir-title';
        sum.title = 'Source/src 바깥의 기타 폴더 및 파일';

        const labelSpan = document.createElement('span');
        labelSpan.className = 'ce-dir-label';
        labelSpan.textContent = '기타';

        const cntSpan = document.createElement('span');
        cntSpan.className = 'ce-dir-count';
        cntSpan.textContent = String(otherEntries.length);

        sum.appendChild(labelSpan);
        sum.appendChild(cntSpan);
        otherGroup.appendChild(sum);

        otherGroup.addEventListener('toggle', () => {
          if (q) return;
          if (otherGroup.open) this.expandedDirs.add(otherKey);
          else this.expandedDirs.delete(otherKey);
        });

        const otherWrap = document.createElement('div');
        otherWrap.className = 'ce-dir-children';
        for (const dirNode of sortDirs(otherRoot.dirs, 1)) {
          otherWrap.appendChild(renderDirNode(dirNode, 1));
        }
        for (const item of sortFiles(otherRoot.files)) {
          otherWrap.appendChild(renderFileRow(item));
        }
        otherGroup.appendChild(otherWrap);
        this.els.treeList.appendChild(otherGroup);
      }
      return;
    }

    const root = this._buildFolderTree(filtered, { mergePublicPrivate: useMergePP });
    const topDirs = sortDirs(root.dirs, 0);
    for (const dirNode of topDirs) {
      this.els.treeList.appendChild(renderDirNode(dirNode, 0));
    }

    if (root.files.length) {
      const rootFiles = sortFiles(root.files);
      for (const item of rootFiles) {
        this.els.treeList.appendChild(renderFileRow(item));
      }
    }
  }

  _shortSymName(name) {
    const s = String(name || '');
    return s.includes('::') ? s.split('::').pop() : s;
  }

  _rebuildCallIndex() {
    this.symbolIndex = new Map();
    this.calledByMap = new Map();

    for (const entry of this.filesMap.values()) {
      for (const s of entry.symbols) {
        const shortName = this._shortSymName(s.name);
        const rec = {
          name: s.name,
          shortName,
          file: entry.path,
          line: s.line || 1,
          kind: s.kind || 'Symbol',
          calls: Array.isArray(s.calls) ? s.calls : []
        };
        if (!this.symbolIndex.has(shortName)) this.symbolIndex.set(shortName, []);
        this.symbolIndex.get(shortName).push(rec);
      }
    }

    for (const recs of this.symbolIndex.values()) {
      for (const caller of recs) {
        for (const rawCallee of caller.calls) {
          const calleeName = typeof rawCallee === 'string' ? rawCallee : rawCallee?.name;
          const callLabel = typeof rawCallee === 'string' ? '' : (rawCallee?.label || '');
          const calleeShort = this._shortSymName(calleeName);
          if (!calleeShort || calleeShort === caller.shortName) continue;
          if (!this.calledByMap.has(calleeShort)) this.calledByMap.set(calleeShort, []);
          const list = this.calledByMap.get(calleeShort);
          if (!list.some((x) => x.shortName === caller.shortName && x.file === caller.file)) {
            list.push({
              name: caller.name,
              shortName: caller.shortName,
              file: caller.file,
              line: caller.line,
              label: callLabel
            });
          }
        }
      }
    }
  }

  _selectFile(filePath, { pushHistory = true, highlightLine = null, focusSymbol = null } = {}) {
    if (!this.filesMap.has(filePath)) return;
    const targetLine = highlightLine || 1;
    if (pushHistory && this.activeFilePath && (this.activeFilePath !== filePath || targetLine !== this.activeLine)) {
      this.historyStack.push(this._getCurrentLocation());
      if (this.historyStack.length > 60) this.historyStack.shift();
      this.forwardStack = [];
    }
    this.activeFilePath = filePath;
    this.activeLine = targetLine;
    this._expandAncestors(filePath);
    this._syncNavButtons();
    this.els.activePath.replaceChildren(Object.assign(document.createElement('bdi'), { textContent: filePath }));
    this.els.activePath.title = filePath;
    this.els.copyPathBtn.hidden = false;

    const entry = this.filesMap.get(filePath);
    if (focusSymbol) {
      this.activeSymbolName = focusSymbol;
    } else {
      // Pick first symbol that has call edges (or first symbol in file)
      const withCalls = entry.symbols.find((s) => {
        const sn = this._shortSymName(s.name);
        return (s.calls && s.calls.length) || (this.calledByMap.get(sn)?.length);
      });
      this.activeSymbolName = withCalls ? withCalls.name : (entry.symbols[0]?.name || null);
    }

    this._renderTree();
    this._renderGraph(entry);
    this._renderOutline(entry);
    this._renderCodePane(entry, highlightLine);
  }

  _buildDepsMermaid(entry) {
    this.graphNodeActions = new Map();
    const lines = [
      'flowchart LR',
      '    classDef ce_cur fill:#0d2240,stroke:#0a84ff,stroke-width:2px,color:#e6f1ff',
      '    classDef ce_in fill:#0f2530,stroke:#64d2ff,stroke-width:1.5px,color:#e0f7ff',
      '    classDef ce_out fill:#2a2508,stroke:#ffd60a,stroke-width:1.5px,color:#fff6cc'
    ];

    const curDirShort = entry.dir === '(root)' ? 'root' : entry.dir.split('/').slice(-2).join('/');
    lines.push(`    CUR["${escMermaidLabel(entry.name)}<br/>${escMermaidLabel(curDirShort)}"]:::ce_cur`);

    const inList = entry.imports.slice(0, 8);
    if (inList.length) {
      lines.push('    subgraph SG_IN["참조하는 헤더 · 모듈"]');
      inList.forEach((p, i) => {
        const id = `IN_${i}`;
        const target = this.filesMap.get(p);
        const dirShort = target && target.dir !== '(root)' ? target.dir.split('/').slice(-1)[0] : 'root';
        lines.push(`        ${id}["${escMermaidLabel(p.split('/').pop())}<br/>${escMermaidLabel(dirShort)}"]:::ce_in`);
        this.graphNodeActions.set(id, () => this._selectFile(p, { pushHistory: true }));
      });
      lines.push('    end');
      inList.forEach((_, i) => lines.push(`    IN_${i} -->|"include/import"| CUR`));
    }

    const outList = entry.importedBy.slice(0, 8);
    if (outList.length) {
      lines.push('    subgraph SG_OUT["이 파일을 참조하는 파일"]');
      outList.forEach((p, i) => {
        const id = `OUT_${i}`;
        const target = this.filesMap.get(p);
        const dirShort = target && target.dir !== '(root)' ? target.dir.split('/').slice(-1)[0] : 'root';
        lines.push(`        ${id}["${escMermaidLabel(p.split('/').pop())}<br/>${escMermaidLabel(dirShort)}"]:::ce_out`);
        this.graphNodeActions.set(id, () => this._selectFile(p, { pushHistory: true }));
      });
      lines.push('    end');
      outList.forEach((_, i) => lines.push(`    CUR -->|"참조됨"| OUT_${i}`));
    }

    return lines.join('\n');
  }

  _buildSymbolsMermaid(entry) {
    this.graphNodeActions = new Map();
    const lines = [
      'flowchart LR',
      '    classDef ce_cur fill:#0d2240,stroke:#0a84ff,stroke-width:2px,color:#e6f1ff',
      '    classDef ce_cls fill:#142b25,stroke:#4ec9b0,stroke-width:1.5px,color:#d1fae5',
      '    classDef ce_fn fill:#1b263b,stroke:#60a5fa,stroke-width:1.5px,color:#dbeafe',
      '    classDef ce_prop fill:#251f33,stroke:#a855f7,stroke-width:1.5px,color:#ede9fe'
    ];

    const allSyms = entry.symbols || [];
    const syms = allSyms.slice(0, 60);
    const curDirShort = entry.dir === '(root)' ? 'root' : entry.dir.split('/').slice(-2).join('/');
    lines.push(`    CUR["${escMermaidLabel(entry.name)}<br/>${escMermaidLabel(curDirShort)}"]:::ce_cur`);

    if (syms.length) {
      lines.push('    subgraph SG_SYM["내부 클래스 · 함수 · 프로퍼티"]');
      syms.forEach((s, i) => {
        const id = `SYM_${i}`;
        const k = s.kind || 'Symbol';
        const clsName = /Class|Struct|Interface|Enum/i.test(k)
          ? 'ce_cls'
          : (/Property|Delegate|Field/i.test(k) ? 'ce_prop' : 'ce_fn');
        lines.push(`        ${id}["${escMermaidLabel(s.name)}<br/>${escMermaidLabel(k)} · L${s.line || 1}"]:::${clsName}`);
        this.graphNodeActions.set(id, () => this._scrollToCodeLine(s.line || 1));
      });
      lines.push('    end');
      syms.forEach((_, i) => lines.push(`    CUR --> SYM_${i}`));
    }
    return lines.join('\n');
  }

  _inferCallEdgeLabel(explicitLabel, targetSymName, fallbackKind = '') {
    if (explicitLabel) return escMermaidLabel(explicitLabel).replace(/\|/g, '/');
    const symInfo = this.data?.symbols?.[targetSymName] || this.data?.symbols?.[this._shortSymName(targetSymName)];
    if (symInfo?.sig) {
      const m = symInfo.sig.match(/\(([^)]{1,26})\)/);
      const ret = symInfo.sig.match(/\)\s*:\s*([A-Za-z0-9_<>]+)/);
      if (m && m[1].trim()) {
        const argNames = m[1]
          .split(',')
          .map((p) => p.trim().split(/[:=\s]+/).filter(Boolean).pop() || '')
          .filter(Boolean)
          .slice(0, 2)
          .join(', ');
        const retPart = ret ? ` → ${ret[1]}` : '';
        if (argNames) return escMermaidLabel(`(${argNames})${retPart}`).replace(/\|/g, '/').slice(0, 32);
      }
    }
    if (symInfo?.kind) return escMermaidLabel(`${symInfo.kind} 연동`).replace(/\|/g, '/');
    if (fallbackKind) return escMermaidLabel(fallbackKind).replace(/\|/g, '/');
    return '호출';
  }

  _buildCallFlowMermaid(entry) {
    this.graphNodeActions = new Map();
    const lines = [
      'flowchart LR',
      '    classDef ce_cur fill:#0d2240,stroke:#0a84ff,stroke-width:2px,color:#e6f1ff',
      '    classDef ce_in fill:#0f2530,stroke:#64d2ff,stroke-width:1.5px,color:#e0f7ff',
      '    classDef ce_out fill:#2a2508,stroke:#ffd60a,stroke-width:1.5px,color:#fff6cc'
    ];

    const targetSym = entry.symbols.find((s) => s.name === this.activeSymbolName) || entry.symbols[0];
    if (!targetSym) {
      lines.push(`    CUR["${escMermaidLabel(entry.name)}<br/>호출 분석할 함수 없음"]:::ce_cur`);
      return lines.join('\n');
    }

    const focusShort = this._shortSymName(targetSym.name);
    lines.push(`    CUR["${escMermaidLabel(targetSym.name)}<br/>${escMermaidLabel(entry.name)} · L${targetSym.line || 1}"]:::ce_cur`);
    this.graphNodeActions.set('CUR', () => this._scrollToCodeLine(targetSym.line || 1));

    const maxCallEdges = 24;
    const callers = (this.calledByMap.get(focusShort) || []).slice(0, maxCallEdges);
    if (callers.length) {
      lines.push('    subgraph SG_CALLERS["호출하는 함수 (Callers)"]');
      callers.forEach((c, i) => {
        const id = `CLR_${i}`;
        const fName = c.file.split('/').pop();
        lines.push(`        ${id}["${escMermaidLabel(c.name)}<br/>${escMermaidLabel(fName)} · L${c.line}"]:::ce_in`);
        this.graphNodeActions.set(id, () => {
          if (c.file === entry.path) {
            this.activeSymbolName = c.name;
            this._renderGraph(entry);
            this._renderOutline(entry);
            this._scrollToCodeLine(c.line);
          } else {
            this._selectFile(c.file, { pushHistory: true, highlightLine: c.line, focusSymbol: c.name });
          }
        });
      });
      lines.push('    end');
      callers.forEach((c, i) => {
        const edgeLabel = this._inferCallEdgeLabel(c.label, targetSym.name, '호출');
        lines.push(`    CLR_${i} -->|"${edgeLabel}"| CUR`);
      });
    }

    const rawCallees = Array.isArray(targetSym.calls) ? targetSym.calls : [];
    const seenCallee = new Set();
    const callees = [];
    for (const rawItem of rawCallees) {
      const rawName = typeof rawItem === 'string' ? rawItem : rawItem?.name;
      const callLabel = typeof rawItem === 'string' ? '' : (rawItem?.label || '');
      const sn = this._shortSymName(rawName);
      if (!sn || sn === focusShort || seenCallee.has(sn)) continue;
      seenCallee.add(sn);
      const candidates = this.symbolIndex.get(sn) || [];
      const best = candidates.find((c) => c.file === entry.path) || candidates[0] || {
        name: rawName,
        shortName: sn,
        file: '',
        line: 1
      };
      callees.push({ ...best, label: callLabel });
      if (callees.length >= maxCallEdges) break;
    }

    if (callees.length) {
      lines.push('    subgraph SG_CALLEES["호출되는 함수 · 연관 심볼 (Callees)"]');
      callees.forEach((c, i) => {
        const id = `CLE_${i}`;
        const sub = c.file ? `${escMermaidLabel(c.file.split('/').pop())} · L${c.line}` : '외부 심볼';
        lines.push(`        ${id}["${escMermaidLabel(c.name)}<br/>${sub}"]:::ce_out`);
        if (c.file) {
          this.graphNodeActions.set(id, () => {
            if (c.file === entry.path) {
              this.activeSymbolName = c.name;
              this._renderGraph(entry);
              this._renderOutline(entry);
              this._scrollToCodeLine(c.line);
            } else {
              this._selectFile(c.file, { pushHistory: true, highlightLine: c.line, focusSymbol: c.name });
            }
          });
        }
      });
      lines.push('    end');
      callees.forEach((c, i) => {
        const edgeLabel = this._inferCallEdgeLabel(c.label, c.name, '호출/연동');
        lines.push(`    CUR -->|"${edgeLabel}"| CLE_${i}`);
      });
    }

    return lines.join('\n');
  }

  _applyGraphFlowAnimation(svgEl, code) {
    if (!svgEl || (this.graphMode !== 'deps' && this.graphMode !== 'calls')) return;
    const edges = parseEdges(code);
    if (!edges.length) return;

    const edgePairs = matchEdgeElements(svgEl, edges);
    const edgePathsGroup = svgEl.querySelector('g.edgePaths');
    const hostGroup = edgePathsGroup?.parentElement || svgEl;
    const svgNS = 'http://www.w3.org/2000/svg';

    const oldLayer = svgEl.querySelector('#ceFlowLayer');
    if (oldLayer) oldLayer.remove();
    const flowLayer = document.createElementNS(svgNS, 'g');
    flowLayer.setAttribute('id', 'ceFlowLayer');
    flowLayer.setAttribute('class', 'bp-flow-layer');
    hostGroup.appendChild(flowLayer);

    let hasActiveFlow = false;
    edgePairs.forEach(({ edge, pathEl, labelEl }) => {
      const isIn = edge.to === 'CUR';
      const isOut = edge.from === 'CUR';
      if (!isIn && !isOut) return;
      hasActiveFlow = true;

      if (pathEl) {
        pathEl.classList.add('flow-edge-active');
        const wire = document.createElementNS(svgNS, 'path');
        const d = pathEl.getAttribute('d');
        if (d) wire.setAttribute('d', d);
        wire.setAttribute('class', `bp-flow-wire ${isIn ? 'in' : 'out'}`);
        flowLayer.appendChild(wire);
      }
      if (labelEl) {
        labelEl.classList.add('flow-label-active', isIn ? 'flow-label-in' : 'flow-label-out');
      }
    });

    if (hasActiveFlow) {
      svgEl.classList.add('ce-has-flow');
    }
  }

  async _renderGraph(entry) {
    if (this.graphPanZoom) {
      this.graphPanZoom.destroy();
      this.graphPanZoom = null;
    }

    let code;
    if (this.graphMode === 'symbols') {
      code = this._buildSymbolsMermaid(entry);
      this.els.graphHint.textContent = '박스 클릭: 해당 코드 줄로 이동';
    } else if (this.graphMode === 'calls') {
      code = this._buildCallFlowMermaid(entry);
      this.els.graphHint.textContent = '목록이나 호출 박스를 눌러 흐름 따라가기';
    } else {
      code = this._buildDepsMermaid(entry);
      this.els.graphHint.textContent = '박스 클릭: 연결 파일로 이동';
    }

    // Show the hint briefly, then fade it so it does not cover the graph.
    clearTimeout(this._hintTimer);
    this.els.graphHint.classList.remove('is-faded');
    this._hintTimer = setTimeout(() => this.els.graphHint.classList.add('is-faded'), 5000);

    // Defer rendering if workspace is currently hidden (display:none breaks getBBox)
    if (this.rootEl.hidden) return;

    const seq = ++this.graphRenderSeq;
    try {
      const svg = await renderRawMermaidSvg(`ce_graph_${seq}`, code);
      if (seq !== this.graphRenderSeq) return;
      this.els.graphCanvas.innerHTML = svg;

      const svgEl = this.els.graphCanvas.querySelector('svg');
      if (svgEl) {
        fitSimpleNodeBoxes(svgEl);
        this._applyGraphFlowAnimation(svgEl, code);
        svgEl.querySelectorAll('g.node, g[data-id]').forEach((g) => {
          const nid = this._resolveGraphNodeId(g);
          if (nid && this.graphNodeActions.has(nid)) {
            g.classList.add('clickable-node');
          }
        });

        if (typeof window.svgPanZoom === 'function') {
          svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
          svgEl.style.width = '100%';
          svgEl.style.height = '100%';
          svgEl.style.maxWidth = 'none';
          this.graphPanZoom = window.svgPanZoom(svgEl, {
            zoomEnabled: true,
            controlIconsEnabled: false,
            preventMouseEventsDefault: false,
            zoomScaleSensitivity: 0.25,
            fit: true,
            center: true,
            minZoom: 0.25,
            maxZoom: 8
          });
        }
      }
    } catch (err) {
      this.els.graphCanvas.innerHTML = `<div class="ce-empty">그래프 렌더 오류: ${err.message}</div>`;
    }
  }

  _computeSymbolImportanceScore(sym) {
    const shortName = this._shortSymName(sym.name);
    const callerCount = (this.calledByMap.get(shortName) || []).length;
    const callCount = Array.isArray(sym.calls) ? sym.calls.length : 0;
    const isArchSym = !!(sym.symKey || this.data?.symbols?.[sym.name] || this.data?.symbols?.[shortName]);
    const isRpcOrRep = /^(?:Server|Client|Multicast|OnRep)_/.test(shortName);
    const isContainer = /Class|Struct|Interface/i.test(sym.kind || '');
    const isLifecycle = /^(?:BeginPlay|EndPlay|Tick|SetupPlayerInputComponent|PossessedBy|GetLifetimeReplicatedProps|NativeConstruct|Initialize|Deinitialize|main|boot|handler)$/i.test(shortName);

    let score = 0;
    if (isArchSym) score += 100;
    if (isRpcOrRep) score += 60;
    score += callerCount * 18;
    score += Math.min(callCount, 10) * 6;
    if (isContainer) score += 35;
    if (isLifecycle) score += 25;
    if (sym.doc || sym.desc) score += 5;
    return score;
  }

  _renderOutline(entry) {
    const rawSyms = entry.symbols || [];
    const allSyms = this.outlineSortMode === 'importance'
      ? [...rawSyms].sort((a, b) => {
        const diff = this._computeSymbolImportanceScore(b) - this._computeSymbolImportanceScore(a);
        return diff !== 0 ? diff : ((a.line || 0) - (b.line || 0));
      })
      : rawSyms;
    this.els.outlineTitle.textContent = `파일 내부 구조 · 함수 목록 (${allSyms.length})`;
    this.els.linkStats.textContent = `참조 ${entry.imports.length} · 피참조 ${entry.importedBy.length}`;
    this.els.midBody.innerHTML = '';

    if (!allSyms.length) {
      const empty = document.createElement('div');
      empty.className = 'ce-muted';
      empty.textContent = '추출된 함수·클래스 선언이 없습니다.';
      this.els.midBody.appendChild(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'ce-outline-list';
    for (const sym of allSyms) {
      const shortName = this._shortSymName(sym.name);
      const callerCount = (this.calledByMap.get(shortName) || []).length;
      const isArchSym = !!(sym.symKey || this.data?.symbols?.[sym.name] || this.data?.symbols?.[shortName]);
      const isRpc = /^(?:Server|Client|Multicast)_/.test(shortName);
      const isOnRep = /^OnRep_/.test(shortName);
      const isHot = callerCount >= 2;
      const isKeySym = isArchSym || isRpc || isOnRep || isHot;

      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'ce-outline-row'
        + (sym.name === this.activeSymbolName ? ' active' : '')
        + (isKeySym ? ' ce-outline-key' : '');

      const top = document.createElement('div');
      top.className = 'ce-outline-top';

      const nameWrap = document.createElement('span');
      nameWrap.className = 'ce-outline-name-wrap';

      const nameEl = document.createElement('span');
      const cls = this.highlighter
        ? this.highlighter.classifyCodeToken(sym.name, sym.symKey || sym.name)
        : 'vs-func';
      nameEl.className = `ce-outline-name ${cls}`;
      nameEl.textContent = sym.name;
      nameWrap.appendChild(nameEl);

      if (isRpc) {
        const b = document.createElement('span');
        b.className = 'ce-sym-badge rpc';
        b.textContent = 'RPC';
        nameWrap.appendChild(b);
      } else if (isOnRep) {
        const b = document.createElement('span');
        b.className = 'ce-sym-badge onrep';
        b.textContent = 'OnRep';
        nameWrap.appendChild(b);
      }
      if (isArchSym) {
        const b = document.createElement('span');
        b.className = 'ce-sym-badge core';
        b.textContent = '핵심';
        nameWrap.appendChild(b);
      }
      if (isHot) {
        const b = document.createElement('span');
        b.className = 'ce-sym-badge hot';
        b.textContent = `피호출 ${callerCount}`;
        nameWrap.appendChild(b);
      }

      const metaEl = document.createElement('span');
      metaEl.className = 'ce-outline-meta';
      metaEl.textContent = `${sym.kind || 'Symbol'}${sym.line ? ` · L${sym.line}` : ''}`;

      top.appendChild(nameWrap);
      top.appendChild(metaEl);
      row.appendChild(top);

      if (sym.desc) {
        const descEl = document.createElement('div');
        descEl.className = 'ce-outline-desc';
        descEl.textContent = sym.desc;
        row.appendChild(descEl);
      }

      row.addEventListener('click', () => {
        list.querySelectorAll('.ce-outline-row.active').forEach((r) => r.classList.remove('active'));
        row.classList.add('active');
        this.activeSymbolName = sym.name;
        this._scrollToCodeLine(sym.line || 1);
        this._highlightCallLines(entry, sym);
        if (this.graphMode === 'calls') {
          this._renderGraph(entry);
        }
      });
      list.appendChild(row);
    }
    this.els.midBody.appendChild(list);
  }

  _renderCodePane(entry, highlightLine = null) {
    this.els.codeHeadTitle.textContent = entry.name;
    this.els.codeBody.innerHTML = '';

    const fullFiles = window.__ARCH_SOURCE_FILES__;
    const fullText = fullFiles?.get(entry.path) ?? entry.code ?? null;

    if (fullText) {
      this.els.codeModeBadge.textContent = '원본 전체 파일';
      const lines = fullText.split(/\r?\n/);
      this._appendHighlightedLines(this.els.codeBody, lines, 1, highlightLine);
      const activeSym = entry.symbols.find((s) => s.name === this.activeSymbolName) || entry.symbols[0];
      if (activeSym) this._highlightCallLines(entry, activeSym);
      if (highlightLine) this._scrollToCodeLine(highlightLine);
      return;
    }

    const symbolsDict = this.data?.symbols || {};
    const blocks = [];
    for (const s of entry.symbols) {
      const fullSym = symbolsDict[s.symKey || s.name];
      if (fullSym?.snippet?.code) {
        blocks.push({
          title: `${s.name} (L${fullSym.snippet.startLine}~L${fullSym.snippet.endLine})`,
          startLine: fullSym.snippet.startLine || 1,
          highlightLine: fullSym.snippet.highlightLine || s.line || null,
          lines: fullSym.snippet.code.split(/\r?\n/)
        });
      } else if (s.sig) {
        blocks.push({
          title: `${s.name}${s.line ? ` (L${s.line})` : ''}`,
          startLine: s.line || 1,
          highlightLine: s.line || null,
          lines: [s.sig]
        });
      }
    }

    if (!blocks.length) {
      this.els.codeModeBadge.textContent = '메타데이터';
      this.els.codeBody.innerHTML = '<div class="ce-empty">로컬 프로젝트 폴더를 스캔하면 이 파일의 원본 전체 코드가 표시됩니다.</div>';
      return;
    }

    this.els.codeModeBadge.textContent = '발췌 스니펫 · 시그니처';
    for (const b of blocks) {
      const header = document.createElement('div');
      header.className = 'ce-snippet-sep';
      header.textContent = b.title;
      this.els.codeBody.appendChild(header);
      this._appendHighlightedLines(this.els.codeBody, b.lines, b.startLine, b.highlightLine);
    }
  }

  _appendHighlightedLines(container, lines, startLine, highlightLine) {
    lines.forEach((line, idx) => {
      const lnNum = startLine + idx;
      const row = document.createElement('div');
      row.className = 'dp-code-line' + (highlightLine === lnNum ? ' highlight' : '');
      row.dataset.line = String(lnNum);

      const lnEl = document.createElement('span');
      lnEl.className = 'dp-code-ln';
      lnEl.textContent = String(lnNum);

      const txtEl = document.createElement('span');
      txtEl.className = 'dp-code-txt';
      txtEl.innerHTML = this.highlighter ? (this.highlighter.highlightSignature(line) || ' ') : (line || ' ');

      row.appendChild(lnEl);
      row.appendChild(txtEl);
      container.appendChild(row);
    });
  }

  _highlightCallLines(entry, sym) {
    this.els.codeBody.querySelectorAll('.dp-code-line.ce-call-line').forEach((r) => r.classList.remove('ce-call-line'));
    if (!entry || !sym) return;

    const syms = entry.symbols || [];
    const idx = syms.indexOf(sym);
    const startLine = sym.line || 1;
    const nextLine = (idx >= 0 && syms[idx + 1]?.line) ? syms[idx + 1].line - 1 : startLine + 90;
    const endLine = Math.max(startLine + 1, Math.min(nextLine, startLine + 100));

    const targetNames = new Set();
    for (const c of (sym.calls || [])) {
      const name = typeof c === 'string' ? c : c?.name;
      const sn = this._shortSymName(name);
      if (sn) targetNames.add(sn);
    }
    for (const k of Object.keys(this.data?.symbols || {})) {
      const sn = this._shortSymName(k);
      if (sn && sn !== this._shortSymName(sym.name)) targetNames.add(sn);
    }
    if (!targetNames.size) return;

    this.els.codeBody.querySelectorAll('.dp-code-line').forEach((row) => {
      const ln = parseInt(row.dataset.line || '0', 10);
      if (ln <= startLine || ln > endLine) return;
      const tokens = row.querySelectorAll('.dp-code-txt span[data-tok]');
      for (const sp of tokens) {
        const tok = sp.getAttribute('data-tok');
        if (tok && targetNames.has(tok)) {
          row.classList.add('ce-call-line');
          break;
        }
      }
    });
  }

  _scrollToCodeLine(lineNum) {
    if (lineNum) this.activeLine = lineNum;
    this.els.codeBody.querySelectorAll('.dp-code-line.highlight').forEach((r) => r.classList.remove('highlight'));
    const target = this.els.codeBody.querySelector(`.dp-code-line[data-line="${lineNum}"]`);
    if (target) {
      target.classList.add('highlight');
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
}
