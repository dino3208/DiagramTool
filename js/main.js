import { ThemeRegistry } from './theme-registry.js';
import { SyntaxHighlighter } from './syntax-highlighter.js';
import { parseEdges, applyVisualFilters, highlightFlow, clearFlowHighlight, matchEdgeElements } from './flow-highlighter.js';
import { renderMermaidGraph, resolveNodeId } from './diagram-renderer.js';
import { DetailPanelController } from './detail-panel.js';
import { CodeExplorerController } from './code-explorer.js';
import { exportSvgFile, exportPngFile, copyMermaidCode } from './exporter.js';
import { TourPlayer } from './tour-player.js';

window.__ARCH_VIEWER_BOOTED__ = true;

const els = {
  appTitle: document.getElementById('appTitle'),
  appSubtitle: document.getElementById('appSubtitle'),
  legendBar: document.getElementById('legendBar'),
  workspaceModeSwitch: document.getElementById('workspaceModeSwitch'),
  diagramWorkspace: document.getElementById('diagramWorkspace'),
  codeExplorerWorkspace: document.getElementById('codeExplorerWorkspace'),
  tabBar: document.getElementById('tabBar'),
  btnHidePending: document.getElementById('btnHidePending'),
  btnFlowMode: document.getElementById('btnFlowMode'),
  exportMenuWrap: document.getElementById('exportMenuWrap'),
  btnExportMenu: document.getElementById('btnExportMenu'),
  exportMenu: document.getElementById('exportMenu'),
  btnPng: document.getElementById('btnPng'),
  btnSvg: document.getElementById('btnSvg'),
  btnCopy: document.getElementById('btnCopy'),
  btnSaveJson: document.getElementById('btnSaveJson'),
  btnLoadJson: document.getElementById('btnLoadJson'),
  btnResetSample: document.getElementById('btnResetSample'),
  jsonFileInput: document.getElementById('jsonFileInput'),
  btnOverlayPick: document.getElementById('btnOverlayPick'),
  loaderOverlay: document.getElementById('loaderOverlay'),
  viewerWrap: document.getElementById('viewerWrap'),
  viewer: document.getElementById('viewer'),
  status: document.getElementById('status'),
  btnZoomIn: document.getElementById('btnZoomIn'),
  btnZoomOut: document.getElementById('btnZoomOut'),
  btnZoomReset: document.getElementById('btnZoomReset'),
  detailPanel: document.getElementById('detailPanel'),
  detailSplitter: document.getElementById('detailSplitter'),
  dpOwner: document.getElementById('dpOwner'),
  dpCl: document.getElementById('dpCl'),
  dpTitle: document.getElementById('dpTitle'),
  dpPath: document.getElementById('dpPath'),
  dpVsLegend: document.getElementById('dpVsLegend'),
  dpBody: document.getElementById('dpBody'),
  btnCloseDetail: document.getElementById('btnCloseDetail'),
  btnTour: document.getElementById('btnTour'),
  dynamicOwnerStyles: document.getElementById('dynamicOwnerStyles')
};

const SESSION_DB_NAME = 'diagramtool_session_store';
const SESSION_STORE_NAME = 'sessions';
const SESSION_KEY = 'last_project';

function isDefaultSampleData(data) {
  return !!(data && data.meta?.exportPrefix === 'sample-orderflow');
}

function openSessionDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB 미지원'));
      return;
    }
    const req = indexedDB.open(SESSION_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SESSION_STORE_NAME)) {
        db.createObjectStore(SESSION_STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB 열기 실패'));
  });
}

