import { GenerateModalController, getSavedAiConfig } from './generate-modal.js';
import { PURE_VIEWER_MODULES, assembleStandaloneHtml } from './shared/html-bundler.js';
import {
  supportsDirectoryPicker,
  scanDirectoryHandle,
  scanFromDirectoryPicker,
  scanFromFileList,
  buildStaticArchitecture,
  attachCodeSnippets,
  attachCodeIndex,
  buildFileSnapshot,
  computeIncrementalDiff
} from './project-scanner.js';
import {
  getProjectKey,
  saveFolderHandle,
  loadFolderHandle,
  deleteFolderHandle
} from './folder-store.js';
import { normalizeArchitectureUrl } from './url-loader.js';
import { buildTourContext, parseToursResponse } from './tour-generator.js';
import { validateArchitecture } from './shared/validator.js';

/**
 * Studio bootstrapper (excluded when exporting standalone viewer HTML).
 */

const btnOpenGenerator = document.getElementById('btnOpenGenerator');
const btnOpenUrl = document.getElementById('btnOpenUrl');
const btnExportHtml = document.getElementById('btnExportHtml');
const sampleWelcomeBanner = document.getElementById('sampleWelcomeBanner');
const btnBannerStart = document.getElementById('btnBannerStart');
const btnBannerGithub = document.getElementById('btnBannerGithub');
const btnBannerDismiss = document.getElementById('btnBannerDismiss');

// Top fixed folder/update status chip & popover
const folderStatusWrap = document.getElementById('folderStatusWrap');
const btnFolderStatusChip = document.getElementById('btnFolderStatusChip');
const folderChipLabel = document.getElementById('folderChipLabel');
const folderStatusPopover = document.getElementById('folderStatusPopover');
const btnCloseFp = document.getElementById('btnCloseFp');
const fpTitle = document.getElementById('fpTitle');
const fpDesc = document.getElementById('fpDesc');
const fpDiffList = document.getElementById('fpDiffList');
const fpActions = document.getElementById('fpActions');

// Post-update summary & JSON save bar
const postUpdateBar = document.getElementById('postUpdateBar');
const postUpdateText = document.getElementById('postUpdateText');
const btnPostSaveJson = document.getElementById('btnPostSaveJson');
const btnPostExportHtml = document.getElementById('btnPostExportHtml');
const btnPostUpdateDismiss = document.getElementById('btnPostUpdateDismiss');

let sampleBannerDismissed = false;
function syncSampleBanner(data) {
  if (!sampleWelcomeBanner) return;
  const isSample = !!(data && (data.meta?.exportPrefix === 'sample-orderflow' || /OrderFlow/i.test(data.meta?.title || '')));
  sampleWelcomeBanner.hidden = !isSample || sampleBannerDismissed;
}

let isApplyingLinkedFolder = false;
let lastLinkedProjectKey = null;
let lastLinkedHandle = null;
let lastScanResult = null;
let lastScanDiff = null;
let lastSavedJsonHandle = null;
let folderChipState = { mode: 'unlinked' }; // 'unlinked' | 'reconnect' | 'warn' | 'synced' | 'updates'

function closeFolderPopover() {
  if (folderStatusPopover) folderStatusPopover.hidden = true;
}

function renderDiffFileListEl(container, diff) {
  if (!container) return;
  if (!diff) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }
  const items = [
    ...(diff.added || []).map((f) => ({ cls: 'add', prefix: '+', path: f.path })),
    ...(diff.modified || []).map((f) => ({ cls: 'mod', prefix: '~', path: f.path })),
    ...(diff.deleted || []).map((p) => ({ cls: 'del', prefix: '-', path: p }))
  ];
  if (!items.length) {
    container.hidden = true;
    container.innerHTML = '';
    return;
  }
  container.hidden = false;
  container.innerHTML = '';
  for (const item of items.slice(0, 10)) {
    const row = document.createElement('div');
    row.className = `studio-diff-item ${item.cls}`;
    row.title = item.path;
    row.textContent = `${item.prefix} ${item.path}`;
    container.appendChild(row);
  }
  if (items.length > 10) {
    const more = document.createElement('div');
    more.className = 'studio-diff-item more';
    more.textContent = `외 ${items.length - 10}개 파일 변경됨`;
    container.appendChild(more);
  }
}

