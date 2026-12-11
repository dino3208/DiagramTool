/**
 * Vercel Serverless Function: Streaming BYOK AI Proxy (/api/generate)
 * - Zero dependencies (Node.js 20+ native fetch)
 * - Zero storage / zero logging of user API keys (stateless passthrough)
 * - Supports OpenAI, Anthropic, Gemini, Groq, and Custom OpenAI-compatible endpoints
 */

export const SYSTEM_PROMPT = `You are an expert software architect generating a single JSON document strictly conforming to DiagramTool's architecture.schema.json (schemaVersion "1.0").

OUTPUT RULES:
1. Output ONLY valid, strictly RFC-8259 compliant JSON. Do NOT wrap in markdown explanations or prose.
   - CRITICAL JSON ESCAPING: Every double quote inside a JSON string MUST be escaped as \". Especially inside "mermaidCode" lines (e.g. "    ORD[\"Order Service<br/>주문 생성\"]:::core") and "sig" strings. Prefer single quotes inside "sig" or descriptions.
   - STRICT SIZE & SPEED BUDGET: Keep the JSON compact so generation finishes fast without timeout:
     * 2 to 3 views total, 6 to 9 nodes per view.
     * Each node: short 1-sentence "summary", max 2 "sections" with 2~4 concise items each.
     * "symbols": include ONLY the 12 to 18 most important boundary symbols total (1 concise "how" sentence each).
     * Target total output under ~2,500 tokens.
2. Top-level keys MUST be: "schemaVersion": "1.0", "meta", "owners", "syntax", "views", "nodes", "symbols".
3. "meta": { "title", "subtitle", "revision", "exportPrefix", "locale": "ko", "defaultFlowMode": "chain", "pendingToggle": { "enabled": true, "showText": "예정: 표시", "hideText": "예정: 숨김" } }.
4. "owners": 2 to 6 items. Each item has:
   - "id" (^[A-Za-z][A-Za-z0-9_-]*$), "label", "shortLabel", "isPending" (boolean)
   - "colors": { "fill": "#RRGGBB", "stroke": "#RRGGBB", "text": "#RRGGBB", "borderLabel": "#RRGGBB", "badgeText": "#RRGGBB", "dashed": boolean }
   - MUTUALLY EXCLUSIVE RULE (CRITICAL): All owners MUST be mutually exclusive. NEVER create duplicate owners for the same domain using an English abbreviation vs full name/Korean translation (e.g. do NOT create both "GAS" and "게임플레이 어빌리티 시스템", "UI" and "사용자 인터페이스"/"UMG", "Net" and "네트워크", or "AI" and "인공지능" — merge them into a single owner).
   Use dark-theme friendly colors (e.g. fill #1b263b / stroke #60a5fa, fill #142b25 / stroke #10b981, fill #2b1f36 / stroke #a855f7, fill #2d2214 / stroke #f59e0b, pending fill #1a1c23 / stroke #64748b).
5. "syntax": { "preset": "<cpp-unreal|csharp-unity|typescript|python|go|rust|generic>", "showLegend": true, "rules": { ... } }.
6. "views": 2 to 4 views ("overview" + key runtime/data flow tabs). Each view has { "id", "tabLabel", "filename", "mermaidCode": string[] }.
   MERMAID FLOWCHART RULES (CRITICAL):
   - Start with "flowchart LR" (or TB). Keep 6 to 14 nodes per view.
   - Use "subgraph SG_Name[\"Title\"]" ... "end" for logical domains in overview. Never collide subgraph IDs with node IDs.
   - EVERY node label MUST have AT LEAST 2 lines separated by <br/> (e.g. ORD["Order Service<br/>주문 생성 · 상태 전이<br/>Idempotency 보장"]:::ownerId). Line 1 becomes the top border title!
   - Never put double quotes inside node labels. Always end node declarations with :::ownerId.
   - Use ONLY standard edges: -->, <-->, -.->, <-.-> (with optional |"label"|).
7. "nodes": EVERY Mermaid node ID across ALL views MUST have a matching key in "nodes" (1:1).
   - If the same component appears in another tab with a new ID, use { "extends": "ORIGINAL_ID" }.
   - Include "title", "ownerIds" (non-empty array), "meta", "path", "summary", "sections": [{ "title", "items" }], and optional "jumpView": { "viewId", "label" }.
   - Wrap symbol names inside items with backticks like \`OrderService\` or \`createOrder\`.
8. "symbols": Define 3 to 8 key boundary symbols per major node (classes, interfaces, functions, RPCs, events, structs).
   - Each entry: { "kind", "ownerIds", "file", "sig", "how": ["..."], "related": ["OtherSymbol"] }.
   - Only cite real files, symbols, and relationships grounded in the provided project context.`;