async function saveLastSession({ data, workspaceMode, currentViewId }) {
  if (window.__ARCH_DATA__ || !data || isDefaultSampleData(data)) return;
  try {
    const db = await openSessionDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(SESSION_STORE_NAME, 'readwrite');
      tx.objectStore(SESSION_STORE_NAME).put({
        key: SESSION_KEY,
        data,
        workspaceMode: workspaceMode === 'code' ? 'code' : 'diagram',
        currentViewId: currentViewId || data.views?.[0]?.id || null,
        savedAt: Date.now()
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore quota / private-mode storage errors silently
  }
}

async function loadLastSession() {
  if (window.__ARCH_DATA__) return null;
  try {
    const db = await openSessionDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(SESSION_STORE_NAME, 'readonly');
      const req = tx.objectStore(SESSION_STORE_NAME).get(SESSION_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

async function clearLastSession() {
  if (window.__ARCH_DATA__) return;
  try {
    const db = await openSessionDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(SESSION_STORE_NAME, 'readwrite');
      tx.objectStore(SESSION_STORE_NAME).delete(SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

const state = {
  data: null,
  registry: null,
  highlighter: null,
  detailPanel: null,
  codeExplorer: null,
  tourPlayer: null,
  workspaceMode: 'diagram',
  diagramNeedsRender: false,
  sessionPersistable: false,
  sessionSaveTimer: null,
  viewsById: new Map(),
  currentViewId: null,
  currentMermaidCode: '',
  currentGraphEdges: [],
  currentNodeMap: new Map(),
  panZoom: null,
  renderSeq: 0,
  flowMode: 'chain',
  activeLegendFilter: null,
  hidePending: false
};

function showStatus(msg, isError = false) {
  els.status.style.color = isError ? '#f87171' : '#34d399';
  els.status.textContent = msg;
  setTimeout(() => {
    if (els.status.textContent === msg) els.status.textContent = '';
  }, 4000);
}

function refitPanZoom() {
  if (!state.panZoom || state.tourPlayer?.isActive()) return;
  setTimeout(() => {
    if (!state.panZoom) return;
    state.panZoom.resize();
    state.panZoom.fit();
    state.panZoom.center();
  }, 30);
}

function syncLegendChipsUI() {
  els.legendBar.querySelectorAll('.legend-chip').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.filter === state.activeLegendFilter);
  });
}

function syncPendingButtonUI() {
  const pt = state.data?.meta?.pendingToggle || {};
  const showText = pt.showText || '예정: 표시';
  const hideText = pt.hideText || '예정: 숨김';
  els.btnHidePending.textContent = state.hidePending ? hideText : showText;
  els.btnHidePending.classList.toggle('toggle-on', state.hidePending);
}

function syncFlowModeButtonUI() {
  els.btnFlowMode.textContent = state.flowMode === 'chain'
    ? '흐름: 이어지는 체인'
    : '흐름: 직접 연결만';
}

function renderLegendBar() {
  els.legendBar.innerHTML = '';

  state.registry.ownersList.forEach((owner) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'legend-chip';
    btn.dataset.filter = owner.id;
    btn.title = owner.description || `클릭하여 ${owner.label}만 보기`;

    const swatch = document.createElement('span');
    swatch.className = `swatch owner-${owner.id}`;
    btn.appendChild(swatch);
    btn.appendChild(document.createTextNode(owner.label));

    btn.addEventListener('click', () => {
      state.activeLegendFilter = (state.activeLegendFilter === owner.id) ? null : owner.id;
      if (owner.isPending && state.hidePending && state.activeLegendFilter === owner.id) {
        state.hidePending = false;
        syncPendingButtonUI();
      }
      syncLegendChipsUI();
      if (state.detailPanel.selectedIds.length) {
        state.detailPanel.close();
      } else {
        refreshVisuals();
      }
    });

    els.legendBar.appendChild(btn);
  });

  const sep = document.createElement('span');
  sep.className = 'legend-sep';
  els.legendBar.appendChild(sep);

  const inItem = document.createElement('div');
  inItem.className = 'legend-item';
  inItem.title = '선택한 박스로 들어오는 선행/입력 연결';
  inItem.innerHTML = '<span class="swatch-line in"></span>입력선 (들어오는 흐름)';
  els.legendBar.appendChild(inItem);

  const outItem = document.createElement('div');
  outItem.className = 'legend-item';
  outItem.title = '선택한 박스에서 나가는 후속/전달 연결';
  outItem.innerHTML = '<span class="swatch-line out"></span>출력선 (이어지는 흐름)';
  els.legendBar.appendChild(outItem);
}

function renderTabBar() {
  els.tabBar.innerHTML = '';
  (state.data.views || []).forEach((view) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tab-btn';
    btn.dataset.view = view.id;
    btn.textContent = view.tabLabel || view.id;
    btn.addEventListener('click', () => renderView(view.id));
    els.tabBar.appendChild(btn);
  });
}

function refreshVisuals(selectedIds = state.detailPanel?.selectedIds || []) {
  applyVisualFilters({
    viewerEl: els.viewer,
    currentNodeMap: state.currentNodeMap,
    currentGraphEdges: state.currentGraphEdges,
    registry: state.registry,
    hidePending: state.hidePending,
    activeLegendFilter: state.activeLegendFilter,
    selectedIds
  });

  if (selectedIds.length) {
    els.viewer.classList.remove('has-legend-focus');
    els.viewer.querySelectorAll('g.selected-node').forEach((n) => n.classList.remove('selected-node'));
    selectedIds.forEach((id) => {
      const g = state.currentNodeMap.get(id);
      if (g) g.classList.add('selected-node');
    });
    highlightFlow({
      viewerEl: els.viewer,
      ids: selectedIds,
      currentNodeMap: state.currentNodeMap,
      currentGraphEdges: state.currentGraphEdges,
      flowMode: state.flowMode,
      hidePending: state.hidePending,
      registry: state.registry
    });
  } else {
    els.viewer.querySelectorAll('g.selected-node').forEach((n) => n.classList.remove('selected-node'));
    clearFlowHighlight(els.viewer);
  }
}

function scheduleSessionStatePersist() {
  if (window.__ARCH_DATA__ || !state.sessionPersistable || !state.data || isDefaultSampleData(state.data)) return;
  clearTimeout(state.sessionSaveTimer);
  state.sessionSaveTimer = setTimeout(() => {
    saveLastSession({
      data: state.data,
      workspaceMode: state.workspaceMode,
      currentViewId: state.currentViewId
    });
  }, 250);
}

function syncResetSampleButton() {
  if (!els.btnResetSample) return;
  const show = !window.__ARCH_DATA__ && state.sessionPersistable && !!state.data && !isDefaultSampleData(state.data);
  els.btnResetSample.hidden = !show;
}

// Canvas hints show briefly, then fade so they never cover the diagram for long.
const HINT_VISIBLE_MS = 5000;
function flashHint(el) {
  if (!el) return;
  clearTimeout(el._fadeTimer);
  el.classList.remove('is-faded');
  el._fadeTimer = setTimeout(() => el.classList.add('is-faded'), HINT_VISIBLE_MS);
}

async function renderView(viewId) {
  flashHint(document.getElementById('hintPill'));
  const view = state.viewsById.get(viewId);
  if (!view) return;

  state.currentViewId = viewId;
  scheduleSessionStatePersist();
  state.detailPanel.setCurrentViewId(viewId);
  state.currentMermaidCode = state.registry.buildMermaidCode(view);
  state.currentGraphEdges = parseEdges(state.currentMermaidCode);

  els.tabBar.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewId);
  });

  state.detailPanel.close();

  if (state.panZoom) {
    state.panZoom.destroy();
    state.panZoom = null;
  }

  // Defer Mermaid + svgPanZoom rendering while diagram workspace is display:none (0x0 container breaks svgPanZoom matrix)
  if (state.workspaceMode === 'code' || els.diagramWorkspace?.hidden) {
    state.diagramNeedsRender = true;
    return;
  }
  state.diagramNeedsRender = false;

  try {
    const seq = ++state.renderSeq;
    const { nodeMap, panZoom } = await renderMermaidGraph({
      viewerEl: els.viewer,
      mermaidCode: state.currentMermaidCode,
      registry: state.registry,
      renderSeq: seq
    });
    if (seq !== state.renderSeq) {
      // A newer render started while this one was in flight: drop this pan-zoom instance.
      panZoom?.destroy?.();
      return;
    }
    state.currentNodeMap = nodeMap;
    state.panZoom = panZoom;
    refreshVisuals([]);
    guardCollapsedLabels(viewId, seq);
  } catch (err) {
    showStatus('렌더링 오류: ' + err.message, true);
  }
}

