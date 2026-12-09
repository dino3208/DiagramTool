/**
 * Exports the current diagram as clean standalone SVG, 2x PNG, or Mermaid code.
 */

function triggerDownload(href, filename) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function convertForeignObjectsToSvgText(svgRoot, canvasBg) {
  const svgNS = 'http://www.w3.org/2000/svg';
  svgRoot.querySelectorAll('foreignObject').forEach((fo) => {
    const x = parseFloat(fo.getAttribute('x') || '0');
    const y = parseFloat(fo.getAttribute('y') || '0');
    const w = parseFloat(fo.getAttribute('width') || '120');
    const h = parseFloat(fo.getAttribute('height') || '24');
    const isCluster = !!fo.closest('.cluster-label');
    const isEdge = !!fo.closest('.edgeLabel');
    const isBodyOnly = !!fo.querySelector('.body-only');

    const html = (fo.innerHTML || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p[^>]*>/gi, '\n');
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const raw = (tmp.textContent || '').replace(/\r/g, '');
    const lines = raw.split('\n').map((s) => s.trim()).filter(Boolean);
    const safeLines = lines.length ? lines : [''];

    if (isEdge && fo.parentNode) {
      const bgRect = document.createElementNS(svgNS, 'rect');
      bgRect.setAttribute('x', String(x - 4));
      bgRect.setAttribute('y', String(y - 2));
      bgRect.setAttribute('width', String(w + 8));
      bgRect.setAttribute('height', String(h + 4));
      bgRect.setAttribute('rx', '4');
      bgRect.setAttribute('fill', canvasBg);
      bgRect.setAttribute('stroke', '#374151');
      bgRect.setAttribute('stroke-width', '0.8');
      fo.parentNode.insertBefore(bgRect, fo);
    }

    const txt = document.createElementNS(svgNS, 'text');
    txt.setAttribute('x', String(x + w / 2));
    txt.setAttribute('y', String(y + h / 2));
    txt.setAttribute('text-anchor', 'middle');
    txt.setAttribute('dominant-baseline', 'central');

    const lineH = isCluster ? 21 : 17;
    safeLines.forEach((line, idx) => {
      const tspan = document.createElementNS(svgNS, 'tspan');
      tspan.setAttribute('x', String(x + w / 2));
      if (safeLines.length > 1) {
        const dy = (idx - (safeLines.length - 1) / 2) * lineH;
        tspan.setAttribute('y', String(y + h / 2 + dy));
      }
      if (isCluster) {
        tspan.setAttribute('fill', '#f9fafb');
        tspan.setAttribute('font-size', '17');
        tspan.setAttribute('font-weight', '800');
      } else if (isEdge) {
        tspan.setAttribute('fill', '#e5e7eb');
        tspan.setAttribute('font-size', '11.5');
        tspan.setAttribute('font-weight', '400');
      } else if (idx === 0 && !isBodyOnly) {
        tspan.setAttribute('fill', '#ffffff');
        tspan.setAttribute('font-size', '13.5');
        tspan.setAttribute('font-weight', '800');
      } else {
        tspan.setAttribute('fill', '#cbd5e1');
        tspan.setAttribute('font-size', '11.5');
        tspan.setAttribute('font-weight', '400');
      }
      tspan.textContent = line;
      txt.appendChild(tspan);
    });
    fo.replaceWith(txt);
  });
}

