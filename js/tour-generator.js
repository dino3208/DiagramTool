// AI code-tour generation (studio only): builds the prompt context from the open architecture JSON
// and turns the model's reply into schema-valid `tours` entries.
import { parseEdges } from './flow-highlighter.js';

const MAX_FILES = 40;
const WINDOW = 40;          // lines kept around each symbol in long files
const LONG_FILE = 300;      // files longer than this are sent as windows only

const normPath = (p) => String(p || '').replace(/\\/g, '/').replace(/:\d+$/, '');
const lineOf = (ref) => {
  const m = String(ref || '').match(/:(\d+)$/);
  return m ? Number(m[1]) : null;
};
const mermaidText = (view) => (Array.isArray(view.mermaidCode) ? view.mermaidCode.join('\n') : String(view.mermaidCode || ''));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function viewNodeIds(view, nodeIds) {
  const code = mermaidText(view);
  return nodeIds.filter((id) => new RegExp(`(^|[^A-Za-z0-9_])${escapeRe(id)}([^A-Za-z0-9_]|$)`, 'm').test(code));
}

function codeFiles(data) {
  const files = data.codeIndex?.files && typeof data.codeIndex.files === 'object' ? data.codeIndex.files : {};
  const out = new Map();
  for (const [path, entry] of Object.entries(files)) {
    const code = typeof entry === 'string' ? entry : entry?.code;
    if (typeof code === 'string' && code.trim()) out.set(normPath(path), code.split(/\r?\n/));
  }
  return out;
}

function findFile(files, ref) {
  const p = normPath(ref);
  if (!p) return null;
  if (files.has(p)) return p;
  for (const k of files.keys()) if (k.endsWith('/' + p) || p.endsWith('/' + k)) return k;
  return null;
}

/** Compact, line-numbered context for the `tour` prompt. */
export function buildTourContext(data) {
  const nodes = data.nodes && typeof data.nodes === 'object' ? data.nodes : {};
  const symbols = data.symbols && typeof data.symbols === 'object' ? data.symbols : {};
  const nodeIds = Object.keys(nodes);
  const files = codeFiles(data);

  const views = (data.views || []).map((v) => ({
    id: v.id,
    label: v.tabLabel || v.title || v.id,
    nodeIds: viewNodeIds(v, nodeIds),
    edges: parseEdges(mermaidText(v)).map((e) => `${e.from} ${e.bi ? '<-->' : '-->'} ${e.to}`)
  }));

  const symList = Object.entries(symbols).map(([name, s]) => ({
    name,
    kind: s?.kind || '',
    file: s?.file || s?.snippet?.file || '',
    sig: s?.sig || '',
    how: Array.isArray(s?.how) ? s.how.join(' ') : ''
  }));

  // Files referenced by symbols first (most referenced first), then the rest.
  const anchors = new Map();
  for (const s of symList) {
    const path = findFile(files, s.file);
    if (!path) continue;
    if (!anchors.has(path)) anchors.set(path, []);
    const ln = lineOf(s.file);
    if (ln) anchors.get(path).push(ln);
  }
  const ordered = [
    ...[...anchors.keys()].sort((a, b) => anchors.get(b).length - anchors.get(a).length),
    ...[...files.keys()].filter((p) => !anchors.has(p))
  ].slice(0, MAX_FILES);

  const fileCtx = ordered.map((path) => {
    const lines = files.get(path);
    const keep = new Set();
    if (lines.length <= LONG_FILE) {
      lines.forEach((_, i) => keep.add(i));
    } else {
      const marks = anchors.get(path) || [];
      (marks.length ? marks : [1]).forEach((ln) => {
        for (let i = Math.max(0, ln - 1 - 5); i < Math.min(lines.length, ln - 1 + WINDOW); i += 1) keep.add(i);
      });
    }
    let prev = -1;
    const body = [];
    [...keep].sort((a, b) => a - b).forEach((i) => {
      if (prev >= 0 && i !== prev + 1) body.push('...');
      body.push(`${i + 1}| ${lines[i]}`);
      prev = i;
    });
    return { path, code: body.join('\n') };
  });

  return {
    title: data.meta?.title || '',
    views,
    nodes: nodeIds.map((id) => ({ id, title: nodes[id]?.title || id, path: nodes[id]?.path || nodes[id]?.meta || '', summary: nodes[id]?.summary || '' })),
    symbols: symList,
    files: fileCtx
  };
}