export const EXPLAIN_SYSTEM_PROMPT = `You are a senior engineer guiding a developer through a step-by-step code tour inside DiagramTool.
The developer paused the tour and clicked a piece of code (or a diagram box) to ask about it.

ANSWER RULES:
- Answer in Korean, plain prose, 3 to 6 short sentences. No markdown headings, no lists, no code fences.
- Wrap code identifiers in backticks like \`createOrder\`.
- First say what the clicked item does, then how it relates to the CURRENT tour step, then (if relevant) where it is created or called from.
- Use only the provided context. If the context is not enough, say what is unknown instead of guessing.`;

function clip(value, max) {
  return String(value ?? '').slice(0, max);
}

export function buildExplainPrompt(payload) {
  const ctx = payload.context && typeof payload.context === 'object' ? payload.context : {};
  const target = ctx.target && typeof ctx.target === 'object' ? ctx.target : {};
  const notes = Array.isArray(target.notes) ? target.notes.slice(0, 6).map((n) => `- ${clip(n, 300)}`) : [];
  return [
    `TOUR: ${clip(ctx.tourTitle, 200)}`,
    `CURRENT STEP ${Number(ctx.stepIndex) || 0}/${Number(ctx.stepCount) || 0}: ${clip(ctx.stepTitle, 200)}`,
    `STEP EXPLANATION: ${clip(ctx.stepText, 1200)}`,
    `STEP FOCUS: ${clip(ctx.stepFocus, 300)}`,
    '',
    `CLICKED ITEM: ${clip(target.name, 200)} (${clip(target.kind, 80)})`,
    `LOCATION: ${clip(target.location, 300)}`,
    `SIGNATURE: ${clip(target.sig, 600)}`,
    ...(notes.length ? ['KNOWN NOTES:', ...notes] : []),
    ...(ctx.codeContext ? ['', 'NEARBY SOURCE (line: code):', clip(ctx.codeContext, 6000)] : []),
    '',
    'Explain the clicked item in the context of the current tour step.'
  ].join('\n');
}

export const TOUR_SYSTEM_PROMPT = `You write step-by-step code tours for DiagramTool, a viewer that plays a tour like an Apple keynote: one short headline and one or two sentences per step, while the screen moves between diagram boxes and highlighted code lines.

Return ONLY a JSON object: { "tours": [ ... ] }. No markdown, no code fences, no commentary.

TOUR SHAPE:
{ "id": "kebab-case-id", "title": "짧은 한국어 제목", "description": "한 문장", "steps": [ STEP, ... ] }

STEP SHAPE (text is required; pick EITHER a diagram step OR a code step):
- Diagram step: { "title", "text", "view": "<view id>", "nodes": ["<node id>", ...] }
- Code step:    { "title", "text", "symbol": "<symbol name>" OR "file": "<path>", "lines": [start, end], "marks": ["token", ...] }

RULES:
- Write 1 to 2 tours that follow the most important end-to-end flows (for example a request from entry point to storage). 6 to 10 steps each.
- Alternate diagram and code steps: show where we are on the diagram, then open the code that does the work.
- "title": Korean keynote headline, at most 16 characters, like "같은 주문은, 한 번만" or "실패하면, 되돌립니다". No trailing period.
- "text": Korean, 1 to 2 short sentences explaining what happens and why it matters. Wrap identifiers in backticks.
- Use ONLY view ids, node ids, symbol names, file paths and line numbers that appear in the provided context. Never invent them.
- "lines": an inclusive range of 3 to 9 lines taken from the numbered source excerpts, pointing at the exact code being explained.
- "marks": 1 to 3 short tokens copied verbatim from inside those lines (function names, keys, keywords worth underlining).
- First step: a diagram step that frames the whole flow. Last step: a short wrap-up that ties the flow together.`;