// Mermaid sizes boxes from measured label text. If the page was not laid out when it
// rendered (background tab, hidden window), every label measures ~0 and the boxes
// collapse. Detect that once and render again when the page is visible.
let collapsedRetryFor = null;
function guardCollapsedLabels(viewId, seq) {
  const widths = [...els.viewer.querySelectorAll('g.node')].map((g) => {
    try { return g.getBBox().width; } catch { return 0; }
  }).sort((x, y) => x - y);
  if (!widths.length) return;
  const median = widths[Math.floor(widths.length / 2)];
  if (median >= 48) { collapsedRetryFor = null; return; }
  const key = viewId + ':' + state.currentMermaidCode.length;
  if (collapsedRetryFor === key) return; // already retried this view once
  collapsedRetryFor = key;
  const retry = () => {
    if (seq !== state.renderSeq || state.currentViewId !== viewId) return;
    requestAnimationFrame(() => requestAnimationFrame(() => renderView(viewId)));
  };
  const ready = () => document.visibilityState === 'visible' && els.viewer.clientWidth > 0;
  if (ready()) { retry(); return; }
  const wait = () => {
    if (!ready()) return;
    document.removeEventListener('visibilitychange', wait);
    ro.disconnect();
    retry();
  };
  const ro = new ResizeObserver(wait);
  ro.observe(els.viewer);
  document.addEventListener('visibilitychange', wait);
}