function setFolderChipState(nextState) {
  folderChipState = nextState || { mode: 'unlinked' };
  if (!btnFolderStatusChip) return;

  btnFolderStatusChip.classList.remove('unlinked', 'reconnect', 'warn', 'synced', 'updates');
  btnFolderStatusChip.classList.add(folderChipState.mode || 'unlinked');

  const targetEl = folderChipLabel || btnFolderStatusChip;
  if (folderChipState.mode === 'unlinked') {
    targetEl.textContent = '폴더 미연결';
  } else if (folderChipState.mode === 'reconnect') {
    targetEl.textContent = `재연결 (${folderChipState.folderName || '로컬'})`;
  } else if (folderChipState.mode === 'warn') {
    targetEl.textContent = '폴더 재연결 필요';
  } else if (folderChipState.mode === 'updates') {
    const cnt = folderChipState.changeCount || 0;
    targetEl.textContent = `변경 ${cnt}건 · 갱신 가능`;
  } else {
    targetEl.textContent = '폴더 연결됨 (최신)';
  }

  renderFolderPopoverContent();
}

function renderFolderPopoverContent() {
  if (!fpTitle || !fpDesc || !fpActions) return;
  const st = folderChipState;
  fpActions.innerHTML = '';
  renderDiffFileListEl(fpDiffList, null);

  const addBtn = (label, cls, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `action-btn ${cls || ''}`.trim();
    b.textContent = label;
    b.addEventListener('click', () => {
      closeFolderPopover();
      onClick();
    });
    fpActions.appendChild(b);
  };

  if (st.mode === 'updates') {
    fpTitle.textContent = `구조 변경 ${st.changeCount || 0}건 감지`;
    fpDesc.textContent = '코드 탐색기는 로컬에서 최신화되었습니다. 사용 중인 방식으로 다이어그램을 1단계로 갱신하세요.';
    renderDiffFileListEl(fpDiffList, st.diff);

    const savedApi = modal.hasSavedApiKey();

    if (!savedApi.ok) {
      const quickCmd = document.createElement('div');
      quickCmd.className = 'studio-fp-quick-cmd';
      const cmdCode = document.createElement('code');
      cmdCode.textContent = 'DiagramTool로 아키텍처 JSON 갱신해줘';
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'action-btn primary';
      copyBtn.textContent = '문구 복사';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText('DiagramTool로 아키텍처 JSON 갱신해줘');
          window.__ARCH_VIEWER__?.showStatus?.('"DiagramTool로 아키텍처 JSON 갱신해줘" 복사됨 — 에이전트에 붙여넣으세요');
          closeFolderPopover();
        } catch {
          window.__ARCH_VIEWER__?.showStatus?.('클립보드 복사 실패', true);
        }
      });
      quickCmd.appendChild(cmdCode);
      quickCmd.appendChild(copyBtn);
      fpActions.appendChild(quickCmd);
    }

    if (savedApi.ok) {
      addBtn('변경분 바로 갱신', 'primary', () => {
        const cur = window.__ARCH_VIEWER__?.getCurrentData?.();
        modal.openForIncrementalUpdate({
          baseJson: cur,
          scanResult: lastScanResult,
          autoRunIfReady: true
        });
      });
    }

    addBtn('로컬 재스캔으로 최신화', '', () => {
      const api = window.__ARCH_VIEWER__;
      const cur = api?.getCurrentData?.();
      if (!lastScanResult) {
        rescanCurrentHandle();
        return;
      }
      const rebuilt = buildStaticArchitecture(lastScanResult, { title: cur?.meta?.title });
      attachCodeSnippets(rebuilt, lastScanResult);
      attachCodeIndex(rebuilt, lastScanResult);
      api.loadArchitectureData(rebuilt);
      setFolderChipState({
        mode: 'synced',
        folderName: st.folderName,
        indexedFiles: Object.keys(rebuilt.codeIndex?.files || {}).length
      });
      api.showStatus('로컬 재스캔으로 다이어그램과 코드 탐색기를 최신화했습니다');
    });

    addBtn(savedApi.ok ? '설정 변경' : '웹 채팅 · API 갱신', '', () => {
      const cur = window.__ARCH_VIEWER__?.getCurrentData?.();
      modal.openForIncrementalUpdate({ baseJson: cur, scanResult: lastScanResult, autoRunIfReady: false });
    });
    return;
  }

  if (st.mode === 'reconnect') {
    fpTitle.textContent = `이전 폴더 재연결 (${st.folderName || ''})`;
    fpDesc.textContent = '저장된 로컬 프로젝트 폴더와 재연결해 코드 탐색기를 최신화합니다.';
    addBtn('다른 폴더 선택', '', () => window.__ARCH_LINK_FOLDER__?.());
    addBtn('자동 재연결', 'primary', () => st.onReconnect?.());
    return;
  }

  if (st.mode === 'warn') {
    fpTitle.textContent = '새 로컬 폴더 연결 필요';
    fpDesc.textContent = st.message || '프로젝트가 변경되었거나 기존 폴더를 찾을 수 없습니다.';
    addBtn('새 로컬 폴더 연결', 'primary', () => window.__ARCH_LINK_FOLDER__?.());
    return;
  }

  if (st.mode === 'synced') {
    fpTitle.textContent = `연결됨 (${st.folderName || '로컬 폴더'})`;
    fpDesc.textContent = `코드 탐색기(${st.indexedFiles || 0}개 파일)가 최신 상태입니다.`;
    addBtn('다른 폴더 선택', '', () => window.__ARCH_LINK_FOLDER__?.());
    if (lastLinkedHandle) {
      addBtn('다시 스캔', 'primary', () => rescanCurrentHandle());
    }
    return;
  }

  fpTitle.textContent = '로컬 프로젝트 폴더 연결';
  fpDesc.textContent = '로컬 폴더를 연결하면 코드 탐색기에 전체 소스와 호출 흐름이 표시됩니다.';
  addBtn('로컬 폴더 연결', 'primary', () => window.__ARCH_LINK_FOLDER__?.());
}