export function buildTourPrompt(payload) {
  const ctx = payload.context && typeof payload.context === 'object' ? payload.context : {};
  const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
  const out = [`PROJECT: ${clip(ctx.title, 200)}`, ''];
  out.push('VIEWS (id: label -> node ids on that view):');
  for (const v of list(ctx.views, 12)) {
    out.push(`- ${clip(v.id, 80)}: ${clip(v.label, 120)} -> ${list(v.nodeIds, 60).map((n) => clip(n, 60)).join(', ')}`);
    for (const e of list(v.edges, 60)) out.push(`    edge: ${clip(e, 200)}`);
  }
  out.push('', 'NODES (id: title | path | summary):');
  for (const n of list(ctx.nodes, 80)) out.push(`- ${clip(n.id, 60)}: ${clip(n.title, 120)} | ${clip(n.path, 160)} | ${clip(n.summary, 300)}`);
  out.push('', 'SYMBOLS (name [kind] file:line — signature — notes):');
  for (const s of list(ctx.symbols, 120)) out.push(`- ${clip(s.name, 80)} [${clip(s.kind, 40)}] ${clip(s.file, 200)} — ${clip(s.sig, 240)} — ${clip(s.how, 300)}`);
  out.push('', 'SOURCE EXCERPTS (numbered "line| code"):');
  let budget = 70000;
  for (const f of list(ctx.files, 40)) {
    const body = clip(f.code, Math.max(0, Math.min(12000, budget)));
    if (!body) break;
    budget -= body.length;
    out.push(`=== ${clip(f.path, 200)}`, body, '');
  }
  out.push('Write the tours JSON now.');
  return out.join('\n');
}

export function validateEndpointUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('올바른 엔드포인트 URL 형식이 아닙니다.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('HTTP 또는 HTTPS 엔드포인트만 허용됩니다.');
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  if (parsed.protocol === 'http:' && !isLocal) {
    throw new Error('원격 커스텀 엔드포인트는 HTTPS만 허용됩니다.');
  }
  // Block cloud metadata & private RFC1918 ranges (except explicit localhost for local Ollama/vLLM dev)
  if (
    host === '169.254.169.254'
    || host === '0.0.0.0'
    || /^10\./.test(host)
    || /^192\.168\./.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new Error('사설 네트워크 또는 메타데이터 IP로의 요청은 차단됩니다.');
  }
  return parsed.toString();
}

export function buildUserPrompt(payload) {
  if (payload.mode === 'repair') {
    const errs = (payload.errors || []).slice(0, 25).join('\n- ');
    const warns = (payload.warnings || []).slice(0, 10).join('\n- ');
    return [
      'The previously generated JSON failed DiagramTool validation. Fix ALL errors while preserving valid structure and real codebase facts.',
      '',
      'VALIDATION ERRORS:',
      `- ${errs}`,
      ...(warns ? ['', 'WARNINGS (fix if possible):', `- ${warns}`] : []),
      '',
      'PREVIOUS JSON:',
      String(payload.previousJson || '').slice(0, 45000),
      '',
      'Return ONLY the corrected complete JSON object.'
    ].join('\n');
  }

  if (payload.mode === 'update') {
    const hints = [];
    if (payload.projectTitle) hints.push(`Preferred Title: ${payload.projectTitle}`);
    if (payload.focusHint) hints.push(`Update Focus / Hint: ${payload.focusHint}`);

    const blocks = [
      'INCREMENTAL UPDATE MODE (TOKEN SAVING):',
      'Do NOT regenerate untouched views, nodes, or symbols. Output ONLY a compact JSON PATCH object containing ONLY the modified, added, or removed entries:',
      '{',
      '  "meta": { "revision": "updated revision" }, // optional partial meta',
      '  "owners": [ ... ], // optional: ONLY new or modified owners (REUSE existing owner IDs whenever possible; only add a new owner if a genuinely new domain was introduced — never duplicate existing domains with synonyms/abbreviations)',
      '  "views": [ ... ], // optional: ONLY views whose mermaidCode changed or new views (must include full mermaidCode for each included view)',
      '  "nodes": { "NODE_ID": { ... } }, // ONLY added or updated nodes (every new Mermaid node ID MUST be defined here)',
      '  "symbols": { "SymKey": { ... } }, // ONLY added or updated boundary symbols',
      '  "removeNodes": ["OLD_ID"], // optional',
      '  "removeSymbols": ["OldSym"] // optional',
      '}',
      'If nothing in a view changed, omit that view from "views". Keep all existing untouched IDs consistent.',
      ...(hints.length ? ['', ...hints] : [])
    ];

    if (payload.referenceDocs) {
      blocks.push('', 'REFERENCE DOCUMENTS / SPECS:', String(payload.referenceDocs).slice(0, 12000));
    }
    if (payload.context) {
      blocks.push('', 'BASELINE SKELETON & CHANGED FILES DIFF:', String(payload.context).slice(0, 26000));
    }
    blocks.push('', 'Return ONLY the compact JSON patch object.');
    return blocks.join('\n');
  }

  const hints = [];
  if (payload.projectTitle) hints.push(`Preferred Title: ${payload.projectTitle}`);
  if (payload.focusHint) hints.push(`Focus / Team Hint: ${payload.focusHint}`);

  const blocks = [
    'Analyze the provided information and generate a complete DiagramTool architecture JSON.',
    ...(hints.length ? ['', ...hints] : [])
  ];

  if (payload.referenceDocs) {
    blocks.push(
      '',
      'REFERENCE DOCUMENTS / SPECS (reflect planned/pending modules with isPending:true, domain boundaries, and team ownership if mentioned):',
      String(payload.referenceDocs).slice(0, 14000)
    );
  }

  if (payload.context) {
    blocks.push(
      '',
      'CODEBASE SUMMARY:',
      String(payload.context).slice(0, 26000)
    );
  }

  blocks.push('', 'Return ONLY the valid JSON object.');
  return blocks.join('\n');
}

