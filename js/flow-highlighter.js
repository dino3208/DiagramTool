/**
 * Parses Mermaid flowchart edges and renders blueprint-style incoming/outgoing
 * dashed animations and legend filters.
 */

const EDGE_RE = /^\s*([A-Za-z0-9_]+)\s*(<-->|-->|-\.->|<-\.->|<==>|==>|---)\s*(?:\|[^|]*\|\s*)?([A-Za-z0-9_]+)\s*$/;
const ALT_LABEL_EDGE_RE = /^\s*([A-Za-z0-9_]+)\s*--\s*[^-\n>][^-\n]*\s*(-->|-\.->|==>)\s*([A-Za-z0-9_]+)\s*$/;

export function parseEdges(code) {
  const edges = [];
  for (const line of String(code || '').split(/\r?\n/)) {
    const clean = line.replace(/;+\s*$/, '').trim();
    if (!clean || clean.startsWith('%%')) continue;

    let m = clean.match(EDGE_RE);
    if (m) {
      edges.push({ idx: edges.length, from: m[1], to: m[3], bi: m[2].startsWith('<') });
      continue;
    }

    m = clean.match(ALT_LABEL_EDGE_RE);
    if (m) {
      edges.push({ idx: edges.length, from: m[1], to: m[3], bi: false });
    }
  }
  return edges;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function matchEdgeElements(svgEl, edges) {
  const edgePathEls = Array.from(svgEl.querySelectorAll('g.edgePaths path'))
    .filter((p) => !p.closest('#bpFlowLayer'));
  const edgeLabelEls = Array.from(svgEl.querySelectorAll('g.edgeLabels .edgeLabel'));
  const usedPaths = new Set();

  return edges.map((e, idx) => {
    const pattern = new RegExp(`(?:^|[-_])${escapeRegExp(e.from)}(?:[-_])${escapeRegExp(e.to)}(?:[-_]|$)`);
    let pathEl = edgePathEls.find((p, pi) => {
      if (usedPaths.has(pi)) return false;
      const pid = p.id || p.getAttribute('data-id') || '';
      return pattern.test(pid);
    });
    if (!pathEl && edgePathEls[idx]) pathEl = edgePathEls[idx];
    const matchedIdx = pathEl ? edgePathEls.indexOf(pathEl) : -1;
    if (matchedIdx >= 0) usedPaths.add(matchedIdx);
    const labelIdx = matchedIdx >= 0 ? matchedIdx : idx;
    return { edge: e, pathEl, labelEl: edgeLabelEls[labelIdx] || null };
  });
}

export function applyVisualFilters({
  viewerEl,
  currentNodeMap,
  currentGraphEdges,
  registry,
  hidePending,
  activeLegendFilter,
  selectedIds
}) {
  const svgEl = viewerEl.querySelector('svg');
  if (!svgEl) return;

  const edgePairs = matchEdgeElements(svgEl, currentGraphEdges);

  // 1) 예정/미구현 숨기기
  currentNodeMap.forEach((g, nid) => {
    g.classList.toggle('hidden-by-pending', hidePending && registry.isNodePending(nid));
  });
  edgePairs.forEach(({ edge, pathEl, labelEl }) => {
    const hid = hidePending && (registry.isNodePending(edge.from) || registry.isNodePending(edge.to));
    if (pathEl) pathEl.classList.toggle('hidden-by-pending', hid);
    if (labelEl) labelEl.classList.toggle('hidden-by-pending', hid);
  });

  // 2) 범례 필터 (박스 선택이 없을 때 강조)
  viewerEl.classList.remove('has-legend-focus');
  svgEl.querySelectorAll('.legend-node-match, .legend-edge-match, .legend-label-match').forEach((n) => {
    n.classList.remove('legend-node-match', 'legend-edge-match', 'legend-label-match');
  });

  if (activeLegendFilter && !selectedIds.length) {
    const matchedNodes = new Set();
    currentNodeMap.forEach((g, nid) => {
      if (hidePending && registry.isNodePending(nid)) return;
      if (registry.getNodeFilterTags(nid).includes(activeLegendFilter)) {
        matchedNodes.add(nid);
        g.classList.add('legend-node-match');
      }
    });
    viewerEl.classList.add('has-legend-focus');
    edgePairs.forEach(({ edge, pathEl, labelEl }) => {
      if (hidePending && (registry.isNodePending(edge.from) || registry.isNodePending(edge.to))) return;
      if (matchedNodes.has(edge.from) || matchedNodes.has(edge.to)) {
        if (pathEl) pathEl.classList.add('legend-edge-match');
        if (labelEl) labelEl.classList.add('legend-label-match');
      }
    });
  }
}

export function clearFlowHighlight(viewerEl) {
  viewerEl.classList.remove('has-flow-focus');
  viewerEl.querySelectorAll('.flow-node-in, .flow-node-out').forEach((el) => {
    el.classList.remove('flow-node-in', 'flow-node-out');
  });
  viewerEl.querySelectorAll('.flow-edge-active').forEach((el) => el.classList.remove('flow-edge-active'));
  viewerEl.querySelectorAll('.flow-label-active, .flow-label-in, .flow-label-out').forEach((el) => {
    el.classList.remove('flow-label-active', 'flow-label-in', 'flow-label-out');
  });
  const layer = viewerEl.querySelector('#bpFlowLayer');
  if (layer) layer.remove();
}

function computeFlowForOne(selectedId, edges, flowMode, hidePending, registry) {
  const inNodes = new Set();
  const outNodes = new Set();
  const activeEdges = new Map();

  for (const e of edges) {
    if (hidePending && (registry.isNodePending(e.from) || registry.isNodePending(e.to))) continue;
    if (e.to === selectedId) {
      activeEdges.set(e.idx, 'in');
      if (e.from !== selectedId) inNodes.add(e.from);
    }
  }

  if (flowMode === 'direct') {
    for (const e of edges) {
      if (hidePending && (registry.isNodePending(e.from) || registry.isNodePending(e.to))) continue;
      if (e.from === selectedId && !activeEdges.has(e.idx)) {
        activeEdges.set(e.idx, 'out');
        if (e.to !== selectedId) outNodes.add(e.to);
      } else if (e.bi && e.to === selectedId && !activeEdges.has(e.idx)) {
        activeEdges.set(e.idx, 'out');
        if (e.from !== selectedId) outNodes.add(e.from);
      }
    }
  } else {
    const visitedOut = new Set([selectedId]);
    const queue = [selectedId];
    while (queue.length) {
      const curr = queue.shift();
      for (const e of edges) {
        if (hidePending && (registry.isNodePending(e.from) || registry.isNodePending(e.to))) continue;
        if (activeEdges.has(e.idx)) continue;
        let next = null;
        if (e.from === curr) next = e.to;
        else if (e.bi && e.to === curr) next = e.from;
        if (!next) continue;

        activeEdges.set(e.idx, 'out');
        if (!visitedOut.has(next) && !inNodes.has(next)) {
          visitedOut.add(next);
          outNodes.add(next);
          queue.push(next);
        }
      }
    }
  }

  return { inNodes, outNodes, activeEdges };
}

export function highlightFlow({
  viewerEl,
  ids,
  currentNodeMap,
  currentGraphEdges,
  flowMode,
  hidePending,
  registry
}) {
  clearFlowHighlight(viewerEl);
  if (!ids || !ids.length) return;

  const svgEl = viewerEl.querySelector('svg');
  if (!svgEl) return;

  const selectedSet = new Set(ids);
  const inNodes = new Set();
  const outNodes = new Set();
  const activeEdges = new Map();

  ids.forEach((id) => {
    const res = computeFlowForOne(id, currentGraphEdges, flowMode, hidePending, registry);
    res.inNodes.forEach((n) => { if (!selectedSet.has(n)) inNodes.add(n); });
    res.outNodes.forEach((n) => { if (!selectedSet.has(n)) outNodes.add(n); });
    res.activeEdges.forEach((dir, idx) => {
      const prev = activeEdges.get(idx);
      if (!prev || dir === 'out') activeEdges.set(idx, dir);
    });
  });

  viewerEl.classList.add('has-flow-focus');
  inNodes.forEach((id) => {
    const g = currentNodeMap.get(id);
    if (g && !selectedSet.has(id)) g.classList.add('flow-node-in');
  });
  outNodes.forEach((id) => {
    const g = currentNodeMap.get(id);
    if (g && !selectedSet.has(id) && !inNodes.has(id)) g.classList.add('flow-node-out');
  });

  const svgNS = 'http://www.w3.org/2000/svg';
  const parentGroup = svgEl.querySelector('.svg-pan-zoom_viewport') || svgEl;
  const flowLayer = document.createElementNS(svgNS, 'g');
  flowLayer.setAttribute('id', 'bpFlowLayer');

  const edgePairs = matchEdgeElements(svgEl, currentGraphEdges);
  edgePairs.forEach(({ edge, pathEl, labelEl }) => {
    const dir = activeEdges.get(edge.idx);
    if (!dir || !pathEl) return;

    pathEl.classList.add('flow-edge-active');
    if (labelEl) {
      labelEl.classList.add('flow-label-active', `flow-label-${dir}`);
    }

    const d = pathEl.getAttribute('d');
    if (!d) return;

    const wire = document.createElementNS(svgNS, 'path');
    wire.setAttribute('d', d);
    wire.setAttribute('class', `bp-flow-wire dir-${dir}`);
    flowLayer.appendChild(wire);
  });

  const edgeLabelsGroup = parentGroup.querySelector('g.edgeLabels');
  if (edgeLabelsGroup && edgeLabelsGroup.parentNode) {
    edgeLabelsGroup.parentNode.insertBefore(flowLayer, edgeLabelsGroup);
  } else {
    parentGroup.appendChild(flowLayer);
  }
}