async function rescanCurrentHandle() {
  if (!lastLinkedHandle) {
    window.__ARCH_LINK_FOLDER__?.();
    return;
  }
  const api = window.__ARCH_VIEWER__;
  const currentData = api?.getCurrentData?.();
  if (!currentData) return;
  try {
    api.showStatus('로컬 폴더 다시 스캔 중...');
    const saved = await loadFolderHandle(getProjectKey(currentData));
    const scanRes = await scanDirectoryHandle(lastLinkedHandle);
    await applyLinkedFolderScan(scanRes, {
      silentPrefix: `✓ 폴더(${lastLinkedHandle.name || '로컬'}) 재스캔 완료`,
      savedSnapshot: saved?.fileSnapshot || null
    });
  } catch (err) {
    setFolderChipState({
      mode: 'warn',
      message: `기존 폴더를 다시 읽지 못했습니다(${err.message}). 새 로컬 폴더를 연결해 주세요.`
    });
  }
}

async function saveCurrentArchitectureJsonFile(data) {
  const api = window.__ARCH_VIEWER__;
  const target = data || api?.getCurrentData?.();
  if (!target) {
    api?.showStatus?.('저장할 JSON 데이터가 없습니다', true);
    return;
  }
  const jsonText = JSON.stringify(target, null, 2) + '\n';
  const prefix = target.meta?.exportPrefix || 'architecture';
  const suggestedName = `${prefix}.architecture.json`;

  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = lastSavedJsonHandle || await window.showSaveFilePicker({
        suggestedName,
        types: [{ description: 'Architecture JSON', accept: { 'application/json': ['.json'] } }]
      });
      const writable = await handle.createWritable();
      await writable.write(jsonText);
      await writable.close();
      lastSavedJsonHandle = handle;
      api?.showStatus?.(`✓ JSON 저장 완료 (${handle.name || suggestedName})`);
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
      // fall through to blob download
    }
  }

  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  api?.showStatus?.(`✓ JSON 다운로드 완료 (${suggestedName})`);
}

function highlightUpdatedDiagramNodes(addedIds, updatedIds) {
  if (!addedIds.length && !updatedIds.length) return;
  const apply = () => {
    const viewer = document.getElementById('viewer');
    if (!viewer) return;
    const addedSet = new Set(addedIds);
    const updatedSet = new Set(updatedIds);
    const marked = [];
    viewer.querySelectorAll('g.node, g[data-id]').forEach((g) => {
      const dataId = g.getAttribute('data-id') || '';
      const gid = g.id || '';
      const m = gid.match(/^flowchart-(.+)-\d+$/);
      const nid = dataId || (m ? m[1] : '');
      if (!nid) return;
      if (addedSet.has(nid)) {
        g.classList.add('studio-node-new');
        marked.push(g);
      } else if (updatedSet.has(nid)) {
        g.classList.add('studio-node-updated');
        marked.push(g);
      }
    });
    if (marked.length) {
      setTimeout(() => {
        marked.forEach((g) => g.classList.remove('studio-node-new', 'studio-node-updated'));
      }, 9000);
    }
  };
  setTimeout(apply, 420);
}

