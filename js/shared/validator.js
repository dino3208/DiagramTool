/**
 * Shared Architecture JSON Validator (Browser & Node.js compatible, zero dependencies).
 */

export function validateArchitecture(data) {
  const errors = [];
  const warnings = [];

  const addError = (msg) => errors.push(msg);
  const addWarning = (msg) => warnings.push(msg);

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {
      valid: false,
      errors: ['최상위 JSON은 객체여야 합니다.'],
      warnings: [],
      stats: { owners: 0, views: 0, nodes: 0, symbols: 0 }
    };
  }

  // 1. Top-level required keys
  for (const key of ['meta', 'owners', 'views', 'nodes']) {
    if (!(key in data)) addError(`최상위 필수 필드 누락: "${key}"`);
  }

  if (data.meta && !data.meta.title) {
    addError('meta.title 이 비어 있습니다.');
  }

  // 2. Owners validation
  const ownerIds = new Set();
  const seenLabels = new Map();
  const seenShortLabels = new Map();
  const hexRe = /^#[0-9a-fA-F]{6}$/;

  const OWNER_SYNONYM_GROUPS = [
    { name: 'GAS / Ability', patterns: [/\bgas\b/i, /\bgameplay\s*ability/i, /\bability\s*system\b/i, /어빌리티/] },
    { name: 'UI / UMG', patterns: [/\bui\b/i, /\bumg\b/i, /\bhud\b/i, /\buser\s*interface\b/i, /인터페이스/] },
    { name: 'Network / Replication', patterns: [/\bnet\b/i, /\bnetwork(?:ing)?\b/i, /\breplication\b/i, /네트워크/, /리플리케이션/] },
    { name: 'Animation', patterns: [/\banim(?:ation)?\b/i, /애니메이션/] },
    { name: 'AI / BehaviorTree', patterns: [/\bai\b/i, /\bbehavior\s*tree\b/i, /인공지능/, /비헤이비어/] },
    { name: 'Audio / Sound', patterns: [/\baudio\b/i, /\bsound\b/i, /사운드/, /오디오/] },
    { name: 'Physics / Collision', patterns: [/\bphysics\b/i, /\bcollision\b/i, /물리/, /충돌/] },
    { name: 'Input', patterns: [/\binput\b/i, /입력/] }
  ];
  const synonymHits = new Map(); // group.name -> [{ id, label }]

  if (!Array.isArray(data.owners) || !data.owners.length) {
    addError('owners 배열은 최소 1개 이상이어야 합니다.');
  } else {
    for (const [i, o] of data.owners.entries()) {
      if (!o || typeof o !== 'object') {
        addError(`owners[${i}] 는 객체여야 합니다.`);
        continue;
      }
      if (!o.id || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(o.id)) {
        addError(`owners[${i}].id 형식 오류: "${o.id}"`);
      } else if (ownerIds.has(o.id)) {
        addError(`owners[].id 중복: "${o.id}"`);
      } else {
        ownerIds.add(o.id);
      }
      if (!o.label) {
        addError(`owners[${i}].label 누락`);
      } else {
        const normLabel = String(o.label).trim().toLowerCase().replace(/\s+/g, ' ');
        if (seenLabels.has(normLabel)) {
          addWarning(`owners[].label 중복: "${o.label}" (${seenLabels.get(normLabel)}, ${o.id || i}) — 하나의 owner로 통합하세요.`);
        } else {
          seenLabels.set(normLabel, o.id || String(i));
        }
      }
      if (o.shortLabel) {
        const normShort = String(o.shortLabel).trim().toLowerCase().replace(/\s+/g, ' ');
        if (seenShortLabels.has(normShort)) {
          addWarning(`owners[].shortLabel 중복: "${o.shortLabel}" (${seenShortLabels.get(normShort)}, ${o.id || i}) — 하나의 owner로 통합하세요.`);
        } else {
          seenShortLabels.set(normShort, o.id || String(i));
        }
      }

      // Check domain synonym overlap across distinct owners
      const combined = `${o.id || ''} ${o.label || ''} ${o.shortLabel || ''}`;
      for (const grp of OWNER_SYNONYM_GROUPS) {
        if (grp.patterns.some((re) => re.test(combined))) {
          if (!synonymHits.has(grp.name)) synonymHits.set(grp.name, []);
          synonymHits.get(grp.name).push({ id: o.id || String(i), label: o.label || o.id || String(i) });
        }
      }

      if (!o.colors || !o.colors.fill || !o.colors.stroke || !o.colors.text) {
        addError(`owners[${i}].colors (fill, stroke, text) 필수 누락`);
      } else {
        for (const ck of ['fill', 'stroke', 'text', 'borderLabel', 'badgeText']) {
          if (o.colors[ck] && !hexRe.test(o.colors[ck])) {
            addError(`owners[${i}].colors.${ck} 는 #RRGGBB 형식이어야 합니다: "${o.colors[ck]}"`);
          }
        }
      }
    }

    for (const [groupName, matched] of synonymHits.entries()) {
      if (matched.length >= 2) {
        const listText = matched.map((m) => `${m.id}("${m.label}")`).join(', ');
        addWarning(`owners 동의어·약어 중복 의심 [${groupName}]: ${listText} — 같은 도메인은 하나의 owner로 통합하는 것을 권장합니다.`);
      }
    }
  }

  // 3. Nodes validation & inheritance resolution
  const nodes = (data.nodes && typeof data.nodes === 'object' && !Array.isArray(data.nodes)) ? data.nodes : {};
  const nodeIds = new Set(Object.keys(nodes));

  function resolveNode(id, visiting = new Set()) {
    const raw = nodes[id];
    if (!raw || typeof raw !== 'object') return {};
    if (visiting.has(id)) {
      addError(`nodes.${id}.extends 순환 참조 감지`);
      return raw;
    }
    if (!raw.extends) return raw;
    if (!nodes[raw.extends]) {
      addError(`nodes.${id}.extends 대상 "${raw.extends}" 이 nodes에 없습니다.`);
      return raw;
    }
    visiting.add(id);
    const base = resolveNode(raw.extends, visiting);
    return { ...base, ...raw };
  }

  for (const nid of nodeIds) {
    const resolved = resolveNode(nid);
    if (!resolved.title) addError(`nodes.${nid}.title 누락`);
    if (!Array.isArray(resolved.ownerIds) || !resolved.ownerIds.length) {
      addError(`nodes.${nid}.ownerIds 는 최소 1개 이상이어야 합니다.`);
    } else {
      for (const oid of resolved.ownerIds) {
        if (!ownerIds.has(oid)) {
          addError(`nodes.${nid}.ownerIds 에 정의되지 않은 owner "${oid}" 참조`);
        }
      }
    }
  }

  // 4. Views & Mermaid parsing
  const viewIds = new Set();
  const allDiagramNodeIds = new Set();

  const nodeDeclRe = /^\s*([A-Za-z0-9_]+)\s*(\[\[|\[\/|\[\\|\(\(|\(\[|\{\{|\[\[|\[|\(|\{)([\s\S]+?)(?:\]\]|\/\]|\\\]|\)\)|\]\)|\}\}|\]|\)|\})(?:::[A-Za-z0-9_-]+)?\s*$/;
  const edgeRe = /^\s*([A-Za-z0-9_]+)\s*(<-->|-->|-\.->|<-\.->|<==>|==>|---)\s*(?:\|[^|]*\|\s*)?([A-Za-z0-9_]+)\s*$/;
  const altEdgeRe = /^\s*([A-Za-z0-9_]+)\s*--\s*[^-\n>][^-\n]*\s*(-->|-\.->|==>)\s*([A-Za-z0-9_]+)\s*$/;

  function inspectMermaidView(view) {
    const code = Array.isArray(view.mermaidCode)
      ? view.mermaidCode.join('\n')
      : String(view.mermaidCode || '');

    if (!/^\s*(flowchart|graph)\b/m.test(code)) {
      addError(`views.${view.id}: flowchart 또는 graph 선언으로 시작해야 합니다.`);
      return;
    }

    const lines = code.split(/\r?\n/);
    const foundNodes = new Set();

    for (const [lnIdx, rawLine] of lines.entries()) {
      const line = rawLine.replace(/;+\s*$/, '').trim();
      if (!line || line.startsWith('%%') || /^(flowchart|graph|subgraph|end|classDef|class|style|linkStyle)\b/.test(line)) {
        continue;
      }

      const dm = line.match(nodeDeclRe);
      if (dm) {
        const nid = dm[1];
        const labelInner = dm[3];
        foundNodes.add(nid);
        allDiagramNodeIds.add(nid);

        if (!/<br\s*\/?>/i.test(labelInner) && !/\\n/.test(labelInner)) {
          addWarning(`views.${view.id} line ${lnIdx + 1}: 노드 "${nid}" 라벨이 1줄입니다. 상단 테두리 제목 분리를 위해 <br/>로 제목/본문을 나누는 것을 권장합니다.`);
        }
        if (!/:::[A-Za-z0-9_-]+/.test(line)) {
          addWarning(`views.${view.id} line ${lnIdx + 1}: 노드 "${nid}" 에 :::owner 클래스가 지정되지 않았습니다.`);
        }
        continue;
      }

      const em = line.match(edgeRe) || line.match(altEdgeRe);
      if (em) {
        foundNodes.add(em[1]);
        foundNodes.add(em[3]);
        allDiagramNodeIds.add(em[1]);
        allDiagramNodeIds.add(em[3]);
      }
    }

    for (const nid of foundNodes) {
      if (!nodeIds.has(nid)) {
        addError(`views.${view.id}: Mermaid 노드 "${nid}" 에 대응하는 항목이 nodes 사전에 없습니다.`);
      }
    }
  }

  if (!Array.isArray(data.views) || !data.views.length) {
    addError('views 배열은 최소 1개 이상이어야 합니다.');
  } else {
    for (const [i, v] of data.views.entries()) {
      if (!v || typeof v !== 'object') {
        addError(`views[${i}] 는 객체여야 합니다.`);
        continue;
      }
      if (!v.id) addError(`views[${i}].id 누락`);
      else if (viewIds.has(v.id)) addError(`views[].id 중복: "${v.id}"`);
      else viewIds.add(v.id);

      if (!v.tabLabel) addError(`views[${i}].tabLabel 누락`);
      inspectMermaidView(v);
    }
  }

  // 5. Cross-check jumpView & symbols
  for (const nid of nodeIds) {
    const resolved = resolveNode(nid);
    if (resolved.jumpView && !viewIds.has(resolved.jumpView.viewId)) {
      addError(`nodes.${nid}.jumpView.viewId "${resolved.jumpView.viewId}" 가 views에 존재하지 않습니다.`);
    }
    if (!allDiagramNodeIds.has(nid)) {
      const isBase = Array.from(nodeIds).some((other) => nodes[other]?.extends === nid);
      if (!isBase) {
        addWarning(`nodes.${nid} 는 어떤 view의 Mermaid 다이어그램에서도 참조되지 않았습니다.`);
      }
    }
  }

  const symbols = (data.symbols && typeof data.symbols === 'object' && !Array.isArray(data.symbols)) ? data.symbols : {};
  for (const [symKey, sym] of Object.entries(symbols)) {
    if (!sym || typeof sym !== 'object') {
      addError(`symbols.${symKey} 는 객체여야 합니다.`);
      continue;
    }
    if (!sym.kind) addError(`symbols.${symKey}.kind 누락`);
    if (Array.isArray(sym.ownerIds)) {
      for (const oid of sym.ownerIds) {
        if (!ownerIds.has(oid)) addError(`symbols.${symKey}.ownerIds "${oid}" 미정의`);
      }
    }
    if (Array.isArray(sym.related)) {
      for (const rk of sym.related) {
        if (!symbols[rk]) {
          addWarning(`symbols.${symKey}.related 의 "${rk}" 는 symbols 사전에 정의되지 않아 단순 코드 칩으로 표시됩니다.`);
        }
      }
    }
  }

  // 6. Tours (step-by-step code walkthroughs)
  let tourCount = 0;
  if (data.tours !== undefined) {
    if (!Array.isArray(data.tours)) {
      addError('tours 는 배열이어야 합니다.');
    } else {
      const tourIds = new Set();
      const codeIndexFiles = data.codeIndex?.files && typeof data.codeIndex.files === 'object' ? data.codeIndex.files : {};
      const knownFiles = new Set(Object.keys(codeIndexFiles).map((p) => p.replace(/\\/g, '/')));
      for (const sym of Object.values(symbols)) {
        const ref = String(sym?.snippet?.file || sym?.file || '').replace(/\\/g, '/').replace(/:\d+$/, '');
        if (ref) knownFiles.add(ref);
      }
      data.tours.forEach((tour, ti) => {
        const at = `tours[${ti}]`;
        if (!tour || typeof tour !== 'object') {
          addError(`${at} 는 객체여야 합니다.`);
          return;
        }
        tourCount += 1;
        if (!tour.id) addError(`${at}.id 누락`);
        else if (tourIds.has(tour.id)) addError(`${at}.id "${tour.id}" 중복`);
        else tourIds.add(tour.id);
        if (!tour.title) addError(`${at}.title 누락`);
        if (!Array.isArray(tour.steps) || !tour.steps.length) {
          addError(`${at}.steps 는 1개 이상의 단계가 필요합니다.`);
          return;
        }
        tour.steps.forEach((step, si) => {
          const sp = `${at}.steps[${si}]`;
          if (!step || typeof step !== 'object') {
            addError(`${sp} 는 객체여야 합니다.`);
            return;
          }
          if (!step.text) addError(`${sp}.text 누락`);
          if (step.view && !viewIds.has(step.view)) addError(`${sp}.view "${step.view}" 가 views에 존재하지 않습니다.`);
          if (step.nodes !== undefined) {
            if (!Array.isArray(step.nodes)) addError(`${sp}.nodes 는 배열이어야 합니다.`);
            else step.nodes.forEach((nid) => {
              if (!nodeIds.has(nid)) addError(`${sp}.nodes "${nid}" 가 nodes에 존재하지 않습니다.`);
            });
          }
          if (step.line !== undefined && !(Number.isInteger(step.line) && step.line >= 1)) {
            addError(`${sp}.line 은 1 이상의 정수여야 합니다.`);
          }
          if (step.lines !== undefined) {
            const ok = Array.isArray(step.lines) && step.lines.length === 2
              && step.lines.every((n) => Number.isInteger(n) && n >= 1) && step.lines[0] <= step.lines[1];
            if (!ok) addError(`${sp}.lines 는 [시작, 끝] 형태의 1 이상 정수 2개여야 합니다 (시작 <= 끝).`);
          }
          if (step.marks !== undefined && !(Array.isArray(step.marks) && step.marks.every((m) => typeof m === 'string' && m))) {
            addError(`${sp}.marks 는 비어 있지 않은 문자열 배열이어야 합니다.`);
          }
          if (step.symbol && !symbols[step.symbol] && !step.file) {
            addWarning(`${sp}.symbol "${step.symbol}" 는 symbols 사전에 없고 file도 없어 위치를 찾지 못할 수 있습니다.`);
          }
          if (step.file) {
            const fp = String(step.file).replace(/\\/g, '/').replace(/:\d+$/, '');
            const hit = knownFiles.has(fp) || Array.from(knownFiles).some((k) => k.endsWith('/' + fp) || fp.endsWith('/' + k));
            if (!hit) addWarning(`${sp}.file "${step.file}" 는 symbols/codeIndex에 없는 파일입니다 (로컬 폴더 연결 시에만 열릴 수 있음).`);
          }
          const isCode = !!(step.file || step.symbol);
          const isDiagram = !!(step.view || (Array.isArray(step.nodes) && step.nodes.length));
          if (!isCode && !isDiagram) {
            addWarning(`${sp} 는 view/nodes/file/symbol 이 없어 화면 이동 없이 설명만 표시됩니다.`);
          }
        });
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      owners: ownerIds.size,
      views: viewIds.size,
      nodes: nodeIds.size,
      symbols: Object.keys(symbols).length,
      tours: tourCount
    }
  };
}