function setWorkspaceMode(mode, { skipAutoRender = false } = {}) {
  state.workspaceMode = mode === 'code' ? 'code' : 'diagram';
  scheduleSessionStatePersist();
  const isCode = state.workspaceMode === 'code';

  if (els.workspaceModeSwitch) {
    els.workspaceModeSwitch.querySelectorAll('.mode-btn').forEach((btn) => {
      const active = btn.dataset.mode === state.workspaceMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
  }
  if (els.diagramWorkspace) els.diagramWorkspace.hidden = isCode;
  if (els.codeExplorerWorkspace) els.codeExplorerWorkspace.hidden = !isCode;

  const subbar = els.tabBar.closest('.subbar');
  if (subbar) subbar.hidden = isCode;
  els.btnFlowMode.style.display = isCode ? 'none' : '';
  if (els.exportMenuWrap) els.exportMenuWrap.style.display = isCode ? 'none' : '';
  if (els.exportMenu) els.exportMenu.hidden = true;

  if (isCode) {
    els.btnHidePending.style.display = 'none';
    state.codeExplorer?.refitGraph();
  } else {
    const meta = state.data?.meta || {};
    const pendingEnabled = meta.pendingToggle?.enabled !== false && state.registry?.hasAnyPending();
    els.btnHidePending.style.display = pendingEnabled ? '' : 'none';
    if (skipAutoRender) return;
    if ((state.diagramNeedsRender || !state.panZoom || !els.viewer.querySelector('svg')) && state.data?.views?.length) {
      const targetId = (state.currentViewId && state.viewsById.has(state.currentViewId))
        ? state.currentViewId
        : state.data.views[0].id;
      requestAnimationFrame(() => renderView(targetId));
    } else {
      refitPanZoom();
    }
  }
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

function splitFileLine(raw) {
  const m = String(raw || '').match(/^(.*?):(\d+)(?:-\d+)?$/);
  return m ? { file: m[1], line: parseInt(m[2], 10) || null } : { file: String(raw || ''), line: null };
}

/** Code scene for the tour stage: file lines + spotlight range + marks. */
function buildTourCodeScene({ file = '', line = null, symbol = null, lines = null, marks = null, detour = false }) {
  const ce = state.codeExplorer;
  if (!ce) return null;
  let target = splitFileLine(file);
  if (line) target.line = line;
  if (symbol && (!target.file || !target.line)) {
    const hit = ce.resolveCodeTarget(symbol);
    if (hit) {
      if (!target.file) target.file = hit.file;
      if (!target.line) target.line = hit.line || 1;
    } else if (!target.file) {
      return null;
    }
  }
  const src = ce.getFileLines(target.file, target.line);
  if (!src) return null;
  const lo = src.startLine;
  const hi = src.startLine + src.lines.length - 1;
  const at = Math.max(lo, Math.min(target.line || lo, hi));

  let range;
  if (Array.isArray(lines) && lines.length === 2) {
    range = [lines[0], lines[1]];
  } else {
    const nextSym = src.symbols.map((s) => s.line).filter((l) => l > at).sort((x, y) => x - y)[0];
    const end = Math.min(nextSym ? nextSym - 1 : hi, at + (detour ? 7 : 9));
    range = [at, Math.max(at, end)];
  }
  range = [Math.max(lo, Math.min(range[0], hi)), Math.max(lo, Math.min(range[1], hi))];
  while (range[1] > range[0] && !String(src.lines[range[1] - lo] || '').trim()) range[1] -= 1;

  return {
    kind: 'code',
    path: src.path,
    startLine: src.startLine,
    lines: src.lines,
    isFull: src.isFull,
    range,
    marks: Array.isArray(marks) ? marks : (detour && symbol ? [symbol] : [])
  };
}

/** Diagram scene: render the view if needed, then hand focus nodes + links to the stage. */
async function buildTourDiagramScene(viewId, nodeIds = []) {
  const targetView = (viewId && state.viewsById.has(viewId)) ? viewId : (state.currentViewId || state.data?.views?.[0]?.id);
  if (!targetView) return null;
  if (state.workspaceMode !== 'diagram') setWorkspaceMode('diagram', { skipAutoRender: true });
  const needRender = targetView !== state.currentViewId || state.diagramNeedsRender || !state.panZoom || !els.viewer.querySelector('svg');
  if (needRender) {
    await nextFrame();
    await renderView(targetView);
  }
  const svgEl = els.viewer.querySelector('svg');
  if (!svgEl) return null;
  const focus = new Set(nodeIds);
  const nodeEls = nodeIds.map((id) => state.currentNodeMap.get(id)).filter(Boolean);
  const edgePaths = matchEdgeElements(svgEl, state.currentGraphEdges)
    .filter(({ edge, pathEl }) => pathEl && focus.has(edge.from) && focus.has(edge.to))
    .map(({ pathEl }) => pathEl);
  return { kind: 'diagram', viewId: targetView, panZoom: state.panZoom, nodeEls, edgePaths };
}

function ensureTourPlayer() {
  if (state.tourPlayer) return;
  state.tourPlayer = new TourPlayer({
    launcherEl: els.btnTour,
    highlighter: state.highlighter,
    actions: {
      buildScene: async (t) => {
        if (t.file || t.symbol) return buildTourCodeScene(t);
        if (t.view || (Array.isArray(t.nodes) && t.nodes.length)) return buildTourDiagramScene(t.view, t.nodes || []);
        return null;
      },
      prepareStage: () => {
        if (state.workspaceMode !== 'diagram') setWorkspaceMode('diagram', { skipAutoRender: true });
        state.detailPanel?.close();
        return { viewerEl: els.viewer, panZoom: state.panZoom };
      },
      releaseStage: () => {
        refreshVisuals([]);
        if (state.diagramNeedsRender || !els.viewer.querySelector('svg')) {
          renderView(state.currentViewId || state.data?.views?.[0]?.id);
        } else {
          refitPanZoom();
        }
      },
      currentViewId: () => state.currentViewId,
      lookupSymbol: (tok) => state.codeExplorer?.lookupSymbol(tok) || null,
      getCodeContext: (file, line) => state.codeExplorer?.getCodeContext(file, line) || '',
      getNodeInfo: (id) => state.registry?.getNode(id) || null
    }
  });
}

function loadArchitectureData(data, { persist = true, workspaceMode = null, viewId = null } = {}) {
  if (!data || !Array.isArray(data.views) || !data.views.length) {
    throw new Error('유효한 views 배열이 없습니다.');
  }

  state.data = data;
  state.registry = new ThemeRegistry(data);
  state.highlighter = new SyntaxHighlighter(data.syntax || {}, data.symbols || {});
  state.viewsById = new Map(data.views.map((v) => [v.id, v]));
  state.flowMode = data.meta?.defaultFlowMode === 'direct' ? 'direct' : 'chain';
  state.activeLegendFilter = null;
  state.hidePending = false;
  if (workspaceMode === 'code' || workspaceMode === 'diagram') {
    state.workspaceMode = workspaceMode;
  }
  if (viewId && state.viewsById.has(viewId)) {
    state.currentViewId = viewId;
  }

  const isSample = isDefaultSampleData(data);
  if (!window.__ARCH_DATA__ && persist && !isSample) {
    state.sessionPersistable = true;
  } else if (isSample) {
    state.sessionPersistable = false;
  }
  syncResetSampleButton();

  state.registry.applyCssTheme(els.dynamicOwnerStyles);

  const meta = data.meta || {};
  const titleWithRev = meta.revision ? `${meta.title} (${meta.revision})` : (meta.title || 'Architecture Diagram');
  document.title = titleWithRev;
  els.appTitle.textContent = titleWithRev;
  els.appSubtitle.textContent = meta.subtitle || '상단 탭으로 흐름 전환 · 박스 클릭 시 상세/흐름 보기 · 휠 확대/드래그/더블클릭 초기화';
  els.appTitle.title = els.appTitle.textContent;
  els.appSubtitle.title = els.appSubtitle.textContent;

  const pendingEnabled = meta.pendingToggle?.enabled !== false && state.registry.hasAnyPending();
  els.btnHidePending.style.display = pendingEnabled ? '' : 'none';
  syncPendingButtonUI();
  syncFlowModeButtonUI();

  if (!state.detailPanel) {
    state.detailPanel = new DetailPanelController({
      panelEl: els.detailPanel,
      dpOwnerEl: els.dpOwner,
      dpClEl: els.dpCl,
      dpTitleEl: els.dpTitle,
      dpPathEl: els.dpPath,
      dpVsLegendEl: els.dpVsLegend,
      dpBodyEl: els.dpBody,
      registry: state.registry,
      highlighter: state.highlighter,
      symbols: data.symbols || {},
      onSelectionChange: (ids) => refreshVisuals(ids),
      onJumpView: (vid) => renderView(vid),
      onCloseRefit: () => refitPanZoom(),
      resolveExplorerTarget: (text) => state.codeExplorer?.resolveCodeTarget?.(text) || null,
      onOpenInExplorer: ({ file, line, symbol, dirQuery }) => {
        const ok = state.codeExplorer?.openLocation({ file, line, symbol, dirQuery });
        if (!ok) {
          showStatus('탐색기에 일치하는 파일이 없습니다. 로컬 폴더를 연결하면 전체 소스를 볼 수 있습니다.', true);
          return false;
        }
        setWorkspaceMode('code');
        if (line) {
          requestAnimationFrame(() => state.codeExplorer?._scrollToCodeLine?.(line));
        }
        return true;
      }
    });
  } else {
    state.detailPanel.updateContext({
      registry: state.registry,
      highlighter: state.highlighter,
      symbols: data.symbols || {}
    });
  }

  renderLegendBar();
  renderTabBar();

  if (!state.codeExplorer && els.codeExplorerWorkspace) {
    state.codeExplorer = new CodeExplorerController({
      rootEl: els.codeExplorerWorkspace,
      highlighter: state.highlighter,
      data
    });
  } else if (state.codeExplorer) {
    state.codeExplorer.updateData(data, state.highlighter);
  }
  ensureTourPlayer();
  state.tourPlayer?.setData(data, state.highlighter);

  els.loaderOverlay.hidden = true;
  const targetViewId = (state.currentViewId && state.viewsById.has(state.currentViewId))
    ? state.currentViewId
    : data.views[0].id;
  setWorkspaceMode(state.workspaceMode);
  renderView(targetViewId);
  if (!window.__ARCH_DATA__ && persist && !isDefaultSampleData(data)) {
    saveLastSession({
      data,
      workspaceMode: state.workspaceMode,
      currentViewId: targetViewId
    });
  }
  window.__ARCH_ON_DATA_LOADED__?.(data);
}

function readJsonFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ''));
      loadArchitectureData(parsed);
      showStatus(`${file.name} 로드 완료`);
    } catch (err) {
      showStatus('JSON 파싱 오류: ' + err.message, true);
    }
  };
  reader.readAsText(file, 'utf-8');
}