async function applyLinkedFolderScan(scanResult, { silentPrefix = '✓ 코드 탐색기 최신화', savedSnapshot = null } = {}) {
  const api = window.__ARCH_VIEWER__;
  const currentData = api?.getCurrentData?.();
  if (!currentData) {
    api?.showStatus?.('먼저 다이어그램 JSON을 불러오세요', true);
    return;
  }
  const projectKey = getProjectKey(currentData);
  const diff = computeIncrementalDiff(currentData, scanResult, savedSnapshot);
  const totalChanges = diff.added.length + diff.modified.length + diff.deleted.length;

  window.__ARCH_SOURCE_FILES__ = scanResult.fileContents || null;
  lastLinkedProjectKey = projectKey;
  lastLinkedHandle = scanResult.rootHandle || lastLinkedHandle;
  lastScanResult = scanResult;
  lastScanDiff = diff;

  const newSnapshot = buildFileSnapshot(scanResult);
  if (scanResult.rootHandle) {
    await saveFolderHandle(projectKey, scanResult.rootHandle, newSnapshot);
  }

  const { attached } = attachCodeSnippets(currentData, scanResult);
  const { indexedFiles } = attachCodeIndex(currentData, scanResult);

  isApplyingLinkedFolder = true;
  try {
    api.loadArchitectureData(currentData);
  } finally {
    isApplyingLinkedFolder = false;
  }

  const folderName = scanResult.projectName || scanResult.rootHandle?.name || '로컬 폴더';

  // Free Code Explorer refresh is always quiet & immediate; AI diagram update is strictly opt-in via top status chip
  if (diff.hasBaseCodeIndex && diff.hasStructuralChanges && totalChanges > 0) {
    api.showStatus(`${silentPrefix} (${indexedFiles}개 파일 · 구조 변경 ${totalChanges}건 감지)`);
    setFolderChipState({
      mode: 'updates',
      folderName,
      indexedFiles,
      changeCount: totalChanges,
      diff
    });
  } else {
    api.showStatus(`${silentPrefix} (최신 · ${indexedFiles}개 파일${attached ? ` · 발췌 ${attached}개` : ''})`);
    setFolderChipState({
      mode: 'synced',
      folderName,
      indexedFiles
    });
  }
}

// Tour AI calls (detour explanations, tour generation) reuse the generator's saved BYOK model/key; never persisted server-side.
async function streamTourAi(mode, context, { signal, onChunk } = {}) {
  const cfg = getSavedAiConfig();
  if (!cfg) throw new Error('저장된 AI 키가 없습니다. 새 다이어그램 > API 키로 자동 생성에서 키를 먼저 등록하세요.');
  const response = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode,
      provider: cfg.provider,
      model: cfg.model,
      apiKey: cfg.apiKey,
      customEndpoint: cfg.customEndpoint,
      context
    }),
    signal
  });
  if (!response.ok) {
    let msg = `HTTP ${response.status}`;
    try {
      const j = await response.json();
      if (j.error) msg = j.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = 'message';
  let text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (line.startsWith('event:')) {
        event = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        const raw = line.slice(5).trim();
        if (!raw) continue;
        let data;
        try {
          data = JSON.parse(raw);
        } catch {
          continue;
        }
        if (event === 'chunk' && data.text) {
          text += data.text;
          onChunk?.(data.text);
        } else if (event === 'error') {
          throw new Error(data.message || 'AI 응답 중 오류가 발생했습니다.');
        }
      }
    }
  }
  return text;
}

window.__ARCH_TOUR_EXPLAIN_READY__ = () => !!getSavedAiConfig();
window.__ARCH_TOUR_EXPLAIN__ = (context, opts) => streamTourAi('explain', context, opts);
window.__ARCH_TOUR_GENERATE__ = (context, opts) => streamTourAi('tour', context, opts);

// ── AI 투어 만들기 ─────────────────────────────────────────────
const btnMakeTour = document.getElementById('btnMakeTour');
const btnMakeTourLabel = document.getElementById('btnMakeTourLabel');
const btnMakeTourMenu = document.getElementById('btnMakeTourMenu');
const btnTourLaunch = document.getElementById('btnTour');
const generateModalEl = document.getElementById('generateModal');
let tourGenAbort = null;

// Show "투어 만들기" exactly when the open JSON has no tours (the player hides #btnTour then).
function syncMakeTourButton() {
  if (!btnMakeTour || !btnTourLaunch) return;
  const hasData = !!window.__ARCH_VIEWER__?.getCurrentData?.();
  btnMakeTour.hidden = !hasData || (!btnTourLaunch.hidden && !tourGenAbort);
}
if (btnTourLaunch) {
  new MutationObserver(syncMakeTourButton).observe(btnTourLaunch, { attributes: true, attributeFilter: ['hidden'] });
}