function extractJson(text) {
  const raw = String(text || '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '');
  const start = raw.search(/[{[]/);
  const end = Math.max(raw.lastIndexOf('}'), raw.lastIndexOf(']'));
  if (start < 0 || end <= start) throw new Error('AI 응답에서 JSON을 찾지 못했습니다.');
  return JSON.parse(raw.slice(start, end + 1));
}

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'tour';

/**
 * Parses the model reply and repairs it against the open data, dropping anything that
 * does not exist (unknown views/nodes/symbols, out-of-range lines, marks not in the code).
 */
export function parseToursResponse(text, data) {
  const parsed = extractJson(text);
  const rawTours = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.tours) ? parsed.tours : [];
  const nodes = data.nodes && typeof data.nodes === 'object' ? data.nodes : {};
  const symbols = data.symbols && typeof data.symbols === 'object' ? data.symbols : {};
  const nodeIds = Object.keys(nodes);
  const viewNodes = new Map((data.views || []).map((v) => [v.id, new Set(viewNodeIds(v, nodeIds))]));
  const files = codeFiles(data);
  const usedIds = new Set((data.tours || []).map((t) => t.id));

  const tours = [];
  for (const rt of rawTours) {
    if (!rt || typeof rt !== 'object' || !Array.isArray(rt.steps)) continue;
    const steps = [];
    for (const rs of rt.steps) {
      if (!rs || typeof rs !== 'object' || !String(rs.text || '').trim()) continue;
      const step = { title: String(rs.title || '').trim(), text: String(rs.text).trim() };
      if (!step.title) delete step.title;

      const ns = Array.isArray(rs.nodes) ? rs.nodes.filter((id) => typeof id === 'string' && nodes[id]) : [];
      let view = typeof rs.view === 'string' && viewNodes.has(rs.view) ? rs.view : null;
      if (ns.length && !view) {
        view = [...viewNodes.entries()].find(([, set]) => ns.every((id) => set.has(id)))?.[0] || null;
      }

      let symbol = typeof rs.symbol === 'string' && symbols[rs.symbol] ? rs.symbol : null;
      let file = typeof rs.file === 'string' && rs.file.trim() ? normPath(rs.file) : null;
      const codePath = findFile(files, file || symbols[symbol]?.file || symbols[symbol]?.snippet?.file);
      if (!symbol && !file && codePath) file = codePath;

      if (symbol || file) {
        if (symbol) step.symbol = symbol;
        if (file) step.file = codePath || file;
        const total = codePath ? files.get(codePath).length : Infinity;
        let lines = Array.isArray(rs.lines) ? rs.lines.map(Number).filter((n) => Number.isInteger(n) && n >= 1) : [];
        if (lines.length === 2) {
          lines.sort((a, b) => a - b);
          // A range past the end of the file is a hallucination; fall back to the symbol's own block.
          if (lines[0] <= total) step.lines = [lines[0], Math.min(lines[1], total)];
        }
        let marks = Array.isArray(rs.marks) ? rs.marks.filter((m) => typeof m === 'string' && m.trim()).map((m) => m.trim()) : [];
        if (codePath && step.lines) {
          const slice = files.get(codePath).slice(step.lines[0] - 1, step.lines[1]).join('\n');
          marks = marks.filter((m) => slice.includes(m));
        }
        if (marks.length) step.marks = marks.slice(0, 3);
      } else if (view || ns.length) {
        if (view) step.view = view;
        if (ns.length) step.nodes = ns;
      }
      steps.push(step);
    }
    if (!steps.length) continue;
    let id = slug(rt.id || rt.title);
    for (let n = 2; usedIds.has(id); n += 1) id = `${slug(rt.id || rt.title)}-${n}`;
    usedIds.add(id);
    const tour = { id, title: String(rt.title || '코드 투어').trim(), steps };
    if (rt.description) tour.description = String(rt.description).trim();
    tours.push(tour);
  }
  if (!tours.length) throw new Error('AI 응답에 사용할 수 있는 투어 단계가 없습니다.');
  return tours;
}