function bindEvents() {
  if (els.workspaceModeSwitch) {
    els.workspaceModeSwitch.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => setWorkspaceMode(btn.dataset.mode));
    });
  }

  let pointerDownState = null;

  els.viewer.addEventListener('pointerdown', (e) => {
    document.getElementById('hintPill')?.classList.add('is-faded');
    const targetEl = e.target && e.target.closest ? e.target : (e.target && e.target.parentElement);
    const nodeGroup = targetEl ? targetEl.closest('g.node, g[data-id]') : null;
    pointerDownState = nodeGroup ? { x: e.clientX, y: e.clientY, node: nodeGroup } : null;
  }, true);

  els.viewer.addEventListener('pointerup', (e) => {
    if (!pointerDownState || !pointerDownState.node) return;
    const { x, y, node } = pointerDownState;
    pointerDownState = null;
    const dx = e.clientX - x;
    const dy = e.clientY - y;
    if (dx * dx + dy * dy > 64) return;
    const nodeId = resolveNodeId(node, state.registry);
    if (nodeId && state.tourPlayer?.isActive()) {
      // During a tour, clicking a box opens a detour explanation on the stage
      state.tourPlayer.handleUserTarget({ kind: 'node', id: nodeId });
    } else if (nodeId) {
      state.detailPanel.toggleNode(nodeId);
    } else {
      showStatus('상세 미연결 노드: ' + (node.id || 'unknown'), true);
    }
  }, true);

  els.btnHidePending.addEventListener('click', () => {
    state.hidePending = !state.hidePending;
    syncPendingButtonUI();
    if (state.hidePending && state.activeLegendFilter && state.registry.getOwner(state.activeLegendFilter)?.isPending) {
      state.activeLegendFilter = null;
      syncLegendChipsUI();
    }
    if (state.hidePending) {
      state.detailPanel.pruneSelected((id) => !state.registry.isNodePending(id));
    }
    if (state.detailPanel.selectedIds.length) {
      refreshVisuals();
      state.detailPanel.refreshSelection();
    } else {
      state.detailPanel.close();
    }
  });

  els.btnFlowMode.addEventListener('click', () => {
    state.flowMode = state.flowMode === 'chain' ? 'direct' : 'chain';
    syncFlowModeButtonUI();
    if (state.detailPanel.selectedIds.length) {
      refreshVisuals();
    }
  });

  els.btnCloseDetail.addEventListener('click', () => state.detailPanel?.close());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && els.detailPanel.classList.contains('open')) {
      state.detailPanel?.close();
    }
  });

  els.btnZoomIn.addEventListener('click', () => state.panZoom && state.panZoom.zoomIn());
  els.btnZoomOut.addEventListener('click', () => state.panZoom && state.panZoom.zoomOut());
  els.btnZoomReset.addEventListener('click', () => {
    if (state.panZoom) {
      state.panZoom.resize();
      state.panZoom.fit();
      state.panZoom.center();
    }
  });

  // 브라우저 확대/축소 및 창 크기 변경 시 SVG 비율 자동 재맞춤
  let resizeTimer = null;
  const scheduleRefit = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.workspaceMode === 'code') {
        state.codeExplorer?.refitGraph();
      } else {
        refitPanZoom();
      }
    }, 80);
  };
  window.addEventListener('resize', scheduleRefit);
  if (typeof ResizeObserver === 'function' && els.viewerWrap) {
    new ResizeObserver(scheduleRefit).observe(els.viewerWrap);
  }

  // 다이어그램 상세 패널 좌우 드래그 리사이즈
  if (els.detailSplitter && els.detailPanel) {
    let dragging = false;
    let startX = 0;
    let startW = 400;

    els.detailSplitter.addEventListener('pointerdown', (e) => {
      dragging = true;
      startX = e.clientX;
      startW = els.detailPanel.getBoundingClientRect().width;
      els.detailSplitter.classList.add('dragging');
      els.detailSplitter.setPointerCapture(e.pointerId);
    });
    els.detailSplitter.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = startX - e.clientX;
      const maxW = Math.max(360, window.innerWidth * 0.62);
      const nextW = Math.min(maxW, Math.max(260, startW + dx));
      els.detailPanel.style.width = `${Math.round(nextW)}px`;
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      els.detailSplitter.classList.remove('dragging');
      refitPanZoom();
    };
    els.detailSplitter.addEventListener('pointerup', endDrag);
    els.detailSplitter.addEventListener('pointercancel', endDrag);
    els.detailSplitter.addEventListener('dblclick', () => {
      els.detailPanel.style.width = '400px';
      refitPanZoom();
    });
  }

  const getExportFilename = () => {
    const view = state.viewsById.get(state.currentViewId);
    if (view?.filename) return view.filename;
    const prefix = state.data?.meta?.exportPrefix || 'architecture';
    return `${prefix}-${state.currentViewId || 'view'}`;
  };

  // Header dropdowns (image export, file menu): one open at a time, closed on outside click or Esc.
  const dropdowns = [
    ['exportMenuWrap', 'btnExportMenu', 'exportMenu'],
    ['fileMenuWrap', 'btnFileMenu', 'fileMenu'],
  ].map(([wrap, btn, menu]) => ({
    wrap: document.getElementById(wrap),
    btn: document.getElementById(btn),
    menu: document.getElementById(menu),
  })).filter((d) => d.btn && d.menu);
  const closeMenu = (d) => {
    d.menu.hidden = true;
    d.btn.setAttribute('aria-expanded', 'false');
  };
  const closeExportMenu = () => dropdowns.forEach(closeMenu);
  dropdowns.forEach((d) => {
    d.btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = d.menu.hidden;
      closeExportMenu();
      d.menu.hidden = !willOpen;
      d.btn.setAttribute('aria-expanded', String(willOpen));
    });
    // Picking any item closes the menu (the item's own handler still runs).
    d.menu.addEventListener('click', (e) => {
      if (e.target.closest('.export-menu-item')) closeMenu(d);
    });
  });
  document.addEventListener('click', (e) => {
    dropdowns.forEach((d) => {
      if (!d.menu.hidden && !d.wrap?.contains(e.target)) closeMenu(d);
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeExportMenu();
  });

  els.btnSvg.addEventListener('click', () => {
    closeExportMenu();
    exportSvgFile(els.viewer, state.registry?.theme, getExportFilename(), showStatus);
  });

  els.btnPng.addEventListener('click', () => {
    closeExportMenu();
    exportPngFile(els.viewer, state.registry?.theme, getExportFilename(), showStatus);
  });

  els.btnCopy.addEventListener('click', () => {
    closeExportMenu();
    copyMermaidCode(state.currentMermaidCode, showStatus);
  });

  if (els.btnSaveJson) {
    els.btnSaveJson.addEventListener('click', () => {
      if (!state.data) {
        showStatus('저장할 데이터가 없습니다', true);
        return;
      }
      const prefix = state.data.meta?.exportPrefix || 'architecture';
      const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${prefix}.architecture.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showStatus('JSON 저장 완료');
    });
  }

  const openPicker = () => els.jsonFileInput.click();
  els.btnLoadJson.addEventListener('click', openPicker);
  els.btnOverlayPick.addEventListener('click', openPicker);
  if (els.btnResetSample) {
    els.btnResetSample.addEventListener('click', () => resetToSample());
  }
  els.jsonFileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) readJsonFile(file);
    e.target.value = '';
  });

  els.viewerWrap.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.viewerWrap.classList.add('drag-over');
  });
  els.viewerWrap.addEventListener('dragleave', () => {
    els.viewerWrap.classList.remove('drag-over');
  });
  els.viewerWrap.addEventListener('drop', (e) => {
    e.preventDefault();
    els.viewerWrap.classList.remove('drag-over');
    const file = e.dataTransfer?.files?.[0];
    if (file) readJsonFile(file);
  });
}