function setMakeTourBusy(label) {
  if (!btnMakeTour) return;
  btnMakeTour.classList.toggle('busy', !!label);
  if (btnMakeTourLabel) btnMakeTourLabel.textContent = label || '투어 만들기';
  btnMakeTour.title = label ? '다시 누르면 생성을 취소합니다' : '열린 JSON의 다이어그램과 코드로 AI가 단계별 투어를 만듭니다 (저장된 API 키 사용)';
}

async function generateTours() {
  const api = window.__ARCH_VIEWER__;
  if (tourGenAbort) {
    tourGenAbort.abort();
    return;
  }
  const data = api?.getCurrentData?.();
  if (!data) {
    api?.showStatus('먼저 다이어그램 JSON을 불러오세요', true);
    return;
  }
  if (!getSavedAiConfig()) {
    api.showStatus('투어를 만들려면 API 키가 필요합니다. 새 다이어그램 > API 키로 자동 생성에서 키를 등록하세요.', true);
    modal.open();
    return;
  }

  tourGenAbort = new AbortController();
  btnMakeTour.hidden = false;
  setMakeTourBusy('생성 중');
  api.showStatus('AI가 투어를 만드는 중입니다...');
  let received = 0;
  try {
    const text = await window.__ARCH_TOUR_GENERATE__(buildTourContext(data), {
      signal: tourGenAbort.signal,
      onChunk: (chunk) => {
        received += chunk.length;
        setMakeTourBusy(`생성 중 ${(received / 1000).toFixed(1)}k`);
      }
    });
    const tours = parseToursResponse(text, data);
    const next = { ...data, tours: [...(Array.isArray(data.tours) ? data.tours : []), ...tours] };
    // Only errors introduced by the new tours count; the open JSON may already carry its own.
    const baseErrors = new Set(validateArchitecture(data).errors);
    const added = validateArchitecture(next).errors.filter((e) => !baseErrors.has(e));
    if (added.length) throw new Error(`생성된 투어가 검증을 통과하지 못했습니다: ${added[0]}`);
    api.loadArchitectureData(next, { persist: true });
    const steps = tours.reduce((n, t) => n + t.steps.length, 0);
    api.showStatus(`투어 ${tours.length}개 (${steps}단계)를 추가했습니다 · 보관하려면 파일 > JSON 저장`);
    api.startTour?.(tours[0].id);
  } catch (err) {
    if (err.name === 'AbortError') api.showStatus('투어 생성을 취소했습니다');
    else api.showStatus('투어 생성 실패: ' + err.message, true);
  } finally {
    tourGenAbort = null;
    setMakeTourBusy(null);
    syncMakeTourButton();
  }
}

btnMakeTour?.addEventListener('click', generateTours);
btnMakeTourMenu?.addEventListener('click', generateTours);
syncMakeTourButton();
setTimeout(syncMakeTourButton, 1500);