export function buildExportSvg(viewerEl, theme) {
  const origSvg = viewerEl.querySelector('svg');
  if (!origSvg) throw new Error('다이어그램 SVG를 찾지 못했습니다.');

  const canvasBg = theme?.canvasBg || '#15171b';
  const clusterBg = theme?.clusterBg || '#1c1e24';

  const viewport = origSvg.querySelector('.svg-pan-zoom_viewport');
  const bbox = viewport ? viewport.getBBox() : origSvg.getBBox();
  const pad = 36;
  const vx = bbox.x - pad;
  const vy = bbox.y - pad;
  const vw = Math.ceil(bbox.width + pad * 2);
  const vh = Math.ceil(bbox.height + pad * 2);

  const clone = origSvg.cloneNode(true);
  clone.classList.remove('has-flow-focus', 'has-legend-focus');
  const flowLayer = clone.querySelector('#bpFlowLayer');
  if (flowLayer) flowLayer.remove();

  clone.querySelectorAll(
    '.selected-node, .flow-node-in, .flow-node-out, .flow-edge-active, '
    + '.flow-label-active, .flow-label-in, .flow-label-out, '
    + '.legend-node-match, .legend-edge-match, .legend-label-match'
  ).forEach((n) => {
    n.classList.remove(
      'selected-node', 'flow-node-in', 'flow-node-out', 'flow-edge-active',
      'flow-label-active', 'flow-label-in', 'flow-label-out',
      'legend-node-match', 'legend-edge-match', 'legend-label-match'
    );
  });

  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(vw));
  clone.setAttribute('height', String(vh));
  clone.setAttribute('viewBox', `${vx} ${vy} ${vw} ${vh}`);
  clone.removeAttribute('style');

  const cloneViewport = clone.querySelector('.svg-pan-zoom_viewport');
  if (cloneViewport) {
    cloneViewport.removeAttribute('transform');
    cloneViewport.removeAttribute('style');
  }

  convertForeignObjectsToSvgText(clone, canvasBg);

  const svgNS = 'http://www.w3.org/2000/svg';
  const styleEl = document.createElementNS(svgNS, 'style');
  styleEl.textContent = `
    text { font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; }
    .cluster > rect { fill: ${clusterBg}; stroke: #3b404e; stroke-width: 1.3px; rx: 8px; }
    .cluster-border-mask, .node-border-mask { stroke: none !important; stroke-dasharray: none !important; }
    .cluster-border-title-text { fill: #f3f4f6 !important; font-weight: 700; font-size: 15.5px; stroke: none !important; stroke-dasharray: none !important; }
    .node-border-title-text { fill: #f9fafb !important; font-weight: 400; font-size: 12.5px; stroke: none !important; stroke-dasharray: none !important; }
    .node-border-owner-text { font-weight: 400; font-size: 11px; stroke: none !important; stroke-dasharray: none !important; }
    .flowchart-link { stroke: #737b8c; stroke-width: 1.5px; }
    marker path { fill: #737b8c; stroke: #737b8c; }
    .edgeLabel rect { fill: ${canvasBg}; stroke: #374151; stroke-width: 0.8px; }
    .edgeLabel text { fill: #e5e7eb; font-size: 11.5px; }
    .hidden-by-pending { display: none !important; }
  `;
  clone.insertBefore(styleEl, clone.firstChild);

  const bg = document.createElementNS(svgNS, 'rect');
  bg.setAttribute('x', String(vx));
  bg.setAttribute('y', String(vy));
  bg.setAttribute('width', String(vw));
  bg.setAttribute('height', String(vh));
  bg.setAttribute('fill', canvasBg);
  clone.insertBefore(bg, styleEl.nextSibling);

  const svgText = new XMLSerializer().serializeToString(clone);
  return { svgText, width: vw, height: vh };
}

export function exportSvgFile(viewerEl, theme, filename, showStatus) {
  try {
    const { svgText } = buildExportSvg(viewerEl, theme);
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `${filename}.svg`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showStatus('SVG 저장 완료');
  } catch (err) {
    showStatus('SVG 오류: ' + err.message, true);
  }
}

export function exportPngFile(viewerEl, theme, filename, showStatus) {
  try {
    showStatus('PNG 생성 중...');
    const { svgText, width, height } = buildExportSvg(viewerEl, theme);
    const scale = 2;
    const bytes = new TextEncoder().encode(svgText);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const b64 = btoa(binary);

    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width * scale;
        canvas.height = height * scale;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = theme?.canvasBg || '#15171b';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/png');
        triggerDownload(dataUrl, `${filename}.png`);
        showStatus('PNG 저장 완료');
      } catch (err) {
        showStatus('PNG 실패: ' + err.message, true);
      }
    };
    img.onerror = () => {
      showStatus('PNG 이미지 로드 실패 (SVG 사용)', true);
    };
    img.src = 'data:image/svg+xml;base64,' + b64;
  } catch (err) {
    showStatus('PNG 오류: ' + err.message, true);
  }
}

export async function copyMermaidCode(mermaidCode, showStatus) {
  try {
    await navigator.clipboard.writeText('```mermaid\n' + mermaidCode + '\n```');
    showStatus('코드 복사 완료');
  } catch {
    showStatus('복사 권한 필요', true);
  }
}