function resolveBootDataUrl(params) {
  const rawGithub = (params.get('github') || params.get('repo') || '').trim();
  const rawData = (params.get('data') || '').trim();
  const raw = rawGithub || rawData;
  if (!raw) return './data/sample.architecture.json';

  if (/^https?:\/\/(?:www\.)?github\.com\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      const parts = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
      if (parts.length >= 2) {
        const owner = parts[0];
        const repo = parts[1].replace(/\.git$/i, '');
        if (parts[2] === 'blob' && parts.length >= 5) {
          return `https://raw.githubusercontent.com/${owner}/${repo}/${parts[3]}/${parts.slice(4).join('/')}`;
        }
        if (parts[2] === 'tree' && parts.length >= 4) {
          const sub = parts.slice(4).join('/');
          const fp = !sub ? 'docs/architecture.json' : (sub.endsWith('.json') ? sub : `${sub}/architecture.json`);
          return `https://raw.githubusercontent.com/${owner}/${repo}/${parts[3]}/${fp}`;
        }
        return `https://raw.githubusercontent.com/${owner}/${repo}/main/docs/architecture.json`;
      }
    } catch {
      return raw;
    }
  }

  // Shorthand owner/repo[@branch][/path.json] (via ?github= or non-relative ?data=)
  if (rawGithub || (!raw.startsWith('.') && !raw.startsWith('/') && !/^https?:\/\//i.test(raw) && !raw.endsWith('.json'))) {
    const clean = raw.replace(/^\/+|\/+$/g, '');
    const m = clean.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:@([A-Za-z0-9_./-]+?))?(?:\/(.+))?$/);
    if (m) {
      const owner = m[1];
      const repo = m[2].replace(/\.git$/i, '');
      const branch = m[3] || 'main';
      let fp = m[4] || 'docs/architecture.json';
      if (!fp.endsWith('.json')) fp = `${fp.replace(/\/+$/, '')}/architecture.json`;
      return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${fp}`;
    }
  }

  return raw;
}

async function resetToSample() {
  if (window.__ARCH_DATA__) return;
  await clearLastSession();
  state.sessionPersistable = false;
  state.currentViewId = null;
  state.workspaceMode = 'diagram';
  window.__ARCH_SOURCE_FILES__ = null;
  syncResetSampleButton();
  try {
    const res = await fetch('./data/sample.architecture.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    loadArchitectureData(json, { persist: false, workspaceMode: 'diagram' });
    showStatus('세션 초기화 완료 · 기본 샘플 로드됨');
  } catch (err) {
    showStatus('샘플 로드 실패: ' + err.message, true);
  }
}

async function boot() {
  bindEvents();

  if (window.__ARCH_DATA__) {
    try {
      els.btnLoadJson.style.display = 'none';
      if (els.btnSaveJson) els.btnSaveJson.style.display = 'none';
      if (els.btnResetSample) els.btnResetSample.hidden = true;
      // Embedded single-file viewer: every file action is unavailable, so drop the menu itself.
      const fileMenuWrap = document.getElementById('fileMenuWrap');
      if (fileMenuWrap) fileMenuWrap.hidden = true;
      loadArchitectureData(window.__ARCH_DATA__, { persist: false });
      return;
    } catch (err) {
      showStatus('내장 데이터 오류: ' + err.message, true);
    }
  }

  const params = new URLSearchParams(location.search);
  const hasExplicitUrlParam = !!(params.get('github') || params.get('repo') || params.get('data'));

  if (!hasExplicitUrlParam) {
    const saved = await loadLastSession();
    if (saved?.data && Array.isArray(saved.data.views) && saved.data.views.length) {
      try {
        state.sessionPersistable = true;
        loadArchitectureData(saved.data, {
          persist: false,
          workspaceMode: saved.workspaceMode || 'diagram',
          viewId: saved.currentViewId || null
        });
        syncResetSampleButton();
        const title = saved.data.meta?.title || '저장된 프로젝트';
        showStatus(`이전 프로젝트(${title}) 복원됨`);
        return;
      } catch {
        await clearLastSession();
        state.sessionPersistable = false;
      }
    }
  }

  const dataUrl = resolveBootDataUrl(params);
  const isLocalBridge = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(dataUrl);

  if (location.protocol !== 'file:') {
    try {
      const res = await fetch(dataUrl, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      loadArchitectureData(json, { persist: isLocalBridge });
      if (isLocalBridge) {
        try {
          window.history.replaceState(null, '', `${location.pathname}${location.hash || ''}`);
        } catch {
          // ignore history API errors
        }
        showStatus(`로컬 브리지에서 프로젝트 불러옴 · 자동 저장됨`);
      }
      return;
    } catch (err) {
      els.appSubtitle.textContent = `데이터(${dataUrl})를 자동 로드하지 못했습니다. JSON 파일을 직접 열어주세요.`;
      showStatus('자동 로드 실패', true);
    }
  } else {
    els.appSubtitle.textContent = '로컬 파일 모드입니다. JSON 파일을 드래그 앤 드롭하거나 열어주세요.';
  }

  els.loaderOverlay.hidden = false;
}

window.__ARCH_VIEWER__ = {
  loadArchitectureData,
  getCurrentData: () => state.data,
  startTour: (tourId) => state.tourPlayer?.start(tourId),
  resetToSample,
  showStatus
};

boot();