window.__ARCH_LINK_FOLDER__ = async () => {
  const api = window.__ARCH_VIEWER__;
  if (supportsDirectoryPicker()) {
    try {
      api?.showStatus?.('로컬 폴더 스캔 중...');
      const res = await scanFromDirectoryPicker();
      await applyLinkedFolderScan(res);
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  const fallbackInput = document.createElement('input');
  fallbackInput.type = 'file';
  fallbackInput.webkitdirectory = true;
  fallbackInput.multiple = true;
  fallbackInput.addEventListener('change', async (e) => {
    const fl = e.target.files;
    if (!fl || !fl.length) return;
    try {
      api?.showStatus?.('로컬 폴더 스캔 중...');
      const res = await scanFromFileList(fl);
      await applyLinkedFolderScan(res);
    } catch (err) {
      api?.showStatus?.('폴더 연결 실패: ' + err.message, true);
    }
  });
  fallbackInput.click();
};

window.__ARCH_ON_DATA_LOADED__ = async (data) => {
  syncSampleBanner(data);
  if (isApplyingLinkedFolder || !data) return;
  const projectKey = getProjectKey(data);

  const saved = await loadFolderHandle(projectKey);

  if (!saved || !saved.handle) {
    if (lastLinkedProjectKey && lastLinkedProjectKey !== projectKey) {
      window.__ARCH_SOURCE_FILES__ = null;
      lastLinkedProjectKey = null;
      lastLinkedHandle = null;
      lastScanResult = null;
      lastScanDiff = null;
      setFolderChipState({
        mode: 'warn',
        message: `다른 프로젝트(${data.meta?.title || projectKey})로 변경되었습니다. 해당 프로젝트의 새 로컬 폴더를 연결해 주세요.`
      });
    } else {
      setFolderChipState({ mode: 'unlinked' });
    }
    return;
  }

  if (lastLinkedProjectKey === projectKey && window.__ARCH_SOURCE_FILES__?.size) {
    return;
  }

  const handle = saved.handle;
  const folderName = saved.folderName || handle.name || projectKey;

  try {
    const perm = typeof handle.queryPermission === 'function'
      ? await handle.queryPermission({ mode: 'read' })
      : 'prompt';

    if (perm === 'granted') {
      const scanRes = await scanDirectoryHandle(handle);
      await applyLinkedFolderScan(scanRes, {
        silentPrefix: `✓ 기억된 폴더(${folderName}) 자동 연결`,
        savedSnapshot: saved.fileSnapshot || null
      });
      return;
    }

    setFolderChipState({
      mode: 'reconnect',
      folderName,
      onReconnect: async () => {
        try {
          const reqPerm = await handle.requestPermission({ mode: 'read' });
          if (reqPerm !== 'granted') return;
          const scanRes = await scanDirectoryHandle(handle);
          await applyLinkedFolderScan(scanRes, {
            silentPrefix: `✓ 폴더(${folderName}) 재연결 완료`,
            savedSnapshot: saved.fileSnapshot || null
          });
        } catch {
          await deleteFolderHandle(projectKey);
          window.__ARCH_SOURCE_FILES__ = null;
          lastLinkedHandle = null;
          setFolderChipState({
            mode: 'warn',
            message: `기존 프로젝트 폴더(${folderName})가 이동·변경되었거나 찾을 수 없습니다. 새 로컬 폴더를 연결해 주세요.`
          });
        }
      }
    });
  } catch {
    await deleteFolderHandle(projectKey);
    window.__ARCH_SOURCE_FILES__ = null;
    lastLinkedProjectKey = null;
    lastLinkedHandle = null;
    setFolderChipState({
      mode: 'warn',
      message: `기존 프로젝트 폴더(${folderName})가 이동·변경되었거나 찾을 수 없습니다. 새 로컬 폴더를 연결해 주세요.`
    });
  }
};

const modal = new GenerateModalController({
  onGenerated: (jsonData, meta = {}) => {
    const api = window.__ARCH_VIEWER__;
    if (!api) return;
    const prevData = meta.baseJson || api.getCurrentData?.() || null;

    api.loadArchitectureData(jsonData);

    // Compute post-update diff summary & highlight changed nodes
    let summaryMsg = '생성 완료 — JSON 또는 단일 HTML로 저장할 수 있습니다.';
    if (meta.isUpdate && prevData) {
      const prevNodes = prevData.nodes || {};
      const nextNodes = jsonData.nodes || {};
      const addedNodes = [];
      const updatedNodes = [];
      for (const [nid, val] of Object.entries(nextNodes)) {
        if (!prevNodes[nid]) addedNodes.push(nid);
        else if (JSON.stringify(prevNodes[nid]) !== JSON.stringify(val)) updatedNodes.push(nid);
      }
      const prevSyms = prevData.symbols || {};
      const nextSyms = jsonData.symbols || {};
      let symChanged = 0;
      for (const [sk, val] of Object.entries(nextSyms)) {
        if (!prevSyms[sk] || JSON.stringify(prevSyms[sk]) !== JSON.stringify(val)) symChanged++;
      }
      const nodeTotal = addedNodes.length + updatedNodes.length;
      summaryMsg = `부분 갱신 완료 — 노드 ${nodeTotal}개 반영 (신규 ${addedNodes.length} · 수정 ${updatedNodes.length}), 심볼 ${symChanged}개 갱신`;
      highlightUpdatedDiagramNodes(addedNodes, updatedNodes);
      if (folderChipState.mode === 'updates') {
        setFolderChipState({
          mode: 'synced',
          folderName: folderChipState.folderName,
          indexedFiles: folderChipState.indexedFiles
        });
      }
    }

    if (postUpdateBar && postUpdateText) {
      postUpdateText.textContent = summaryMsg;
      postUpdateBar.hidden = false;
    }
    api.showStatus(meta.isUpdate ? '부분 갱신 완료 · JSON 저장 권장' : '생성 완료 · JSON 또는 단일 HTML로 저장하세요');
    if (btnExportHtml) {
      btnExportHtml.classList.remove('pulse-hint');
      void btnExportHtml.offsetWidth;
      btnExportHtml.classList.add('pulse-hint');
    }
  }
});

if (btnFolderStatusChip) {
  btnFolderStatusChip.addEventListener('click', (e) => {
    e.stopPropagation();
    if (folderChipState.mode === 'unlinked') {
      window.__ARCH_LINK_FOLDER__?.();
      return;
    }
    if (folderStatusPopover) {
      renderFolderPopoverContent();
      folderStatusPopover.hidden = !folderStatusPopover.hidden;
    }
  });
}
if (btnCloseFp) btnCloseFp.addEventListener('click', closeFolderPopover);
document.addEventListener('click', (e) => {
  if (folderStatusPopover && !folderStatusPopover.hidden && !folderStatusWrap?.contains(e.target)) {
    closeFolderPopover();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeFolderPopover();
});

if (btnPostSaveJson) {
  btnPostSaveJson.addEventListener('click', () => saveCurrentArchitectureJsonFile());
}
if (btnPostExportHtml) {
  btnPostExportHtml.addEventListener('click', () => btnExportHtml?.click());
}
if (btnPostUpdateDismiss) {
  btnPostUpdateDismiss.addEventListener('click', () => {
    if (postUpdateBar) postUpdateBar.hidden = true;
  });
}

if (btnOpenGenerator) {
  btnOpenGenerator.addEventListener('click', () => modal.open());
}
if (btnBannerStart) {
  btnBannerStart.addEventListener('click', () => modal.open());
}
if (btnBannerGithub) {
  btnBannerGithub.addEventListener('click', () => openUrlModal());
}
if (btnBannerDismiss) {
  btnBannerDismiss.addEventListener('click', () => {
    sampleBannerDismissed = true;
    if (sampleWelcomeBanner) sampleWelcomeBanner.hidden = true;
  });
}

// Check initial data in case main.js booted before studio.js listeners attached
if (window.__ARCH_VIEWER__?.getCurrentData?.()) {
  syncSampleBanner(window.__ARCH_VIEWER__.getCurrentData());
}

if (btnExportHtml) {
  btnExportHtml.addEventListener('click', async () => {
    const api = window.__ARCH_VIEWER__;
    const currentData = api?.getCurrentData?.();
    if (!currentData) {
      api?.showStatus?.('먼저 다이어그램을 불러오세요', true);
      return;
    }

    try {
      api.showStatus('단일 HTML 생성 중...');
      const [htmlRes, cssRes, ...modResList] = await Promise.all([
        fetch('./index.html', { cache: 'no-store' }),
        fetch('./css/viewer.css', { cache: 'no-store' }),
        ...PURE_VIEWER_MODULES.map((m) => fetch(`./js/${m}`, { cache: 'no-store' }))
      ]);

      if (!htmlRes.ok || !cssRes.ok || modResList.some((r) => !r.ok)) {
        throw new Error('뷰어 원본 파일을 불러오지 못했습니다.');
      }

      const [htmlTemplate, cssContent, ...modTexts] = await Promise.all([
        htmlRes.text(),
        cssRes.text(),
        ...modResList.map((r) => r.text())
      ]);

      const modulesMap = {};
      PURE_VIEWER_MODULES.forEach((name, idx) => {
        modulesMap[name] = modTexts[idx];
      });

      const standaloneHtml = assembleStandaloneHtml({
        htmlTemplate,
        cssContent,
        modulesMap,
        data: currentData
      });

      const prefix = currentData.meta?.exportPrefix || 'architecture';
      const blob = new Blob([standaloneHtml], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${prefix}-viewer.html`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      api.showStatus('단일 HTML 저장 완료');
    } catch (err) {
      api?.showStatus?.('HTML 내보내기 실패: ' + err.message, true);
    }
  });
}

// GitHub / Raw JSON URL Loader
const RECENT_URLS_KEY = 'diagramtool.recentRemoteUrls';
const urlLoadModal = document.getElementById('urlLoadModal');
const remoteUrlInput = document.getElementById('remoteUrlInput');
const remoteUrlPreview = document.getElementById('remoteUrlPreview');
const remoteUrlRecents = document.getElementById('remoteUrlRecents');
const remoteUrlRecentsList = document.getElementById('remoteUrlRecentsList');
const remoteUrlError = document.getElementById('remoteUrlError');
const btnFetchRemoteUrl = document.getElementById('btnFetchRemoteUrl');
const btnCloseUrlModal = document.getElementById('btnCloseUrlModal');
const btnCancelUrlModal = document.getElementById('btnCancelUrlModal');

function loadRecentUrls() {
  try {
    const raw = localStorage.getItem(RECENT_URLS_KEY);
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list.slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveRecentUrl(entry) {
  try {
    const list = loadRecentUrls().filter((x) => x.url !== entry.url);
    list.unshift(entry);
    localStorage.setItem(RECENT_URLS_KEY, JSON.stringify(list.slice(0, 6)));
  } catch {
    // ignore storage quota errors
  }
}

function updateUrlPreview() {
  if (!remoteUrlPreview || !remoteUrlInput) return;
  const val = remoteUrlInput.value.trim();
  if (!val) {
    remoteUrlPreview.textContent = '';
    return;
  }
  const res = normalizeArchitectureUrl(val);
  remoteUrlPreview.textContent = res.url ? `→ ${res.url}` : '';
}

function renderRecentUrlChips() {
  if (!remoteUrlRecents || !remoteUrlRecentsList) return;
  const list = loadRecentUrls();
  remoteUrlRecentsList.innerHTML = '';
  if (!list.length) {
    remoteUrlRecents.hidden = true;
    return;
  }
  remoteUrlRecents.hidden = false;
  for (const item of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'studio-url-recent-chip';
    btn.textContent = item.label || item.input || item.url;
    btn.title = item.url;
    btn.addEventListener('click', () => {
      if (remoteUrlInput) {
        remoteUrlInput.value = item.input || item.url;
        updateUrlPreview();
        fetchAndLoadRemoteUrl();
      }
    });
    remoteUrlRecentsList.appendChild(btn);
  }
}

function openUrlModal() {
  if (!urlLoadModal) return;
  if (remoteUrlError) remoteUrlError.hidden = true;
  renderRecentUrlChips();
  updateUrlPreview();
  urlLoadModal.hidden = false;
  setTimeout(() => remoteUrlInput?.focus(), 30);
}

function closeUrlModal() {
  if (urlLoadModal) urlLoadModal.hidden = true;
}

async function fetchAndLoadRemoteUrl() {
  if (!remoteUrlInput || !btnFetchRemoteUrl) return;
  const rawVal = remoteUrlInput.value.trim();
  const normalized = normalizeArchitectureUrl(rawVal);

  if (normalized.error) {
    if (remoteUrlError) {
      remoteUrlError.textContent = normalized.error;
      remoteUrlError.hidden = false;
    }
    return;
  }

  if (remoteUrlError) remoteUrlError.hidden = true;
  btnFetchRemoteUrl.disabled = true;
  const prevText = btnFetchRemoteUrl.textContent;
  btnFetchRemoteUrl.textContent = '불러오는 중...';

  try {
    const res = await fetch(normalized.url, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} — 파일 경로·브랜치 또는 퍼블릭 레포지토리 여부를 확인하세요.`);
    }
    const json = await res.json();
    const api = window.__ARCH_VIEWER__;
    if (!api) throw new Error('뷰어가 아직 초기화되지 않았습니다.');

    api.loadArchitectureData(json);
    saveRecentUrl({ input: rawVal, url: normalized.url, label: normalized.label });

    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('data', normalized.url);
      window.history.replaceState(null, '', nextUrl.toString());
    } catch {
      // ignore history API errors in sandboxed/file origins
    }

    closeUrlModal();
    api.showStatus(`✓ 원격 아키텍처 로드 완료 (${normalized.label})`);
  } catch (err) {
    if (remoteUrlError) {
      remoteUrlError.textContent = `불러오기 실패: ${err.message}`;
      remoteUrlError.hidden = false;
    }
  } finally {
    btnFetchRemoteUrl.disabled = false;
    btnFetchRemoteUrl.textContent = prevText;
  }
}

if (btnOpenUrl) {
  btnOpenUrl.addEventListener('click', openUrlModal);
}
if (btnCloseUrlModal) btnCloseUrlModal.addEventListener('click', closeUrlModal);
if (btnCancelUrlModal) btnCancelUrlModal.addEventListener('click', closeUrlModal);
if (btnFetchRemoteUrl) btnFetchRemoteUrl.addEventListener('click', fetchAndLoadRemoteUrl);
if (remoteUrlInput) {
  remoteUrlInput.addEventListener('input', updateUrlPreview);
  remoteUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      fetchAndLoadRemoteUrl();
    } else if (e.key === 'Escape') {
      closeUrlModal();
    }
  });
}
// Esc closes whichever studio dialog is open (focus may be anywhere, not only in an input).
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (urlLoadModal && !urlLoadModal.hidden) closeUrlModal();
  else if (generateModalEl && !generateModalEl.hidden) modal.close();
});
if (urlLoadModal) {
  urlLoadModal.addEventListener('click', (e) => {
    if (e.target === urlLoadModal) closeUrlModal();
  });
}
