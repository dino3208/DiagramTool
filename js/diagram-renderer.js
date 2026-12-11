/**
 * Renders Mermaid v11 flowcharts, decorates cluster/node border labels,
 * and initializes svg-pan-zoom interactions.
 */

const MERMAID_URL = window.__MERMAID_URL__ || 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';

let mermaidInstance = null;

async function getMermaid() {
  if (mermaidInstance) return mermaidInstance;
  const mod = await import(MERMAID_URL);
  mermaidInstance = mod.default;
  mermaidInstance.initialize({
    startOnLoad: false,
    theme: 'dark',
    htmlLabels: true,
    flowchart: {
      htmlLabels: true,
      useMaxWidth: false,
      curve: 'basis',
      nodeSpacing: 44,
      rankSpacing: 72,
      padding: 22
    }
  });
  return mermaidInstance;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function addBorderGradient(svgNS, defs, id, topColor, bottomColor) {
  const grad = document.createElementNS(svgNS, 'linearGradient');
  grad.setAttribute('id', id);
  grad.setAttribute('x1', '0');
  grad.setAttribute('y1', '0');
  grad.setAttribute('x2', '0');
  grad.setAttribute('y2', '1');
  [
    ['0%', topColor],
    ['49.9%', topColor],
    ['50.1%', bottomColor],
    ['100%', bottomColor]
  ].forEach(([offset, color]) => {
    const st = document.createElementNS(svgNS, 'stop');
    st.setAttribute('offset', offset);
    st.setAttribute('stop-color', color);
    grad.appendChild(st);
  });
  defs.appendChild(grad);
}

function measureTextWidth(el, fallbackLen) {
  try {
    const w = el.getComputedTextLength();
    if (w > 0) return w;
  } catch {
    // fallback below
  }
  return fallbackLen * 9;
}

function resetBorderTextStyles(el) {
  el.style.setProperty('stroke', 'none', 'important');
  el.style.setProperty('stroke-width', '0', 'important');
  el.style.setProperty('stroke-dasharray', 'none', 'important');
}

export function resolveNodeId(g, registry) {
  if (!g || !registry) return null;
  const dataId = g.getAttribute('data-id');
  if (dataId && registry.getNode(dataId)) return dataId;

  const gid = g.id || '';
  if (registry.getNode(gid)) return gid;

  const m = gid.match(/^flowchart-(.+)-\d+$/);
  if (m && registry.getNode(m[1])) return m[1];

  for (const k of registry.getAllNodeIdsSorted()) {
    if (new RegExp(`(?:^|[-_])${escapeRegExp(k)}(?:[-_]|$)`).test(gid)) return k;
  }
  return null;
}

function centerForeignObject(fo, newW, newH) {
  fo.setAttribute('width', String(newW));
  fo.setAttribute('height', String(newH));
  const labelG = fo.closest('g.label');
  if (labelG) {
    fo.setAttribute('x', '0');
    fo.setAttribute('y', '0');
    labelG.setAttribute('transform', `translate(${-newW / 2}, ${-newH / 2})`);
  }
}

export function fitSimpleNodeBoxes(svgEl) {
  if (!svgEl) return;
  svgEl.querySelectorAll('g.node').forEach((g) => {
    const rectEl = g.querySelector('rect.basic, rect.label-container, rect');
    const fo = g.querySelector('foreignObject');
    if (!rectEl || !fo) return;

    const labelEl = fo.querySelector('.nodeLabel') || fo;
    const rx = parseFloat(rectEl.getAttribute('x') || '0');
    const ry = parseFloat(rectEl.getAttribute('y') || '0');
    const rw = parseFloat(rectEl.getAttribute('width') || '160');
    const rh = parseFloat(rectEl.getAttribute('height') || '60');
    const cx = rx + rw / 2;
    const cy = ry + rh / 2;

    const curFoW = parseFloat(fo.getAttribute('width') || '0');
    const curFoH = parseFloat(fo.getAttribute('height') || '0');
    const contentW = Math.ceil(Math.max(curFoW, labelEl.scrollWidth || 0));
    const contentH = Math.ceil(Math.max(curFoH, labelEl.scrollHeight || 0));

    const finalW = Math.max(rw, contentW + 28);
    const finalH = Math.max(rh, contentH + 22);
    if (finalW > rw || finalH > rh) {
      rectEl.setAttribute('x', String(cx - finalW / 2));
      rectEl.setAttribute('y', String(cy - finalH / 2));
      rectEl.setAttribute('width', String(finalW));
      rectEl.setAttribute('height', String(finalH));
    }
    if (contentW > curFoW || contentH > curFoH) {
      centerForeignObject(fo, contentW, contentH);
    }
  });
}

export function decorateNodeCards(svgEl, registry, renderSeq) {
  const svgNS = 'http://www.w3.org/2000/svg';
  let defs = svgEl.querySelector('defs');
  if (!defs) {
    defs = document.createElementNS(svgNS, 'defs');
    svgEl.insertBefore(defs, svgEl.firstChild);
  }

  const canvasBg = registry.theme.canvasBg;
  const clusterBg = registry.theme.clusterBg;

  // 1) 큰 그룹 박스(.cluster) 상단 테두리 제목
  svgEl.querySelectorAll('g.cluster').forEach((cluster, cIdx) => {
    const cRect = cluster.querySelector(':scope > rect') || cluster.querySelector('rect');
    const cLabel = cluster.querySelector('g.cluster-label');
    if (!cRect || !cLabel) return;

    const cTitleText = (cLabel.textContent || '').replace(/\s+/g, ' ').trim();
    if (!cTitleText) return;

    cLabel.remove();

    const rx = parseFloat(cRect.getAttribute('x') || '0');
    const ry = parseFloat(cRect.getAttribute('y') || '0');
    const rw = parseFloat(cRect.getAttribute('width') || '200');
    const cx = rx + rw / 2;

    const titleGroup = document.createElementNS(svgNS, 'g');
    titleGroup.setAttribute('class', 'cluster-border-title');

    const titleEl = document.createElementNS(svgNS, 'text');
    titleEl.setAttribute('class', 'cluster-border-title-text');
    titleEl.setAttribute('x', String(cx));
    titleEl.setAttribute('y', String(ry));
    titleEl.setAttribute('text-anchor', 'middle');
    titleEl.setAttribute('dominant-baseline', 'central');
    titleEl.textContent = cTitleText;
    titleGroup.appendChild(titleEl);
    cluster.appendChild(titleGroup);

    const cw = measureTextWidth(titleEl, cTitleText.length);
    const maskW = cw + 20;
    const gradId = `bpClusterMask_${renderSeq}_${cIdx}`;
    addBorderGradient(svgNS, defs, gradId, canvasBg, clusterBg);

    const maskRect = document.createElementNS(svgNS, 'rect');
    maskRect.setAttribute('class', 'cluster-border-mask');
    maskRect.setAttribute('x', String(cx - maskW / 2));
    maskRect.setAttribute('y', String(ry - 12));
    maskRect.setAttribute('width', String(maskW));
    maskRect.setAttribute('height', '24');
    maskRect.setAttribute('rx', '4');
    maskRect.setAttribute('fill', `url(#${gradId})`);
    maskRect.style.setProperty('fill', `url(#${gradId})`, 'important');
    resetBorderTextStyles(maskRect);
    resetBorderTextStyles(titleGroup);
    resetBorderTextStyles(titleEl);
    titleGroup.insertBefore(maskRect, titleEl);
  });

  // 2) 개별 노드(.node) 상단 테두리 제목 + 하단 테두리 담당자 라벨
  svgEl.querySelectorAll('g.node').forEach((g, idx) => {
    const rectEl = g.querySelector('rect.basic, rect.label-container, rect');
    const fo = g.querySelector('foreignObject');
    if (!rectEl || !fo) return;

    const labelEl = fo.querySelector('.nodeLabel') || fo;
    const html = (labelEl.innerHTML || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p[^>]*>/gi, '\n');
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const lines = (tmp.textContent || '').replace(/\r/g, '').split('\n').map((s) => s.trim()).filter(Boolean);
    if (lines.length < 2) return;

    const titleText = lines[0];
    const bodyLines = lines.slice(1);
    const nid = resolveNodeId(g, registry);
    const ownerText = nid ? registry.getNodeBorderOwnerLabel(nid) : '';
    const ownerColor = nid ? registry.getNodeBorderOwnerColor(nid) : '#cbd5e1';

    const safeBodyHtml = bodyLines.map((ln) => {
      const d = document.createElement('div');
      d.textContent = ln;
      return d.innerHTML;
    }).join('<br/>');
    labelEl.innerHTML = `<p>${safeBodyHtml}</p>`;
    labelEl.classList.add('body-only');

    let rx = parseFloat(rectEl.getAttribute('x') || '0');
    let ry = parseFloat(rectEl.getAttribute('y') || '0');
    let rw = parseFloat(rectEl.getAttribute('width') || '160');
    let rh = parseFloat(rectEl.getAttribute('height') || '60');
    const cx = rx + rw / 2;
    const cy = ry + rh / 2;

    // 본문 텍스트가 박스 밖으로 삐져나가지 않도록 폭·높이 측정 (g.label 중앙 정렬 유지)
    const curFoW = parseFloat(fo.getAttribute('width') || '0');
    const curFoH = parseFloat(fo.getAttribute('height') || '0');
    const bodyW = Math.ceil(Math.max(curFoW, labelEl.scrollWidth || 0));
    const bodyH = Math.ceil(Math.max(curFoH, labelEl.scrollHeight || 0));
    const neededBodyH = bodyH + 28;
    if (rh < neededBodyH) {
      rh = neededBodyH;
      ry = cy - rh / 2;
      rectEl.setAttribute('y', String(ry));
      rectEl.setAttribute('height', String(rh));
    }
    const bottomY = ry + rh;

    const cs = getComputedStyle(rectEl);
    const nodeFill = (cs.fill && cs.fill !== 'none') ? cs.fill : '#181a20';
    const outerBg = g.closest('.cluster') ? clusterBg : canvasBg;

    const titleGroup = document.createElementNS(svgNS, 'g');
    titleGroup.setAttribute('class', 'node-border-title');
    titleGroup.style.setProperty('fill', 'none', 'important');
    resetBorderTextStyles(titleGroup);

    const titleEl = document.createElementNS(svgNS, 'text');
    titleEl.setAttribute('class', 'node-border-title-text');
    titleEl.setAttribute('x', String(cx));
    titleEl.setAttribute('y', String(ry));
    titleEl.setAttribute('text-anchor', 'middle');
    titleEl.setAttribute('dominant-baseline', 'central');
    resetBorderTextStyles(titleEl);
    titleEl.textContent = titleText;
    titleGroup.appendChild(titleEl);
    g.appendChild(titleGroup);

    const topTw = measureTextWidth(titleEl, titleText.length);
    const topMaskW = topTw + 16;

    let bottomGroup = null;
    let bottomMaskW = 0;
    if (ownerText) {
      bottomGroup = document.createElementNS(svgNS, 'g');
      bottomGroup.setAttribute('class', 'node-border-owner');
      bottomGroup.style.setProperty('fill', 'none', 'important');
      resetBorderTextStyles(bottomGroup);

      const ownerEl = document.createElementNS(svgNS, 'text');
      ownerEl.setAttribute('class', 'node-border-owner-text');
      ownerEl.setAttribute('x', String(cx));
      ownerEl.setAttribute('y', String(bottomY));
      ownerEl.setAttribute('text-anchor', 'middle');
      ownerEl.setAttribute('dominant-baseline', 'central');
      ownerEl.setAttribute('fill', ownerColor);
      ownerEl.style.setProperty('fill', ownerColor, 'important');
      resetBorderTextStyles(ownerEl);
      ownerEl.textContent = ownerText;
      bottomGroup.appendChild(ownerEl);
      g.appendChild(bottomGroup);

      const botTw = measureTextWidth(ownerEl, ownerText.length);
      bottomMaskW = botTw + 14;
    }

    // 좌우 테두리 날개(---)와 본문 텍스트가 박스 안에 여유롭게 들어오도록 폭·g.label 중앙 보정
    const neededW = Math.max(topMaskW + 28, bottomMaskW + 28, bodyW + 28);
    if (rw < neededW) {
      rx = cx - neededW / 2;
      rw = neededW;
      rectEl.setAttribute('x', String(rx));
      rectEl.setAttribute('width', String(rw));
    }
    if (bodyW > curFoW || bodyH > curFoH) {
      centerForeignObject(fo, bodyW, bodyH);
    }

    const topGradId = `bpTopMask_${renderSeq}_${idx}`;
    addBorderGradient(svgNS, defs, topGradId, outerBg, nodeFill);
    const topMask = document.createElementNS(svgNS, 'rect');
    topMask.setAttribute('class', 'node-border-mask');
    topMask.setAttribute('x', String(cx - topMaskW / 2));
    topMask.setAttribute('y', String(ry - 10));
    topMask.setAttribute('width', String(topMaskW));
    topMask.setAttribute('height', '20');
    topMask.setAttribute('rx', '3');
    topMask.setAttribute('fill', `url(#${topGradId})`);
    topMask.style.setProperty('fill', `url(#${topGradId})`, 'important');
    resetBorderTextStyles(topMask);
    titleGroup.insertBefore(topMask, titleEl);

    if (bottomGroup) {
      const botGradId = `bpBotMask_${renderSeq}_${idx}`;
      addBorderGradient(svgNS, defs, botGradId, nodeFill, outerBg);
      const botMask = document.createElementNS(svgNS, 'rect');
      botMask.setAttribute('class', 'node-border-mask');
      botMask.setAttribute('x', String(cx - bottomMaskW / 2));
      botMask.setAttribute('y', String(bottomY - 9));
      botMask.setAttribute('width', String(bottomMaskW));
      botMask.setAttribute('height', '18');
      botMask.setAttribute('rx', '3');
      botMask.setAttribute('fill', `url(#${botGradId})`);
      botMask.style.setProperty('fill', `url(#${botGradId})`, 'important');
      resetBorderTextStyles(botMask);
      bottomGroup.insertBefore(botMask, bottomGroup.firstChild);
    }
  });
}

export async function renderRawMermaidSvg(graphId, mermaidCode) {
  const mermaid = await getMermaid();
  const { svg } = await mermaid.render(graphId, mermaidCode);
  return svg;
}

// Experimental (?render=box): let Mermaid measure labels in a fixed-size, absolutely
// positioned box instead of as a flex child of <body>, so page layout cannot skew it.
const ISOLATED_RENDER = new URLSearchParams(location.search).get('render') === 'box';
let isolatedHost = null;
function getIsolatedHost() {
  if (isolatedHost?.isConnected) return isolatedHost;
  isolatedHost = document.createElement('div');
  isolatedHost.setAttribute('aria-hidden', 'true');
  isolatedHost.style.cssText = 'position:absolute;left:-20000px;top:0;width:1600px;height:1000px;overflow:hidden;visibility:hidden;pointer-events:none;font-size:16px;display:block';
  document.body.appendChild(isolatedHost);
  return isolatedHost;
}

export async function renderMermaidGraph({ viewerEl, mermaidCode, registry, renderSeq }) {
  const mermaid = await getMermaid();
  const { svg } = ISOLATED_RENDER
    ? await mermaid.render(`arch_graph_${renderSeq}`, mermaidCode, getIsolatedHost())
    : await mermaid.render(`arch_graph_${renderSeq}`, mermaidCode);
  viewerEl.innerHTML = svg;

  const svgEl = viewerEl.querySelector('svg');
  const nodeMap = new Map();
  let panZoom = null;

  if (svgEl) {
    decorateNodeCards(svgEl, registry, renderSeq);

    svgEl.querySelectorAll('g.node, g[data-id]').forEach((g) => {
      const nid = resolveNodeId(g, registry);
      if (nid) {
        g.classList.add('clickable-node');
        nodeMap.set(nid, g);
      }
    });

    if (typeof window.svgPanZoom === 'function') {
      svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      svgEl.style.width = '100%';
      svgEl.style.height = '100%';
      svgEl.style.maxWidth = 'none';
      panZoom = window.svgPanZoom(svgEl, {
        zoomEnabled: true,
        controlIconsEnabled: false,
        preventMouseEventsDefault: false,
        zoomScaleSensitivity: 0.25,
        fit: true,
        center: true,
        minZoom: 0.2,
        maxZoom: 10
      });
      svgEl.addEventListener('dblclick', (e) => {
        const targetEl = e.target && e.target.closest ? e.target : (e.target && e.target.parentElement);
        if (targetEl && targetEl.closest('g.clickable-node')) return;
        panZoom.resize();
        panZoom.fit();
        panZoom.center();
      });
    }
  }

  return { svgEl, nodeMap, panZoom };
}
