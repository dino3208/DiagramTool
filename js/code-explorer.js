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
    this.historyStack = [];
    this.searchQuery = '';
    this.onlyKeyFiles = false;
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
        <span class="ce-layout-bar-label">레이아웃</span>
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
          <span class="ce-pane-title">솔루션 탐색기</span>
          <div class="ce-tree-head-right">
            <button type="button" class="ce-tree-tool-btn" data-ce="expandAll" title="모든 폴더 펼치기">펼치기</button>
            <button type="button" class="ce-tree-tool-btn" data-ce="collapseAll" title="모든 폴더 접기">접기</button>
            <span class="ce-pane-count" data-ce="fileCount">0개</span>
          </div>
        </div>
        <div class="ce-folder-bar" data-ce="folderBar" hidden>
          <button type="button" class="ce-folder-btn" data-ce="linkFolderBtn">로컬 폴더 연결</button>
        </div>
        <div class="ce-search-wrap">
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
            <button type="button" class="dp-back-btn" data-ce="backBtn" hidden>← 뒤로</button>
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
          <div class="ce-graph-hint" data-ce="graphHint">박스 클릭 시 연결 파일 이동 · 휠 확대/드래그</div>
          <div class="ce-graph-zoom">
            <button type="button" class="zoom-btn" data-ce="zoomIn">+</button>
            <button type="button" class="zoom-btn" data-ce="zoomOut">-</button>
            <button type="button" class="zoom-btn" data-ce="zoomReset">초기화</button>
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
      search: this.rootEl.querySelector('[data-ce="search"]'),
      keyFilterBtn: this.rootEl.querySelector('[data-ce="keyFilter"]'),
      treeList: this.rootEl.querySelector('[data-ce="treeList"]'),
      backBtn: this.rootEl.querySelector('[data-ce="backBtn"]'),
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

    this.els.backBtn.addEventListener('click', () => {
      if (!this.historyStack.length) return;
      const prev = this.historyStack.pop();
      this._selectFile(prev, { pushHistory: false });
    });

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

    // Go-to-definition click on project symbol tokens inside code preview
    this.els.codeBody.addEventListener('click', (e) => {
      const span = e.target?.closest?.('.dp-code-txt span[data-tok]');
      if (!span) return;
      const tok = span.getAttribute('data-tok');
      if (!tok || this.data?.symbols?.[tok]) return;
      const proj = this._lookupProjectSymbol(tok);
      if (proj && proj.targetFile && this.filesMap.has(proj.targetFile)) {
        if (proj.targetFile === this.activeFilePath) {
          this._scrollToCodeLine(proj.line || 1);
        } else {
          this._selectFile(proj.targetFile, { highlightLine: proj.line || 1 });
        }
      }
    });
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

    bindHorizontal(this.els.splitLeft, this.els.treePane, 'left', 150, 0.4, '240px');
    bindHorizontal(this.els.splitRight, this.els.codePane, 'right', 220, 0.65, '38%');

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
    this.activeFilePath = null;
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

  _expandAncestors(filePath) {
    const parts = String(filePath || '').split('/');
    let acc = '';
    for (let i = 0; i < parts.length - 1; i++) {
      acc = acc ? `${acc}/${parts[i]}` : parts[i];
      this.expandedDirs.add(acc);
    }
  }

  _buildFolderTree(entries) {
    const root = { name: '', fullPath: '', dirs: new Map(), files: [], totalFiles: 0 };
    for (const entry of entries) {
      const parts = entry.path.split('/');
      let cur = root;
      cur.totalFiles++;
      for (let i = 0; i < parts.length - 1; i++) {
        const seg = parts[i];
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

    const root = this._buildFolderTree(filtered);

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

    const renderDirNode = (node, depth) => {
      // Compact intermediate single-child folder chains at depth >= 1 (keep depth 0 like Source / Plugins distinct!)
      let displayName = node.name;
      let cur = node;
      const compactedPaths = [cur.fullPath];
      while (depth >= 1 && cur.files.length === 0 && cur.dirs.size === 1) {
        const onlyChild = cur.dirs.values().next().value;
        displayName += '/' + onlyChild.name;
        cur = onlyChild;
        compactedPaths.push(cur.fullPath);
      }

      const dirKey = cur.fullPath;
      this.allDirPaths.add(dirKey);

      const group = document.createElement('details');
      group.className = `ce-dir-group ce-depth-${Math.min(depth, 5)}${depth === 0 ? ' ce-dir-root' : ''}`;
      const isExpanded = !!q || this.onlyKeyFiles || compactedPaths.some((p) => this.expandedDirs.has(p));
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

      const subDirs = Array.from(cur.dirs.values()).sort((a, b) => {
        const pa = this._dirSortPriority(a.name);
        const pb = this._dirSortPriority(b.name);
        if (pa !== pb) return pa - pb;
        return a.name.localeCompare(b.name);
      });
      for (const sub of subDirs) {
        childrenWrap.appendChild(renderDirNode(sub, depth + 1));
      }

      const files = [...cur.files].sort((a, b) => a.name.localeCompare(b.name));
      for (const item of files) {
        childrenWrap.appendChild(renderFileRow(item));
      }

      group.appendChild(childrenWrap);
      return group;
    };

    const topDirs = Array.from(root.dirs.values()).sort((a, b) => {
      const pa = this._dirSortPriority(a.name);
      const pb = this._dirSortPriority(b.name);
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name);
    });
    for (const dirNode of topDirs) {
      this.els.treeList.appendChild(renderDirNode(dirNode, 0));
    }

    if (root.files.length) {
      const rootFiles = [...root.files].sort((a, b) => a.name.localeCompare(b.name));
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
    if (pushHistory && this.activeFilePath && this.activeFilePath !== filePath) {
      this.historyStack.push(this.activeFilePath);
    }
    this.activeFilePath = filePath;
    this._expandAncestors(filePath);
    this.els.backBtn.hidden = this.historyStack.length === 0;
    this.els.activePath.textContent = filePath;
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
      '    classDef ce_cur fill:#2d2612,stroke:#facc15,stroke-width:2px,color:#fef08a',
      '    classDef ce_in fill:#152538,stroke:#38bdf8,stroke-width:1.5px,color:#e0f2fe',
      '    classDef ce_out fill:#142b25,stroke:#10b981,stroke-width:1.5px,color:#d1fae5'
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
      '    classDef ce_cur fill:#2d2612,stroke:#facc15,stroke-width:2px,color:#fef08a',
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
      '    classDef ce_cur fill:#2d2612,stroke:#facc15,stroke-width:2px,color:#fef08a',
      '    classDef ce_in fill:#152538,stroke:#38bdf8,stroke-width:1.5px,color:#e0f2fe',
      '    classDef ce_out fill:#142b25,stroke:#10b981,stroke-width:1.5px,color:#d1fae5'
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
      this.els.graphHint.textContent = '함수·클래스 박스 클릭 시 우측 코드 해당 줄로 이동 · 휠 확대/드래그';
    } else if (this.graphMode === 'calls') {
      code = this._buildCallFlowMermaid(entry);
      this.els.graphHint.textContent = '하단 목록에서 함수를 고르거나 호출 박스를 클릭하면 호출 흐름을 따라 이동합니다';
    } else {
      code = this._buildDepsMermaid(entry);
      this.els.graphHint.textContent = '연결된 헤더/소스 박스 클릭 시 해당 파일로 이동 · 휠 확대/드래그';
    }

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
    this.els.codeBody.querySelectorAll('.dp-code-line.highlight').forEach((r) => r.classList.remove('highlight'));
    const target = this.els.codeBody.querySelector(`.dp-code-line[data-line="${lineNum}"]`);
    if (target) {
      target.classList.add('highlight');
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
}