function writeSse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8');
  return raw ? JSON.parse(raw) : {};
}

async function* parseSseStream(readableStream) {
  const reader = readableStream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (line.startsWith('data:')) {
        yield line.slice(5).trim();
      }
    }
  }
  if (buffer.trim().startsWith('data:')) {
    yield buffer.trim().slice(5).trim();
  }
}

async function streamOpenAiCompatible({ endpoint, apiKey, model, userPrompt, systemPrompt = SYSTEM_PROMPT, includeUsage = false, jsonMode = false, extraHeaders = {}, res }) {
  const reqBody = {
    model,
    stream: true,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ]
  };
  if (includeUsage) {
    reqBody.stream_options = { include_usage: true };
  }
  if (jsonMode) {
    reqBody.response_format = { type: 'json_object' };
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...extraHeaders
    },
    body: JSON.stringify(reqBody)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`API 오류 (${response.status}): ${errText.slice(0, 300)}`);
  }

  for await (const dataStr of parseSseStream(response.body)) {
    if (!dataStr || dataStr === '[DONE]') continue;
    try {
      const json = JSON.parse(dataStr);
      const delta = json.choices?.[0]?.delta?.content;
      if (delta) writeSse(res, 'chunk', { text: delta });
      if (json.usage) {
        const inputTokens = json.usage.prompt_tokens ?? null;
        const outputTokens = json.usage.completion_tokens ?? null;
        const totalTokens = json.usage.total_tokens ?? (
          inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null
        );
        writeSse(res, 'usage', { inputTokens, outputTokens, totalTokens });
      }
    } catch {
      // ignore partial/keepalive line
    }
  }
}

async function streamAnthropic({ apiKey, model, userPrompt, systemPrompt = SYSTEM_PROMPT, maxTokens = 16384, res }) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      stream: true,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }]
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Anthropic API 오류 (${response.status}): ${errText.slice(0, 300)}`);
  }

  let anthropicInputTokens = null;

  for await (const dataStr of parseSseStream(response.body)) {
    if (!dataStr) continue;
    try {
      const json = JSON.parse(dataStr);
      if (json.type === 'message_start' && json.message?.usage) {
        anthropicInputTokens = json.message.usage.input_tokens ?? null;
        writeSse(res, 'usage', {
          inputTokens: anthropicInputTokens,
          outputTokens: null,
          totalTokens: null
        });
      } else if (json.type === 'content_block_delta' && json.delta?.text) {
        writeSse(res, 'chunk', { text: json.delta.text });
      } else if (json.type === 'message_delta' && json.usage) {
        const outputTokens = json.usage.output_tokens ?? null;
        writeSse(res, 'usage', {
          inputTokens: anthropicInputTokens,
          outputTokens: outputTokens && outputTokens > 0 ? outputTokens : null,
          totalTokens: anthropicInputTokens !== null && outputTokens && outputTokens > 0
            ? anthropicInputTokens + outputTokens
            : null
        });
      }
    } catch {
      // ignore non-JSON SSE lines
    }
  }
}

async function streamGemini({ apiKey, model, userPrompt, systemPrompt = SYSTEM_PROMPT, jsonMode = true, res }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }]
      },
      contents: [
        { role: 'user', parts: [{ text: userPrompt }] }
      ],
      generationConfig: jsonMode ? { responseMimeType: 'application/json' } : {}
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini API 오류 (${response.status}): ${errText.slice(0, 300)}`);
  }

  for await (const dataStr of parseSseStream(response.body)) {
    if (!dataStr) continue;
    try {
      const json = JSON.parse(dataStr);
      const parts = json.candidates?.[0]?.content?.parts || [];
      for (const p of parts) {
        if (p.text) writeSse(res, 'chunk', { text: p.text });
      }
      if (json.usageMetadata) {
        const inputTokens = json.usageMetadata.promptTokenCount ?? null;
        const outputTokens = json.usageMetadata.candidatesTokenCount ?? null;
        const totalTokens = json.usageMetadata.totalTokenCount ?? (
          inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null
        );
        writeSse(res, 'usage', { inputTokens, outputTokens, totalTokens });
      }
    } catch {
      // ignore
    }
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    return;
  }

  let payload;
  try {
    payload = await readBody(req);
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: '잘못된 JSON 요청 본문입니다.' }));
    return;
  }

  const { provider, model, apiKey, customEndpoint } = payload || {};
  if (!provider || !model || !apiKey) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'provider, model, apiKey가 필요합니다.' }));
    return;
  }

  let customUrl = null;
  if (provider === 'custom') {
    try {
      customUrl = validateEndpointUrl(customEndpoint);
      if (!/\/chat\/completions\/?$/.test(customUrl)) {
        customUrl = customUrl.replace(/\/+$/, '') + '/chat/completions';
      }
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
      return;
    }
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive'
  });

  const isExplain = payload.mode === 'explain';
  const isTour = payload.mode === 'tour';
  const userPrompt = isExplain ? buildExplainPrompt(payload) : isTour ? buildTourPrompt(payload) : buildUserPrompt(payload);
  const systemPrompt = isExplain ? EXPLAIN_SYSTEM_PROMPT : isTour ? TOUR_SYSTEM_PROMPT : SYSTEM_PROMPT;
  const jsonMode = !isExplain;

  try {
    if (provider === 'openai') {
      await streamOpenAiCompatible({
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey,
        model,
        userPrompt,
        systemPrompt,
        includeUsage: true,
        jsonMode,
        res
      });
    } else if (provider === 'groq') {
      await streamOpenAiCompatible({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey,
        model,
        userPrompt,
        systemPrompt,
        includeUsage: true,
        jsonMode,
        res
      });
    } else if (provider === 'openrouter') {
      await streamOpenAiCompatible({
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey,
        model,
        userPrompt,
        systemPrompt,
        includeUsage: true,
        jsonMode: false,
        extraHeaders: {
          'HTTP-Referer': 'https://diagram-tool-rho.vercel.app',
          'X-Title': 'DiagramTool'
        },
        res
      });
    } else if (provider === 'custom') {
      await streamOpenAiCompatible({
        endpoint: customUrl,
        apiKey,
        model,
        userPrompt,
        systemPrompt,
        includeUsage: false,
        res
      });
    } else if (provider === 'anthropic') {
      await streamAnthropic({ apiKey, model, userPrompt, systemPrompt, maxTokens: isExplain ? 1024 : isTour ? 8192 : 16384, res });
    } else if (provider === 'gemini') {
      await streamGemini({ apiKey, model, userPrompt, systemPrompt, jsonMode, res });
    } else {
      throw new Error(`지원하지 않는 provider입니다: ${provider}`);
    }

    writeSse(res, 'done', { ok: true });
  } catch (err) {
    writeSse(res, 'error', { message: err.message || 'AI 생성 중 오류가 발생했습니다.' });
  } finally {
    res.end();
  }
}
