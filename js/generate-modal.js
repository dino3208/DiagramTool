import {
  supportsDirectoryPicker,
  scanFromDirectoryPicker,
  scanFromFileList,
  buildStaticArchitecture,
  buildAiContext,
  attachCodeSnippets,
  attachCodeIndex,
  computeIncrementalDiff,
  buildUpdateContext,
  applyArchitecturePatch
} from './project-scanner.js';
import { validateArchitecture } from './shared/validator.js';
import { getProjectKey, saveFolderHandle } from './folder-store.js';

/**
 * Model tiers in strict priority order:
 * 1. High-performance Paid
 * 2. Cost-effective / Fast Paid
 * 3. Free Cloud API
 * 4. Custom OpenAI-compatible
 * 5. No AI (Browser-only static analysis)
 */
export const MODEL_TIERS = [
  {
    tierId: 'manual',
    tierTitle: '1. 구독 AI 웹 · 데스크탑 앱 (API 키 없음)',
    badgeClass: 'manual',
    badgeText: '과금 0원',
    options: [
      { id: 'manual:web', provider: 'manual', model: 'web-chat', name: 'Claude · Codex · Antigravity · ChatGPT 직접 사용', desc: '프롬프트/지시서 복사 → 데스크탑·웹 앱 실행 → JSON 붙여넣기' }
    ]
  },
  {
    tierId: 'paid-pro',
    tierTitle: '2. 고성능 유료',
    badgeClass: 'paid-pro',
    badgeText: '유료 · 고성능',
    options: [
      { id: 'anthropic:claude-opus-5-5', provider: 'anthropic', model: 'claude-opus-5-5', name: 'Claude Opus 5.5', desc: 'Anthropic · 최상위 아키텍처 추론', isSlowReasoning: true },
      { id: 'anthropic:claude-sonnet-5-5', provider: 'anthropic', model: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', desc: 'Anthropic · 균형 잡힌 코드 분석', isSlowReasoning: true },
      { id: 'openai:gpt-6.2-astra', provider: 'openai', model: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', desc: 'OpenAI · 복합 구조·코딩 플래그십', isSlowReasoning: true },
      { id: 'gemini:gemini-4-carbon', provider: 'gemini', model: 'gemini-4-carbon', name: 'Gemini 4 Carbon', desc: 'Google · 최상위 추론 플래그십', isSlowReasoning: true },
      { id: 'gemini:gemini-4-neon', provider: 'gemini', model: 'gemini-4-neon', name: 'Gemini 4 Neon', desc: 'Google · 고성능 SW 엔지니어링·균형', isSlowReasoning: true },
      { id: 'openrouter:auto', provider: 'openrouter', model: 'openrouter/auto', name: 'OpenRouter Auto (원클릭)', desc: '계정 1개로 최적 유료 모델 자동 라우팅' }
    ]
  },
  {
    tierId: 'paid-fast',
    tierTitle: '3. 가성비·고속 유료',
    badgeClass: 'paid-fast',
    badgeText: '유료 · 고속',
    options: [
      { id: 'openai:gpt-6.2-sol', provider: 'openai', model: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', desc: 'OpenAI · 균형형 프로덕션 모델' },
      { id: 'openai:gpt-6-luna', provider: 'openai', model: 'gpt-6-luna', name: 'GPT-6 Luna', desc: 'OpenAI · 저비용·고속 JSON 생성' },
      { id: 'anthropic:claude-haiku-5-5', provider: 'anthropic', model: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', desc: 'Anthropic · 초고속·가성비' },
      { id: 'gemini:gemini-4-hydrogen', provider: 'gemini', model: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', desc: 'Google · 고속 코딩·에이전트' },
      { id: 'gemini:gemini-3.5-flash-lite-paid', provider: 'gemini', model: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', desc: 'Google · 초저비용 JSON 생성' }
    ]
  },
  {
    tierId: 'free',
    tierTitle: '4. 무료 클라우드 API',
    badgeClass: 'free',
    badgeText: '무료 티어',
    options: [
      { id: 'gemini:gemini-3.5-flash-lite-free', provider: 'gemini', model: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite (무료 티어)', desc: 'Google AI Studio 무료 키 사용', isFree: true },
      { id: 'groq:qwen3.8-27b', provider: 'groq', model: 'qwen/qwen3.8-27b', name: 'Groq Qwen 3.8 27B (무료)', desc: 'Groq Console 초고속 무료 티어', isFree: true },
      { id: 'openrouter:free', provider: 'openrouter', model: 'openrouter/free', name: 'OpenRouter Free (원클릭)', desc: 'OpenRouter 원클릭 로그인 · 무료 모델 라우터', isFree: true }
    ]
  },
  {
    tierId: 'custom',
    tierTitle: '5. 직접 입력 (Custom)',
    badgeClass: 'custom',
    badgeText: 'OpenAI 호환',
    options: [
      { id: 'custom:endpoint', provider: 'custom', model: '', name: '직접 입력 (Custom Endpoint)', desc: '모델명 및 OpenAI 호환 URL 지정' }
    ]
  },
  {
    tierId: 'noai',
    tierTitle: '6. AI 미사용 (로컬 정적 분석)',
    badgeClass: 'noai',
    badgeText: '오프라인',
    options: [
      { id: 'none:static', provider: 'none', model: 'static', name: 'AI 미사용 (정적 스캔)', desc: '브라우저 내 스캔만 실행 · 외부 전송 없음' }
    ]
  }
];

const KEY_PREFIX = 'diagramtool_byok_';
const CUSTOM_CFG_KEY = 'diagramtool_custom_cfg';
const LAST_PREF_KEY = 'diagramtool_last_pref';
const OR_VERIFIER_KEY = 'diagramtool_or_pkce_verifier';
const OR_OPTION_KEY = 'diagramtool_or_pkce_option';

const PRESET_LABELS = {
  'cpp-unreal': '언리얼 C++',
  'csharp-unity': '유니티 C#',
  typescript: 'TypeScript / JS',
  python: 'Python',
  go: 'Go',
  rust: 'Rust',
  generic: '일반 코드베이스'
};

const PROVIDER_KEY_GUIDES = {
  openrouter: {
    steps: [
      '위 <b>[OpenRouter 원클릭 연결]</b> 버튼을 클릭해 Google 또는 GitHub 계정으로 로그인·승인합니다.',
      '승인 완료 후 돌아오면 API 키가 자동으로 발급·저장되어 복붙이 필요 없습니다.',
      '무료 모델(<code>openrouter/free</code>)은 충전 없이 바로 쓸 수 있고, 유료 모델은 OpenRouter 크레딧 충전 후 호출 모델 ID만 바꿔 쓰면 됩니다.'
    ]
  },
  gemini: {
    steps: [
      '<a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio API Keys</a>에 Google 계정으로 로그인합니다.',
      '<b>Create API key</b> 버튼을 눌러 새 키(<code>AIza...</code>)를 발급받아 복사합니다.',
      '위 BYOK API Key 입력칸에 붙여넣습니다. (무료 티어로 바로 생성 가능)'
    ]
  },
  groq: {
    steps: [
      '<a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer">Groq Console API Keys</a>에 로그인합니다.',
      '<b>Create API Key</b>를 눌러 <code>gsk_...</code> 키를 생성·복사합니다.',
      '위 BYOK API Key 입력칸에 붙여넣고 생성합니다. (초고속 무료 티어 제공)'
    ]
  },
  anthropic: {
    steps: [
      '<a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer">Anthropic Console → API Keys</a>에 로그인합니다.',
      'Billing에서 크레딧을 충전한 뒤 <b>Create Key</b>로 <code>sk-ant-...</code> 키를 복사합니다.',
      '위 입력칸에 붙여넣습니다. <i>(참고: Claude Pro 웹 구독과 API 크레딧은 별도입니다. 구독만 있다면 1번 구독 AI 웹·데스크탑 모드를 쓰세요!)</i>'
    ]
  },
  openai: {
    steps: [
      '<a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">OpenAI Platform → API Keys</a>에 로그인합니다.',
      'Billing 크레딧 확인 후 <b>Create new secret key</b>로 <code>sk-...</code> 키를 발급받아 복사합니다.',
      '위 입력칸에 붙여넣습니다. <i>(참고: ChatGPT Plus 웹 구독만 있다면 1번 구독 AI 웹·데스크탑 모드로 과금 없이 이용 가능합니다.)</i>'
    ]
  },
  custom: {
    steps: [
      '사용할 OpenAI 호환 API(OpenRouter, Together, 로컬 Ollama/vLLM 등)의 Base URL과 모델 ID를 입력합니다.',
      '예: 로컬 Ollama는 <code>http://localhost:11434/v1</code>, 키는 임의 문자열(예: <code>ollama</code>) 입력 후 테스트할 수 있습니다.'
    ]
  }
};

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createPkcePair() {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const verifier = toBase64Url(randomBytes);
  const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = toBase64Url(new Uint8Array(hashBuf));
  return { verifier, challenge };
}

export function buildDesktopAgentPrompt({ projectTitle, focusHint, isUpdate = false } = {}) {
  if (isUpdate) {
    const lines = [
      '기존 `architecture.json`을 기준으로, 현재 프로젝트에서 **추가·수정·삭제된 소스 파일과 기획 변경사항만** 반영해 부분 갱신용 **JSON 패치 객체**만 출력해 주세요.',
      '(변경되지 않은 기존 뷰·노드·심볼은 그대로 유지되므로 반복 출력하지 마세요!)',
      ''
    ];
    if (projectTitle) lines.push(`- 제목: ${projectTitle}`);
    if (focusHint) lines.push(`- 갱신 힌트: ${focusHint}`);
    lines.push(
      '### 패치 JSON 형식 (변경된 항목만 포함)',
      '```json',
      '{',
      '  "meta": { "revision": "갱신된 리비전" },',
      '  "views": [ /* mermaidCode가 바뀐 뷰 또는 새 뷰만 전체 mermaidCode 포함 */ ],',
      '  "nodes": { "NEW_OR_UPDATED_ID": { "title": "...", "ownerIds": ["..."], "summary": "...", "sections": [...] } },',
      '  "symbols": { "NewOrUpdatedSym": { "kind": "...", "ownerIds": ["..."], "file": "경로:줄", "sig": "...", "how": ["..."], "related": [...] } },',
      '  "removeNodes": ["삭제할_노드ID"],',
      '  "removeSymbols": ["삭제할_심볼키"]',
      '}',
      '```',
      '- 새 Mermaid 노드 ID는 반드시 `nodes`에 1:1 정의하고, 라벨은 `<br/>` 2줄 이상 + `:::ownerId` 규칙을 지켜주세요.',
      '- `owners`는 가능하면 기존 `owners`의 `id`를 그대로 재사용하고, 완전히 새로운 도메인이 추가된 경우에만 새 owner를 만드세요(동의어·약어 중복 금지).'
    );
    return lines.join('\n');
  }

  const lines = [
    '현재 열려 있는 프로젝트 코드베이스(및 docs/ 기획·설계 문서가 있다면 함께)를 직접 읽고 분석해서 DiagramTool 뷰어용 `architecture.json` 파일을 생성해 주세요.',
    '(파일로 저장하거나, JSON 전체를 코드 블록으로 출력해 주세요.)',
    ''
  ];
  if (projectTitle) lines.push(`- 희망 제목: ${projectTitle}`);
  if (focusHint) lines.push(`- 강조할 영역/힌트: ${focusHint}`);
  lines.push(
    '### 필수 JSON 스키마 규격 (schemaVersion: "1.0")',
    '1. 최상위 키: `schemaVersion` ("1.0"), `meta`, `owners`, `syntax`, `views`, `nodes`, `symbols`',
    '2. `meta`: `{ title, subtitle, revision, exportPrefix, locale: "ko", defaultFlowMode: "chain", pendingToggle: { enabled: true, showText: "예정: 표시", hideText: "예정: 숨김" } }`',
    '3. `owners`: 2~6개 도메인/담당자 (`{ id, label, shortLabel, isPending, colors: { fill, stroke, text, borderLabel, badgeText, dashed } }`, 다크 테마 #RRGGBB 색상). 모든 owner는 **서로 완전히 배타적**이어야 하며 같은 도메인을 영어 약어와 풀네임·한글 번역으로 중복 생성하지 마세요(예: `GAS`와 `게임플레이 어빌리티 시스템`, `UI`와 `UMG`/`사용자 인터페이스`, `Net`과 `네트워크`, `AI`와 `인공지능`은 하나로 통합). 기획서상 예정/미구현 모듈은 `isPending: true`, `dashed: true` owner로 분리.',
    '4. `syntax`: `{ preset: "<cpp-unreal|csharp-unity|typescript|python|go|rust|generic>", showLegend: true, rules: { ... } }`',
    '5. `views`: 2~4개 탭 (`overview` + 핵심 흐름 탭). 각 항목 `{ id, tabLabel, filename, mermaidCode: string[] }`',
    '   - Mermaid 규칙: `flowchart LR` 시작, 뷰당 6~12노드, 모든 노드 라벨은 반드시 `<br/>`로 **2줄 이상**(`"제목<br/>요약1<br/>요약2"` — 1줄이 상단 테두리 제목이 됨), 끝에 `:::ownerId` 부착, 라벨 내부 큰따옴표 `"` 금지(JSON 문자열 이스케이프 주의), 엣지는 `-->`, `<-->`, `-.->`, `<-.->`만 사용.',
    '6. `nodes`: 모든 뷰의 Mermaid 노드 ID와 **1:1 일치**하는 키 필수. `{ title, ownerIds, meta, path, summary, sections: [{ title, items }] }`, `items` 안 심볼은 백틱(`` `Symbol` ``)으로 감싸기. 다른 탭 재사용 노드는 `{ extends: "원본ID" }` 사용.',
    '7. `symbols`: 핵심 경계 클래스·인터페이스·함수·이벤트 15~30개 (`{ kind, ownerIds, file: "실제경로:줄번호", sig, how: ["..."], related: ["..."] }`). 실제 파일을 읽고 확인한 심볼과 정확한 `파일:줄번호`만 기록해 주세요.'
  );
  return lines.join('\n');
}

export function buildManualWebPrompt({ context, referenceDocs, projectTitle, focusHint, isUpdate = false }) {
  if (isUpdate) {
    const blocks = [
      'INCREMENTAL UPDATE MODE: Do NOT regenerate untouched items. Output ONLY a compact JSON PATCH object with ONLY changed/added/removed entries:',
      '{ "meta"?: { "revision": "..." }, "owners"?: [...], "views"?: [/* only modified/new views with full mermaidCode */], "nodes"?: { "ID": {...} }, "symbols"?: { "Sym": {...} }, "removeNodes"?: [...], "removeSymbols"?: [...] }',
      'Every new Mermaid node ID must exist in "nodes", every node label must have >= 2 lines separated by <br/> and end with :::ownerId. Reuse existing owner IDs whenever possible and only add a new owner for a genuinely new domain (no synonym/abbreviation duplicates).'
    ];
    if (projectTitle) blocks.push(`Title: ${projectTitle}`);
    if (focusHint) blocks.push(`Update Focus: ${focusHint}`);
    if (referenceDocs) blocks.push('', '=== REFERENCE DOCUMENTS / SPECS ===', referenceDocs);
    if (context) blocks.push('', '=== BASELINE SKELETON & CHANGED FILES DIFF ===', context);
    blocks.push('', 'Return ONLY the compact JSON patch object.');
    return blocks.join('\n');
  }

  const rules = [
    'You are an expert software architect. Output ONLY a single valid JSON object conforming to DiagramTool architecture.schema.json (schemaVersion "1.0"). No markdown explanations outside the JSON.',
    'Required top-level keys: "schemaVersion": "1.0", "meta", "owners", "syntax", "views", "nodes", "symbols".',
    '- "owners": 2~6 mutually exclusive items ({ id, label, shortLabel, isPending, colors: { fill, stroke, text, borderLabel, badgeText, dashed } }). Use dark-theme #RRGGBB colors. NEVER duplicate the same domain with an English abbreviation vs full name/Korean translation (e.g. GAS vs 게임플레이 어빌리티 시스템, UI vs UMG/인터페이스, Net vs 네트워크, AI vs 인공지능).',
    '- "views": 2~3 views ("overview" + key flow tabs). Each view has { id, tabLabel, filename, mermaidCode: string[] }.',
    '  * Mermaid rules: start with "flowchart LR", 6~10 nodes per view, EVERY node label MUST have >= 2 lines separated by <br/> (line 1 becomes top border title), end node with :::ownerId, escape inner double quotes as \\", use only -->, <-->, -.->, <-.-> edges.',
    '- "nodes": EVERY Mermaid node ID across ALL views MUST have a matching key in "nodes" (1:1). Use { title, ownerIds, meta, path, summary, sections: [{ title, items }] } (wrap symbols in backticks `Symbol`). Use { extends: "ORIG_ID" } for shared nodes.',
    '- "symbols": 12~18 key boundary symbols ({ kind, ownerIds, file, sig, how: [...], related: [...] }).'
  ];

  const blocks = [rules.join('\n')];
  if (projectTitle) blocks.push(`Preferred Title: ${projectTitle}`);
  if (focusHint) blocks.push(`Focus / Team Hint: ${focusHint}`);
  if (referenceDocs) {
    blocks.push('', '=== REFERENCE DOCUMENTS / SPECS ===', referenceDocs);
  }
  if (context) {
    blocks.push('', '=== CODEBASE SUMMARY ===', context);
  }
  blocks.push('', 'Return ONLY the valid JSON object.');
  return blocks.join('\n');
}

/**
 * Last API model + key the user chose in the generator (browser storage only).
 * Returns null when no usable BYOK setup exists.
 */
export function getSavedAiConfig() {
  try {
    const pref = JSON.parse(window.localStorage.getItem(LAST_PREF_KEY) || '{}');
    let opt = null;
    for (const tier of MODEL_TIERS) {
      opt = tier.options.find((o) => o.id === pref.apiOptionId) || null;
      if (opt) break;
    }
    if (!opt || opt.provider === 'none' || opt.provider === 'manual') return null;
    const keyName = KEY_PREFIX + opt.provider;
    const apiKey = window.sessionStorage.getItem(keyName) || window.localStorage.getItem(keyName) || '';
    if (!apiKey) return null;
    let model = opt.model;
    let customEndpoint;
    if (opt.provider === 'custom') {
      const cfg = JSON.parse(window.localStorage.getItem(CUSTOM_CFG_KEY) || '{}');
      model = cfg.model || '';
      customEndpoint = cfg.url || '';
      if (!model || !customEndpoint) return null;
    }
    return { provider: opt.provider, model, apiKey, customEndpoint, label: opt.name };
  } catch {
    return null;
  }
}

export function estimateTokens(text) {
  const str = String(text || '');
  if (!str) return 0;
  let cjk = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if ((code >= 0xac00 && code <= 0xd7a3) || (code >= 0x3000 && code <= 0x9fff)) {
      cjk++;
    }
  }
  const other = str.length - cjk;
  return Math.max(1, Math.round(cjk * 0.75 + other / 3.8));
}

function repairCommonJsonGlitches(jsonText) {
  // 1) Remove trailing commas before } or ] (preserving newlines/indentation)
  let fixed = jsonText.replace(/,(\s*[}\]])/g, '$1');

  // 2) Escape unescaped inner double quotes inside single-line JSON string array items
  //    (common in Mermaid lines like "    A["Title<br/>Body"]:::core", or "    A -->|"label"| B")
  const lines = fixed.split(/\r?\n/);
  const repairedLines = lines.map((line) => {
    const m = line.match(/^(\s*)"(.*)"(\s*,?\s*)$/);
    if (!m) return line;
    const [, indent, inner, tail] = m;
    // Skip key-value lines like `"key": "value"`
    if (/^[^"]*"\s*:/.test(inner)) return line;
    // Escape any unescaped `"` inside inner
    const safeInner = inner.replace(/(?<!\\)"/g, '\\"');
    return `${indent}"${safeInner}"${tail}`;
  });
  fixed = repairedLines.join('\n');

  // 3) Escape unescaped inner double quotes in `"key": "value"` lines
  fixed = fixed.split(/\r?\n/).map((line) => {
    const kv = line.match(/^(\s*"[A-Za-z0-9_$]+"?\s*:\s*)"(.*)"(\s*,?\s*)$/);
    if (!kv) return line;
    const [, prefix, inner, tail] = kv;
    const safeInner = inner.replace(/(?<!\\)"/g, '\\"');
    return `${prefix}"${safeInner}"${tail}`;
  }).join('\n');

  return fixed;
}

function repairByParseErrorPosition(jsonText, maxFixes = 25) {
  let text = jsonText;
  let lastPos = -1;

  for (let step = 0; step < maxFixes; step++) {
    try {
      return JSON.parse(text);
    } catch (err) {
      const msg = err?.message || '';
      const posMatch = msg.match(/position\s+(\d+)/i);
      if (!posMatch) break;
      const pos = parseInt(posMatch[1], 10);
      if (pos <= lastPos) break;
      lastPos = pos;

      // Find nearest unescaped `"` at or just before `pos` (handles minified & multiline JSON)
      let quoteIdx = -1;
      for (let i = Math.min(pos, text.length - 1); i >= Math.max(0, pos - 24); i--) {
        if (text[i] === '"' && text[i - 1] !== '\\') {
          quoteIdx = i;
          break;
        }
      }
      if (quoteIdx < 0) break;

      const candidate = text.slice(0, quoteIdx) + '\\"' + text.slice(quoteIdx + 1);
      // Verify the edit either parses or advances the error position
      try {
        return JSON.parse(candidate);
      } catch (nextErr) {
        const nextMatch = (nextErr?.message || '').match(/position\s+(\d+)/i);
        const nextPos = nextMatch ? parseInt(nextMatch[1], 10) : -1;
        if (nextPos > pos) {
          text = candidate;
          continue;
        }
        break;
      }
    }
  }
  return null;
}

function buildParseErrorContext(text, err) {
  const msg = err?.message || 'JSON syntax error';
  const posMatch = msg.match(/position\s+(\d+)/i);
  if (!posMatch) return msg;
  const pos = parseInt(posMatch[1], 10);
  const start = Math.max(0, pos - 140);
  const end = Math.min(text.length, pos + 140);
  const before = text.slice(start, pos).replace(/\r?\n/g, '\\n');
  const after = text.slice(pos, end).replace(/\r?\n/g, '\\n');
  return `${msg}\n>>> ERROR CONTEXT: ...${before} <<<ERROR>>> ${after}...`;
}

export function extractJsonObject(rawText) {
  let text = String(rawText || '').trim();
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch) text = fenceMatch[1].trim();
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    text = text.slice(firstBrace, lastBrace + 1);
  }
  try {
    return JSON.parse(text);
  } catch (firstErr) {
    const glitchFixed = repairCommonJsonGlitches(text);
    try {
      return JSON.parse(glitchFixed);
    } catch {
      const posFixed = repairByParseErrorPosition(glitchFixed);
      if (posFixed) return posFixed;
      throw new Error(buildParseErrorContext(text, firstErr));
    }
  }
}

export class GenerateModalController {
  constructor({ onGenerated }) {
    this.onGenerated = onGenerated;
    this.scanResult = null;
    this.aiContext = '';
    this.updateContext = '';
    this.incrementalDiff = null;
    this.genMode = 'new'; // 'new' | 'update'
    this.baseJson = null;
    this.referenceDocs = []; // [{ name, content, tokens }]
    this.selectedDetectedDocPaths = new Set();
    const staticOpt = MODEL_TIERS.find((t) => t.tierId === 'noai')?.options[0] || MODEL_TIERS[0].options[0];
    const defaultApiOpt = MODEL_TIERS.find((t) => t.tierId === 'paid-fast')?.options[0] || MODEL_TIERS[1]?.options[0] || staticOpt;
    this.method = 'static'; // 'static' | 'manual' | 'api'
    this.wizardStep = 1; // 1 | 2 | 3
    this.manualSubTab = 'agent'; // 'agent' | 'web'
    this.lastApiOption = defaultApiOpt;
    this.selectedOption = staticOpt;
    this.apiSettingsExpanded = false;
    this.pendingAutoRunStatic = false;
    this.isRunning = false;
    this.abortController = null;
    this.lastJson = null;
    this.lastManualErrors = [];
    this.toastTimer = null;

    this.els = {
      modal: document.getElementById('generateModal'),
      wizardStepIndicator: document.getElementById('wizardStepIndicator'),
      btnWizardPrev: document.getElementById('btnWizardPrev'),
      wizardStep1: document.getElementById('wizardStep1'),
      wizardStep2: document.getElementById('wizardStep2'),
      wizardStep3: document.getElementById('wizardStep3'),
      wizardCliCardLabel: document.getElementById('wizardCliCardLabel'),
      wizardCliCmd: document.getElementById('wizardCliCmd'),
      wizardCliHint: document.getElementById('wizardCliHint'),
      btnCopyCliCmd: document.getElementById('btnCopyCliCmd'),
      btnWizardToStep3: document.getElementById('btnWizardToStep3'),
      wizardInvokePhrase: document.getElementById('wizardInvokePhrase'),
      btnCopyInvokePhrase: document.getElementById('btnCopyInvokePhrase'),
      genModeBar: document.getElementById('studioGenModeBar'),
      methodCardGroup: document.getElementById('methodCardGroup'),
      quickSourceBar: document.getElementById('quickSourceBar'),
      btnModalOpenGithub: document.getElementById('btnModalOpenGithub'),
      btnModalOpenJson: document.getElementById('btnModalOpenJson'),
      sourceDetectSummary: document.getElementById('sourceDetectSummary'),
      btnInstantStaticRun: document.getElementById('btnInstantStaticRun'),
      apiMethodPanel: document.getElementById('apiMethodPanel'),
      savedApiSummaryCard: document.getElementById('savedApiSummaryCard'),
      savedApiSummaryText: document.getElementById('savedApiSummaryText'),
      btnToggleApiSettings: document.getElementById('btnToggleApiSettings'),
      apiFullSettingsWrap: document.getElementById('apiFullSettingsWrap'),
      updateBaseBox: document.getElementById('updateBaseBox'),
      updateBaseStatus: document.getElementById('updateBaseStatus'),
      updateDiffSummary: document.getElementById('updateDiffSummary'),
      btnPickBaseJson: document.getElementById('btnPickBaseJson'),
      baseJsonInput: document.getElementById('baseJsonInput'),
      btnClose: document.getElementById('btnCloseStudio'),
      btnCancel: document.getElementById('btnCancelStudio'),
      btnPickFolder: document.getElementById('btnPickFolder'),
      dirPickerFallback: document.getElementById('dirPickerFallback'),
      folderStatus: document.getElementById('folderScanStatus'),
      folderMeta: document.getElementById('folderScanMeta'),
      detectedDocsBox: document.getElementById('detectedDocsBox'),
      detectedDocsTitle: document.getElementById('detectedDocsTitle'),
      detectedDocsList: document.getElementById('detectedDocsList'),
      btnSelectAllDetected: document.getElementById('btnSelectAllDetected'),
      btnClearAllDetected: document.getElementById('btnClearAllDetected'),
      btnPickDocs: document.getElementById('btnPickDocs'),
      btnClearDocs: document.getElementById('btnClearDocs'),
      docFileInput: document.getElementById('docFileInput'),
      docsStatus: document.getElementById('docsScanStatus'),
      docChipsList: document.getElementById('docChipsList'),
      modelTierList: document.getElementById('modelTierList'),
      customBox: document.getElementById('customEndpointBox'),
      customModelInput: document.getElementById('customModelInput'),
      customUrlInput: document.getElementById('customUrlInput'),
      openRouterConnectBox: document.getElementById('openRouterConnectBox'),
      orStatusBadge: document.getElementById('orStatusBadge'),
      orStatusDesc: document.getElementById('orStatusDesc'),
      btnConnectOpenRouter: document.getElementById('btnConnectOpenRouter'),
      btnDisconnectOpenRouter: document.getElementById('btnDisconnectOpenRouter'),
      manualPromptBox: document.getElementById('manualPromptBox'),
      manualSubTabBar: document.getElementById('manualSubTabBar'),
      manualPaneAgent: document.getElementById('manualPaneAgent'),
      manualPaneWeb: document.getElementById('manualPaneWeb'),
      btnCopyManualPrompt: document.getElementById('btnCopyManualPrompt'),
      btnCopyDesktopPrompt: document.getElementById('btnCopyDesktopPrompt'),
      btnCopyRepairPrompt: document.getElementById('btnCopyRepairPrompt'),
      btnCopySkillMd: document.getElementById('btnCopySkillMd'),
      btnDownloadSkillMd: document.getElementById('btnDownloadSkillMd'),
      btnDownloadSchemaSummary: document.getElementById('btnDownloadSchemaSummary'),
      manualJsonInput: document.getElementById('manualJsonInput'),
      reasoningNote: document.getElementById('reasoningNote'),
      freeKeyGuide: document.getElementById('freeKeyGuide'),
      apiKeyBox: document.getElementById('apiKeyBox'),
      apiKeyGuideBody: document.getElementById('apiKeyGuideBody'),
      quickConnectBar: document.getElementById('quickConnectBar'),
      modelOverrideField: document.getElementById('modelOverrideField'),
      modelIdOverrideInput: document.getElementById('modelIdOverrideInput'),
      apiKeyInput: document.getElementById('apiKeyInput'),
      btnClearApiKey: document.getElementById('btnClearApiKey'),
      noAiNote: document.getElementById('noAiNote'),
      projectTitleInput: document.getElementById('projectTitleInput'),
      focusHintInput: document.getElementById('focusHintInput'),
      logBox: document.getElementById('studioLogBox'),
      progressLabel: document.getElementById('studioProgressLabel'),
      charCount: document.getElementById('studioCharCount'),
      btnCancelGenerate: document.getElementById('btnCancelGenerate'),
      btnCopyLog: document.getElementById('btnCopyLog'),
      logPre: document.getElementById('studioLogPre'),
      btnDownloadJson: document.getElementById('btnDownloadJson'),
      btnRun: document.getElementById('btnRunGenerate'),
      studioToast: document.getElementById('studioToast')
    };

    this._loadLastPreference();
    this._renderModelList();
    this._loadCustomConfig();
    this._syncModelPanels();
    this._setWizardStep(1);
    this._bindEvents();
    this._handleOpenRouterCallback();
  }

  _setWizardStep(step) {
    const s = step === 3 ? 3 : (step === 2 ? 2 : 1);
    this.wizardStep = s;
    if (this.els.wizardStep1) this.els.wizardStep1.hidden = s !== 1;
    if (this.els.wizardStep2) this.els.wizardStep2.hidden = s !== 2;
    if (this.els.wizardStep3) this.els.wizardStep3.hidden = s !== 3;
    if (this.els.btnWizardPrev) this.els.btnWizardPrev.hidden = s === 1;

    if (this.els.wizardStepIndicator) {
      this.els.wizardStepIndicator.querySelectorAll('.studio-wstep').forEach((el) => {
        const n = Number(el.dataset.wstep || '0');
        el.classList.toggle('active', n === s);
        el.classList.toggle('done', n < s);
      });
    }
    this._syncRunButton();
  }

  _loadLastPreference() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(LAST_PREF_KEY) || '{}');
      if (saved.apiOptionId) {
        for (const tier of MODEL_TIERS) {
          const found = tier.options.find((o) => o.id === saved.apiOptionId);
          if (found && found.provider !== 'none' && found.provider !== 'manual') {
            this.lastApiOption = found;
            break;
          }
        }
      }
      // If user already has a saved API key for their last API provider, keep it ready for 1-click reuse
      if (this.lastApiOption && this._loadStoredKey(this.lastApiOption.provider)) {
        this.apiSettingsExpanded = false;
      }
    } catch {
      // ignore
    }
  }

  _saveLastPreference() {
    try {
      window.localStorage.setItem(LAST_PREF_KEY, JSON.stringify({
        method: this.method,
        apiOptionId: this.lastApiOption?.id || ''
      }));
    } catch {
      // ignore
    }
  }

  _getStorageMode() {
    const checked = document.querySelector('input[name="keyStorageMode"]:checked');
    return checked?.value === 'local' ? 'local' : 'session';
  }

  _getStorage() {
    return this._getStorageMode() === 'local' ? window.localStorage : window.sessionStorage;
  }

  _loadStoredKey(provider) {
    if (!provider || provider === 'none') return '';
    const keyName = KEY_PREFIX + provider;
    return window.sessionStorage.getItem(keyName)
      || window.localStorage.getItem(keyName)
      || '';
  }

  _saveStoredKey(provider, val) {
    if (!provider || provider === 'none') return;
    const keyName = KEY_PREFIX + provider;
    window.sessionStorage.removeItem(keyName);
    window.localStorage.removeItem(keyName);
    if (val) {
      this._getStorage().setItem(keyName, val);
    }
  }

  _loadCustomConfig() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(CUSTOM_CFG_KEY) || '{}');
      if (saved.model) this.els.customModelInput.value = saved.model;
      if (saved.url) this.els.customUrlInput.value = saved.url;
    } catch {
      // ignore
    }
  }

  _saveCustomConfig() {
    try {
      window.localStorage.setItem(CUSTOM_CFG_KEY, JSON.stringify({
        model: this.els.customModelInput.value.trim(),
        url: this.els.customUrlInput.value.trim()
      }));
    } catch {
      // ignore
    }
  }

  _renderModelList() {
    this.els.modelTierList.innerHTML = '';

    for (const tier of MODEL_TIERS) {
      if (tier.tierId === 'manual' || tier.tierId === 'noai') continue;
      const group = document.createElement('div');
      group.className = 'studio-tier-group';

      const header = document.createElement('div');
      header.className = 'studio-tier-label';
      header.innerHTML = `<span>${tier.tierTitle}</span><span class="studio-tier-badge ${tier.badgeClass}">${tier.badgeText}</span>`;
      group.appendChild(header);

      const optsWrap = document.createElement('div');
      optsWrap.className = 'studio-tier-options';

      for (const opt of tier.options) {
        const label = document.createElement('label');
        label.className = 'studio-model-option' + (opt.id === this.selectedOption.id ? ' selected' : '');

        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'studioModelOption';
        radio.value = opt.id;
        radio.checked = opt.id === this.selectedOption.id;
        radio.addEventListener('change', () => {
          this.method = 'api';
          this.lastApiOption = opt;
          this.selectedOption = opt;
          this._saveLastPreference();
          this.els.modelTierList.querySelectorAll('.studio-model-option').forEach((el) => el.classList.remove('selected'));
          label.classList.add('selected');
          this._syncModelPanels();
        });

        const textWrap = document.createElement('div');
        textWrap.innerHTML = `<div class="studio-model-name">${opt.name}</div><div class="studio-model-desc">${opt.desc}</div>`;

        label.appendChild(radio);
        label.appendChild(textWrap);
        optsWrap.appendChild(label);
      }

      group.appendChild(optsWrap);
      this.els.modelTierList.appendChild(group);
    }
  }

  _syncOpenRouterUI() {
    if (!this.els.openRouterConnectBox) return;
    const isOr = this.selectedOption.provider === 'openrouter';
    this.els.openRouterConnectBox.hidden = !isOr;
    if (!isOr) return;

    const hasKey = !!this._loadStoredKey('openrouter');
    if (this.els.orStatusBadge) {
      this.els.orStatusBadge.textContent = hasKey ? '✓ 연결됨' : '미연결';
      this.els.orStatusBadge.classList.toggle('connected', hasKey);
    }
    if (this.els.orStatusDesc) {
      this.els.orStatusDesc.textContent = hasKey
        ? 'OpenRouter 계정이 연결되어 있습니다. 바로 생성하거나 모델 ID를 바꿀 수 있습니다.'
        : 'OpenRouter 계정으로 원클릭 로그인하면 키 복붙 없이 자동 연결됩니다.';
    }
    if (this.els.btnConnectOpenRouter) {
      this.els.btnConnectOpenRouter.textContent = hasKey ? '계정 다시 연결' : 'OpenRouter 원클릭 연결';
    }
    if (this.els.btnDisconnectOpenRouter) {
      this.els.btnDisconnectOpenRouter.hidden = !hasKey;
    }
  }

  async _startOpenRouterOAuth() {
    try {
      const { verifier, challenge } = await createPkcePair();
      window.sessionStorage.setItem(OR_VERIFIER_KEY, verifier);
      window.sessionStorage.setItem(OR_OPTION_KEY, this.selectedOption.id);
      const callbackUrl = `${location.origin}${location.pathname}?or_callback=1`;
      const authUrl = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callbackUrl)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`;
      window.location.assign(authUrl);
    } catch (err) {
      this._appendLog(`[ERROR] OpenRouter OAuth 시작 실패: ${err.message}`);
    }
  }

  async _handleOpenRouterCallback() {
    if (typeof window === 'undefined' || !window.location?.search) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('or_callback') !== '1') return;

    const code = params.get('code');
    const error = params.get('error');
    const verifier = window.sessionStorage.getItem(OR_VERIFIER_KEY);
    const prevOptId = window.sessionStorage.getItem(OR_OPTION_KEY);

    // Clean callback params from URL immediately
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // ignore
    }
    window.sessionStorage.removeItem(OR_VERIFIER_KEY);
    window.sessionStorage.removeItem(OR_OPTION_KEY);

    // Select OpenRouter option & open modal
    for (const tier of MODEL_TIERS) {
      const found = tier.options.find((o) => o.id === prevOptId || (o.provider === 'openrouter' && !prevOptId));
      if (found) {
        this.method = 'api';
        this.lastApiOption = found;
        this.selectedOption = found;
        break;
      }
    }
    this._renderModelList();
    this._syncModelPanels();
    this.open();
    this._setWizardStep(2);

    if (error || !code || !verifier) {
      this._appendLog(`[OpenRouter] 연결이 취소되었거나 인증 코드가 없습니다${error ? `: ${error}` : '.'}`);
      return;
    }

    try {
      this._setProgress('OpenRouter 키 교환 중...');
      const res = await fetch('https://openrouter.ai/api/v1/auth/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          code_verifier: verifier,
          code_challenge_method: 'S256'
        })
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (!data.key) throw new Error('응답에 key가 없습니다.');
      this._saveStoredKey('openrouter', data.key);
      this._syncModelPanels();
      this._setProgress('OpenRouter 연결 완료');
      this._appendLog('[OpenRouter] 원클릭 계정 연결이 완료되었습니다. 프로젝트 폴더나 참고 문서를 선택해 생성하세요.');
    } catch (err) {
      this._setProgress('OpenRouter 연결 실패');
      this._appendLog(`[ERROR] OpenRouter 키 교환 실패: ${err.message}`);
    }
  }

  _setMethod(method) {
    this.method = method === 'manual' ? 'manual' : (method === 'api' ? 'api' : 'static');
    if (this.method === 'static') {
      const staticOpt = MODEL_TIERS.find((t) => t.tierId === 'noai')?.options[0];
      if (staticOpt) this.selectedOption = staticOpt;
    } else if (this.method === 'manual') {
      const manualOpt = MODEL_TIERS.find((t) => t.tierId === 'manual')?.options[0];
      if (manualOpt) this.selectedOption = manualOpt;
    } else {
      this.selectedOption = this.lastApiOption;
    }
    this._renderModelList();
    this._syncModelPanels();
  }

  _syncSavedApiSummary() {
    if (!this.els.savedApiSummaryCard || !this.els.apiFullSettingsWrap) return;
    const isApi = this.method === 'api';
    if (!isApi) {
      this.els.savedApiSummaryCard.hidden = true;
      return;
    }
    const storedKey = this._loadStoredKey(this.selectedOption.provider);
    const hasKey = !!storedKey;
    if (hasKey) {
      this.els.savedApiSummaryCard.hidden = false;
      if (this.els.savedApiSummaryText) {
        this.els.savedApiSummaryText.textContent = `${this.selectedOption.name} (API 키 저장됨)`;
      }
      this.els.apiFullSettingsWrap.hidden = !this.apiSettingsExpanded;
      if (this.els.btnToggleApiSettings) {
        this.els.btnToggleApiSettings.textContent = this.apiSettingsExpanded ? '간단히 보기' : '설정 변경';
      }
    } else {
      this.els.savedApiSummaryCard.hidden = true;
      this.els.apiFullSettingsWrap.hidden = false;
    }
  }

  _syncModelPanels() {
    const opt = this.selectedOption;
    const isCustom = opt.provider === 'custom';
    const isNoAi = opt.provider === 'none';
    const isManual = opt.provider === 'manual';
    const isApi = !isNoAi && !isManual;
    this.method = isNoAi ? 'static' : (isManual ? 'manual' : 'api');

    if (this.els.methodCardGroup) {
      this.els.methodCardGroup.querySelectorAll('.studio-method-card').forEach((card) => {
        const active = card.dataset.method === this.method;
        card.classList.toggle('active', active);
        card.setAttribute('aria-pressed', String(active));
      });
    }
    if (this.els.quickSourceBar) {
      this.els.quickSourceBar.hidden = !isApi;
    }
    if (this.els.apiMethodPanel) {
      this.els.apiMethodPanel.hidden = !isApi;
    }
    if (this.els.btnInstantStaticRun) {
      this.els.btnInstantStaticRun.textContent = this.scanResult
        ? '지금 바로 생성'
        : '폴더 선택 후 바로 생성';
    }

    this.els.customBox.hidden = !isCustom;
    if (this.els.manualPromptBox) this.els.manualPromptBox.hidden = !isManual;
    if (this.els.reasoningNote) this.els.reasoningNote.hidden = !opt.isSlowReasoning;
    this.els.freeKeyGuide.hidden = !opt.isFree || opt.provider === 'openrouter';
    this.els.apiKeyBox.hidden = isNoAi || isManual;
    this.els.noAiNote.hidden = !isNoAi;
    if (this.els.modelOverrideField) {
      this.els.modelOverrideField.hidden = isCustom || isNoAi || isManual;
    }
    if (this.els.modelIdOverrideInput && !isCustom && !isNoAi && !isManual) {
      this.els.modelIdOverrideInput.value = opt.model || '';
    }

    if (!isNoAi && !isManual) {
      this.els.apiKeyInput.value = this._loadStoredKey(opt.provider);
      if (this.els.apiKeyGuideBody) {
        const guide = PROVIDER_KEY_GUIDES[opt.provider] || PROVIDER_KEY_GUIDES.custom;
        this.els.apiKeyGuideBody.innerHTML = `<ol>${guide.steps.map((s) => `<li>${s}</li>`).join('')}</ol>`;
      }
    }
    this._syncOpenRouterUI();
    this._syncSavedApiSummary();
    this._syncRunButton();
  }

  _syncRunButton() {
    const prov = this.selectedOption.provider;
    const hideRunBtn = this.wizardStep !== 2 || (prov === 'manual' && this.manualSubTab === 'agent');
    this.els.btnRun.hidden = hideRunBtn;

    let hasInput = false;
    if (prov === 'none') {
      hasInput = !!this.scanResult;
    } else if (prov === 'manual') {
      hasInput = !!(this.els.manualJsonInput?.value || '').trim();
    } else {
      hasInput = !!this.scanResult || this.referenceDocs.length > 0;
    }
    this.els.btnRun.disabled = this.isRunning || !hasInput;
    if (prov === 'manual') {
      this.els.btnRun.textContent = this.genMode === 'update'
        ? '붙여넣은 패치 병합 · 반영'
        : '붙여넣은 JSON 검증 · 반영';
    } else if (prov === 'none') {
      this.els.btnRun.textContent = this.genMode === 'update'
        ? '코드 인덱스만 바로 갱신'
        : '바로 다이어그램 생성';
    } else {
      this.els.btnRun.textContent = this.genMode === 'update'
        ? '변경분만 AI 부분 갱신'
        : 'AI로 다이어그램 생성';
    }
    if (this.els.btnCancelGenerate) {
      this.els.btnCancelGenerate.hidden = !this.isRunning;
    }
  }

  _syncGenModeUI() {
    const isUpd = this.genMode === 'update';
    if (this.els.genModeBar) {
      this.els.genModeBar.querySelectorAll('.studio-gen-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.genmode === this.genMode);
      });
    }
    if (this.els.updateBaseBox) {
      this.els.updateBaseBox.hidden = !isUpd;
    }
    if (isUpd && !this.baseJson) {
      this.baseJson = window.__ARCH_VIEWER__?.getCurrentData?.() || null;
    }
    if (this.els.wizardCliCardLabel && this.els.wizardCliCmd && this.els.btnCopyCliCmd) {
      const termGuide = document.getElementById('wizardTerminalGuide');
      if (isUpd) {
        this.els.wizardCliCardLabel.textContent = '코딩 에이전트에서 한 마디로 증분 갱신 (권장)';
        this.els.wizardCliCmd.textContent = 'DiagramTool로 아키텍처 JSON 갱신해줘';
        this.els.btnCopyCliCmd.textContent = '문구 복사';
        if (termGuide) termGuide.hidden = true;
        if (this.els.wizardCliHint) {
          this.els.wizardCliHint.textContent = '에이전트가 변경된 파일만 분석해 기존 architecture.json을 자동 덮어씁니다.';
        }
      } else {
        this.els.wizardCliCardLabel.textContent = '터미널에서 1줄로 원스톱 설치 · 분석 · 웹 오픈';
        this.els.wizardCliCmd.textContent = 'npx github:dino3208/DiagramTool';
        this.els.btnCopyCliCmd.textContent = '명령어 복사';
        if (termGuide) termGuide.hidden = false;
        if (this.els.wizardCliHint) {
          this.els.wizardCliHint.textContent = 'Codex: .agents/skills/diagramtool/ 경로에 자동 설치됩니다.';
        }
      }
    }
    this._refreshUpdateDiff();
    this._syncRunButton();
  }

  _refreshUpdateDiff() {
    if (this.genMode !== 'update') return;
    if (this.els.updateBaseStatus) {
      if (this.baseJson) {
        const vCnt = (this.baseJson.views || []).length;
        const nCnt = Object.keys(this.baseJson.nodes || {}).length;
        const sCnt = Object.keys(this.baseJson.symbols || {}).length;
        this.els.updateBaseStatus.textContent = `${this.baseJson.meta?.title || '기존 JSON'} (뷰 ${vCnt} · 노드 ${nCnt} · 심볼 ${sCnt})`;
      } else {
        this.els.updateBaseStatus.textContent = '기준 JSON 없음 — [다른 기준 JSON 선택]을 눌러주세요';
      }
    }

    if (this.baseJson && this.scanResult) {
      this.incrementalDiff = computeIncrementalDiff(this.baseJson, this.scanResult);
      this.updateContext = buildUpdateContext(this.baseJson, this.incrementalDiff, this.scanResult);
      const d = this.incrementalDiff;
      const tok = estimateTokens(this.updateContext);
      if (this.els.updateDiffSummary) {
        const items = [
          ...d.added.map((f) => ({ cls: 'add', prefix: '+', path: f.path })),
          ...d.modified.map((f) => ({ cls: 'mod', prefix: '~', path: f.path })),
          ...d.deleted.map((p) => ({ cls: 'del', prefix: '-', path: p }))
        ];
        const preview = items.slice(0, 10)
          .map((x) => `<div class="studio-diff-item ${x.cls}"><span>${x.prefix}</span><span>${x.path}</span></div>`)
          .join('');
        const more = items.length > 10
          ? `<div class="studio-diff-item more">외 ${items.length - 10}개 파일 변경됨</div>`
          : '';
        this.els.updateDiffSummary.innerHTML =
          `<div>변경 감지: <b>추가 ${d.added.length}개</b> · <b>수정 ${d.modified.length}개</b> · <b>삭제 ${d.deleted.length}개</b> (변경 없음 ${d.unchanged.length}개 제외) · 갱신 입력 예상 <b>~${tok.toLocaleString()} tok</b></div>`
          + (preview ? `<div class="studio-diff-file-list" style="margin-top:6px;">${preview}${more}</div>` : '');
      }
    } else if (this.els.updateDiffSummary) {
      this.incrementalDiff = null;
      this.updateContext = '';
      this.els.updateDiffSummary.innerHTML =
        '아래 1단계에서 프로젝트 폴더를 선택하면 기존 JSON 대비 <b>추가·수정·삭제된 파일만</b> 자동 비교해 AI에 전달합니다.';
    }
  }

  _buildReferenceDocsText() {
    const MAX_DOCS_CHARS = 12000;
    const parts = [];
    const seen = new Set();

    const detected = this.scanResult?.detectedDocs || [];
    for (const doc of detected) {
      if (!this.selectedDetectedDocPaths.has(doc.path)) continue;
      seen.add(doc.path);
      parts.push(`### Project Document: ${doc.path}\n${doc.content}`);
    }

    for (const doc of this.referenceDocs) {
      if (seen.has(doc.name)) continue;
      parts.push(`### Attached Document: ${doc.name}\n${doc.content}`);
    }

    if (!parts.length) return '';
    const joined = parts.join('\n\n');
    return joined.length > MAX_DOCS_CHARS
      ? joined.slice(0, MAX_DOCS_CHARS) + '\n... (reference docs truncated for token budget)'
      : joined;
  }

  _updateScanMetaSummary() {
    if (!this.scanResult) return;
    const baseTok = estimateTokens(this.aiContext);
    const docsTok = estimateTokens(this._buildReferenceDocsText());
    const totalTok = baseTok + docsTok;
    const docsPart = docsTok > 0 ? ` (참고 문서 +~${docsTok.toLocaleString()} tok 포함)` : '';
    this.els.folderMeta.hidden = false;
    this.els.folderMeta.textContent =
      `스캔 완료 · 소스/설정 ${this.scanResult.totalScanned}개 읽음 (제외 ${this.scanResult.skippedCount}개) · 감지된 스택: ${this.scanResult.preset} · AI 입력 예상 ~${totalTok.toLocaleString()} tok${docsPart}`;
  }

  _renderDetectedDocs() {
    if (!this.els.detectedDocsBox || !this.els.detectedDocsList) return;
    const docs = this.scanResult?.detectedDocs || [];
    if (!docs.length) {
      this.els.detectedDocsBox.hidden = true;
      this.els.detectedDocsList.innerHTML = '';
      return;
    }

    this.els.detectedDocsBox.hidden = false;
    this.els.detectedDocsTitle.textContent =
      `폴더 내에서 기획·참고 문서 ${docs.length}개를 발견했습니다. 다이어그램(예정/미구현 포함)에 참고할 문서를 선택하세요:`;
    this.els.detectedDocsList.innerHTML = '';

    for (const doc of docs) {
      const tok = estimateTokens(doc.content);
      const row = document.createElement('div');
      row.className = 'studio-detected-item';

      const label = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = this.selectedDetectedDocPaths.has(doc.path);
      cb.addEventListener('change', () => {
        if (cb.checked) this.selectedDetectedDocPaths.add(doc.path);
        else this.selectedDetectedDocPaths.delete(doc.path);
        this._updateScanMetaSummary();
      });

      const pathSpan = document.createElement('span');
      pathSpan.className = 'studio-detected-path';
      pathSpan.textContent = doc.path;
      pathSpan.title = doc.path;

      label.appendChild(cb);
      label.appendChild(pathSpan);

      const tokSpan = document.createElement('span');
      tokSpan.className = 'studio-detected-tok';
      tokSpan.textContent = `~${tok.toLocaleString()} tok`;

      row.appendChild(label);
      row.appendChild(tokSpan);
      this.els.detectedDocsList.appendChild(row);
    }
  }

  _renderDocChips() {
    if (!this.els.docChipsList) return;
    this.els.docChipsList.innerHTML = '';
    const count = this.referenceDocs.length;

    if (this.els.btnClearDocs) {
      this.els.btnClearDocs.hidden = count === 0;
    }

    if (!count) {
      if (this.els.docsStatus) this.els.docsStatus.textContent = '첨부된 문서 없음';
      this._updateScanMetaSummary();
      this._syncRunButton();
      return;
    }

    const totalTok = this.referenceDocs.reduce((sum, d) => sum + d.tokens, 0);
    if (this.els.docsStatus) {
      this.els.docsStatus.textContent = `참고 문서 ${count}개 첨부됨 (예상 ~${totalTok.toLocaleString()} tok)`;
    }

    this.referenceDocs.forEach((doc, idx) => {
      const chip = document.createElement('span');
      chip.className = 'studio-doc-chip';

      const nameEl = document.createElement('span');
      nameEl.textContent = doc.name;
      chip.appendChild(nameEl);

      const tokEl = document.createElement('span');
      tokEl.className = 'studio-doc-chip-tok';
      tokEl.textContent = `~${doc.tokens.toLocaleString()} tok`;
      chip.appendChild(tokEl);

      const xBtn = document.createElement('button');
      xBtn.type = 'button';
      xBtn.className = 'studio-doc-chip-x';
      xBtn.textContent = '×';
      xBtn.title = '문서 제거';
      xBtn.addEventListener('click', () => {
        this.referenceDocs.splice(idx, 1);
        this._renderDocChips();
      });
      chip.appendChild(xBtn);

      this.els.docChipsList.appendChild(chip);
    });

    this._updateScanMetaSummary();
    this._syncRunButton();
  }

  async _addReferenceDocFiles(fileList) {
    const MAX_DOC_BYTES = 200 * 1024;
    for (const file of Array.from(fileList || [])) {
      if (file.size > MAX_DOC_BYTES) {
        this._appendLog(`[WARN] ${file.name} (${Math.round(file.size / 1024)}KB) 은 200KB를 초과해 앞부분만 사용합니다.`);
      }
      const raw = await file.text();
      if (/\u0000/.test(raw.slice(0, 1024))) {
        this._appendLog(`[WARN] ${file.name} 은 바이너리 파일로 보여 제외했습니다.`);
        continue;
      }
      const content = raw.slice(0, 18000);
      const tokens = estimateTokens(content);
      const existingIdx = this.referenceDocs.findIndex((d) => d.name === file.name);
      const entry = { name: file.name, content, tokens };
      if (existingIdx >= 0) this.referenceDocs[existingIdx] = entry;
      else this.referenceDocs.push(entry);
    }
    this._renderDocChips();
  }

  _appendLog(msg) {
    this.els.logBox.hidden = false;
    this.els.logPre.value += (this.els.logPre.value ? '\n' : '') + msg;
    this.els.logPre.scrollTop = this.els.logPre.scrollHeight;
  }

  _setProgress(label, chars = '') {
    this.els.logBox.hidden = false;
    this.els.progressLabel.textContent = label;
    this.els.charCount.textContent = chars;
  }

  _showToast(message, isError = false) {
    if (!this.els.studioToast) return;
    clearTimeout(this.toastTimer);
    this.els.studioToast.textContent = message;
    this.els.studioToast.classList.toggle('error', isError);
    this.els.studioToast.hidden = false;
    this.toastTimer = setTimeout(() => {
      if (this.els.studioToast) this.els.studioToast.hidden = true;
    }, 2400);
  }

  open() {
    this._setWizardStep(1);
    this.els.modal.hidden = false;
    if (this.genMode === 'update' && !this.baseJson) {
      this.baseJson = window.__ARCH_VIEWER__?.getCurrentData?.() || null;
      this._refreshUpdateDiff();
    }
  }

  hasSavedApiKey() {
    if (this.lastApiOption && this._loadStoredKey(this.lastApiOption.provider)) {
      return { ok: true, option: this.lastApiOption };
    }
    for (const tier of MODEL_TIERS) {
      if (tier.tierId === 'manual' || tier.tierId === 'noai') continue;
      for (const opt of tier.options) {
        if (this._loadStoredKey(opt.provider)) {
          return { ok: true, option: opt };
        }
      }
    }
    return { ok: false, option: null };
  }

  async openForIncrementalUpdate({ baseJson, scanResult, autoRunIfReady = false }) {
    this.genMode = 'update';
    this.baseJson = baseJson || window.__ARCH_VIEWER__?.getCurrentData?.() || null;
    const savedApi = this.hasSavedApiKey();

    if (savedApi.ok && savedApi.option) {
      this.lastApiOption = savedApi.option;
      this.apiSettingsExpanded = false;
      this._setMethod('api');
    } else if (this.method === 'static') {
      this._setMethod('manual');
    }

    if (scanResult) {
      await this._handleScanResult(scanResult);
    }
    this._syncGenModeUI();
    this._setWizardStep(2);
    this.els.modal.hidden = false;

    if (autoRunIfReady && savedApi.ok && this.baseJson && this.scanResult) {
      await this._runGeneration();
    }
  }

  close() {
    if (this.isRunning) return;
    this.els.modal.hidden = true;
  }

  async _handleScanResult(result) {
    this.scanResult = result;
    this.aiContext = buildAiContext(result);
    if (typeof window !== 'undefined') {
      window.__ARCH_SOURCE_FILES__ = result.fileContents || null;
    }
    this.selectedDetectedDocPaths = new Set();
    this.els.folderStatus.textContent = `폴더: ${result.projectName}`;
    this._renderDetectedDocs();
    this._updateScanMetaSummary();
    this._refreshUpdateDiff();
    if (!this.els.projectTitleInput.value.trim()) {
      this.els.projectTitleInput.placeholder = `${result.projectName} Architecture`;
    }
    this._updateSourceRecommendation(result);
    this._syncModelPanels();

    if (this.pendingAutoRunStatic) {
      this.pendingAutoRunStatic = false;
      this._setMethod('static');
      await this._runGeneration();
    }
  }

  _updateSourceRecommendation(result) {
    if (!result) return;
    const presetLabel = PRESET_LABELS[result.preset] || result.preset || '일반';
    const hasSavedKey = ['openai', 'anthropic', 'gemini', 'openrouter', 'groq'].some((p) => !!this._loadStoredKey(p));
    let recMethod = 'static';
    let recReason = '가벼운 프로젝트 — AI 없이 3초 만에 즉시 볼 수 있습니다.';
    if (hasSavedKey) {
      recMethod = 'api';
      recReason = '저장된 API 키 감지 — 1클릭 자동 생성을 추천합니다.';
    } else if (result.preset === 'cpp-unreal' || (result.totalScanned || 0) >= 80) {
      recMethod = 'manual';
      recReason = '대규모/엔진 프로젝트 — 내 구독 AI(코딩 에이전트 스킬) 또는 바로 보기를 추천합니다.';
    }

    if (this.els.sourceDetectSummary) {
      this.els.sourceDetectSummary.hidden = false;
      this.els.sourceDetectSummary.innerHTML =
        `<span class="studio-detect-pill">${presetLabel}</span>`
        + `<span class="studio-detect-pill">파일 ${result.totalScanned}개</span>`
        + `<span>${recReason}</span>`;
    }

    const defaultBadges = { static: '무료 · 로컬', manual: '구독 계정', api: 'BYOK' };
    document.querySelectorAll('[data-rec-badge]').forEach((el) => {
      const m = el.getAttribute('data-rec-badge');
      const isRec = m === recMethod;
      el.textContent = isRec ? `추천 · ${defaultBadges[m]}` : defaultBadges[m];
      el.classList.toggle('recommended', isRec);
    });
  }

  async _callGenerateApi(bodyPayload, tokenTracker, signal) {
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
      signal
    });

    if (!response.ok) {
      let errMsg = `HTTP ${response.status}`;
      try {
        const j = await response.json();
        if (j.error) errMsg = j.error;
      } catch {
        // ignore
      }
      throw new Error(errMsg);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let currentEvent = 'message';
    let receivedDone = false;
    let callInputTokens = null;
    let callOutputTokens = null;

    const formatTokenBadge = () => {
      const currOut = callOutputTokens !== null ? callOutputTokens : estimateTokens(accumulated);
      const cumOut = tokenTracker.output + currOut;
      const outPrefix = (tokenTracker.allOutputExact && callOutputTokens !== null) ? '' : '~';

      const hasInput = tokenTracker.input > 0 || callInputTokens !== null;
      if (hasInput) {
        const cumIn = tokenTracker.input + (callInputTokens ?? 0);
        return `누적 입력 ${cumIn.toLocaleString()} · 출력 ${outPrefix}${cumOut.toLocaleString()} tok`;
      }
      return `누적 출력 ${outPrefix}${cumOut.toLocaleString()} tok`;
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const raw = line.slice(5).trim();
          if (!raw) continue;
          const data = JSON.parse(raw);
          if (currentEvent === 'chunk' && data.text) {
            accumulated += data.text;
            this._setProgress('AI 응답 수신 중...', formatTokenBadge());
          } else if (currentEvent === 'usage') {
            if (typeof data.inputTokens === 'number') callInputTokens = data.inputTokens;
            if (typeof data.outputTokens === 'number') callOutputTokens = data.outputTokens;
            this._setProgress('AI 응답 수신 중...', formatTokenBadge());
          } else if (currentEvent === 'done') {
            receivedDone = true;
          } else if (currentEvent === 'error') {
            throw new Error(data.message || 'AI 프록시 오류');
          }
        }
      }
    }

    const finalOut = callOutputTokens !== null ? callOutputTokens : estimateTokens(accumulated);
    if (callOutputTokens === null) tokenTracker.allOutputExact = false;
    tokenTracker.input += (callInputTokens ?? 0);
    tokenTracker.output += finalOut;

    const approx = tokenTracker.allOutputExact ? '' : '~';
    if (tokenTracker.input > 0) {
      const total = tokenTracker.input + tokenTracker.output;
      this._appendLog(
        `[Usage] 누적 총 ${approx}${total.toLocaleString()} tok (입력 ${tokenTracker.input.toLocaleString()} / 출력 ${approx}${tokenTracker.output.toLocaleString()})`
      );
    } else {
      this._appendLog(`[Usage] 누적 출력 ${approx}${tokenTracker.output.toLocaleString()} tok`);
    }

    if (!receivedDone) {
      throw new Error(
        '서버 스트림이 완료 전 중단되었습니다 (최대 5분 타임아웃 또는 네트워크 단절). 고속 모델(Claude Haiku 5.5 · GPT-6 Luna · Gemini 3.5 Flash-Lite)을 선택하거나 첨부 문서 수를 줄여 다시 시도해 주세요.'
      );
    }

    return accumulated;
  }

  async _runGeneration() {
    if (this.isRunning) return;

    const opt = this.selectedOption;
    if (opt.provider === 'none' && !this.scanResult) return;
    if (opt.provider === 'manual' && !(this.els.manualJsonInput?.value || '').trim()) return;
    if (opt.provider !== 'none' && opt.provider !== 'manual' && !this.scanResult && !this.referenceDocs.length) return;
    const projectTitle = this.els.projectTitleInput.value.trim();
    const focusHint = this.els.focusHintInput.value.trim();

    this.els.logPre.value = '';
    this.els.btnDownloadJson.hidden = true;
    if (this.els.btnCopyRepairPrompt) this.els.btnCopyRepairPrompt.hidden = true;
    this.lastManualErrors = [];
    this.isRunning = true;
    this.abortController = new AbortController();
    const { signal } = this.abortController;
    this._syncRunButton();

    try {
      if (opt.provider === 'manual') {
        const isUpd = this.genMode === 'update' && !!this.baseJson;
        this._setProgress(isUpd ? '패치 병합 · 검증 중...' : '붙여넣은 JSON 검증 중...');
        const rawPasted = this.els.manualJsonInput.value;
        let parsedManual;
        try {
          parsedManual = extractJsonObject(rawPasted);
        } catch (parseErr) {
          this.lastManualErrors = [`JSON 파싱 실패: ${parseErr.message}`];
          if (this.els.btnCopyRepairPrompt) this.els.btnCopyRepairPrompt.hidden = false;
          throw parseErr;
        }
        const finalManual = isUpd ? applyArchitecturePatch(this.baseJson, parsedManual) : parsedManual;
        const check = validateArchitecture(finalManual);
        if (!check.valid) {
          this.lastManualErrors = check.errors;
          if (this.els.btnCopyRepairPrompt) this.els.btnCopyRepairPrompt.hidden = false;
          throw new Error(`검증 오류 ${check.errors.length}건:\n- ${check.errors.join('\n- ')}`);
        }
        this._appendLog(`[Validate] ${isUpd ? '부분 갱신 병합 ' : ''}통과! (경고 ${check.warnings.length}건)`);
        if (this.scanResult) {
          if (this.scanResult.rootHandle) {
            await saveFolderHandle(getProjectKey(finalManual), this.scanResult.rootHandle);
          }
          const { attached } = attachCodeSnippets(finalManual, this.scanResult);
          const { indexedFiles } = attachCodeIndex(finalManual, this.scanResult);
          if (attached > 0 || indexedFiles > 0) {
            this._appendLog(`[Source] 심볼 ${attached}개 코드 발췌 · 파일 ${indexedFiles}개 코드 탐색 인덱스 연결 완료`);
          }
        }
        this.lastJson = finalManual;
        this.els.btnDownloadJson.hidden = false;
        this._setProgress('뷰어 반영 완료');
        this.onGenerated?.(finalManual, { isUpdate: isUpd, baseJson: this.baseJson });
        this.isRunning = false;
        this.abortController = null;
        this._syncRunButton();
        this.close();
        return;
      }

      if (opt.provider === 'none') {
        const isUpd = this.genMode === 'update' && !!this.baseJson;
        this._setProgress(isUpd ? '기존 JSON 코드 인덱스 갱신 중...' : '로컬 정적 분석 중...');
        this._appendLog(isUpd
          ? '[Static] 기존 JSON을 유지하고 최신 폴더의 코드 발췌·호출 인덱스를 갱신합니다...'
          : '[Static] 폴더 구조 · import · 심볼 선언 분석 중...');
        const staticJson = isUpd
          ? JSON.parse(JSON.stringify(this.baseJson))
          : buildStaticArchitecture(this.scanResult, { title: projectTitle });
        const { attached } = attachCodeSnippets(staticJson, this.scanResult);
        const { indexedFiles } = attachCodeIndex(staticJson, this.scanResult);
        if (attached > 0 || indexedFiles > 0) {
          this._appendLog(`[Source] 심볼 ${attached}개 코드 발췌 · 파일 ${indexedFiles}개 코드 탐색 인덱스 연결 완료`);
        }
        const check = validateArchitecture(staticJson);
        this._appendLog(`[Validate] errors=${check.errors.length}, warnings=${check.warnings.length}`);
        if (!check.valid) {
          throw new Error(check.errors.join(' / '));
        }
        this.lastJson = staticJson;
        this.els.btnDownloadJson.hidden = false;
        this._setProgress('완료 (AI 미사용)');
        this.onGenerated?.(staticJson, { isUpdate: isUpd, baseJson: this.baseJson });
        this.isRunning = false;
        this._syncRunButton();
        this.close();
        return;
      }

      const apiKey = this.els.apiKeyInput.value.trim();
      if (!apiKey) {
        throw new Error('선택한 AI 모델을 사용하려면 API 키를 입력하세요.');
      }
      this._saveStoredKey(opt.provider, apiKey);

      let modelName = (this.els.modelIdOverrideInput?.value || '').trim() || opt.model;
      let customEndpoint = '';
      if (opt.provider === 'custom') {
        modelName = this.els.customModelInput.value.trim();
        customEndpoint = this.els.customUrlInput.value.trim();
        if (!modelName || !customEndpoint) {
          throw new Error('Custom 모델 ID와 엔드포인트 URL을 모두 입력하세요.');
        }
        this._saveCustomConfig();
      }

      const isUpdateMode = this.genMode === 'update' && !!this.baseJson;
      this._setProgress(isUpdateMode ? '변경분 부분 갱신 중...' : 'AI 다이어그램 생성 중...');
      this._appendLog(`[AI] ${opt.name} (${modelName}) ${isUpdateMode ? '부분 갱신' : '전체 생성'} 호출 시작`);

      const tokenTracker = { input: 0, output: 0, allOutputExact: true };
      const ctxPayload = isUpdateMode
        ? (this.updateContext || buildUpdateContext(this.baseJson, { added: [], modified: [], deleted: [], unchanged: [] }, this.scanResult))
        : this.aiContext;

      let rawOutput = await this._callGenerateApi({
        mode: isUpdateMode ? 'update' : 'generate',
        provider: opt.provider,
        model: modelName,
        customEndpoint,
        apiKey,
        context: ctxPayload,
        referenceDocs: this._buildReferenceDocsText(),
        projectTitle,
        focusHint
      }, tokenTracker, signal);

      let parsed = null;
      let validation = null;

      for (let attempt = 0; attempt <= 2; attempt++) {
        try {
          const rawObj = extractJsonObject(rawOutput);
          parsed = (isUpdateMode && attempt === 0)
            ? applyArchitecturePatch(this.baseJson, rawObj)
            : rawObj;
          validation = validateArchitecture(parsed);
        } catch (parseErr) {
          parsed = null;
          validation = {
            valid: false,
            errors: [`JSON 파싱 실패: ${parseErr.message}`],
            warnings: []
          };
        }

        if (validation.valid) {
          this._appendLog(`[Validate] 통과! (경고 ${validation.warnings.length}건)`);
          break;
        }

        this._appendLog(`[Validate] 오류 ${validation.errors.length}건 발견: ${validation.errors[0]}`);
        if (attempt >= 2) {
          throw new Error(`자동 보정 2회 후에도 검증 실패: ${validation.errors.join('; ')}`);
        }

        this._setProgress(`자동 보정 중 (${attempt + 1}/2)...`);
        this._appendLog(`[Repair] 오류 목록을 AI에 재전달해 자동 보정 ${attempt + 1}/2 실행...`);
        rawOutput = await this._callGenerateApi({
          mode: 'repair',
          provider: opt.provider,
          model: modelName,
          customEndpoint,
          apiKey,
          previousJson: rawOutput,
          errors: validation.errors,
          warnings: validation.warnings
        }, tokenTracker, signal);
      }

      if (this.scanResult) {
        if (this.scanResult.rootHandle) {
          await saveFolderHandle(getProjectKey(parsed), this.scanResult.rootHandle);
        }
        const { attached } = attachCodeSnippets(parsed, this.scanResult);
        const { indexedFiles } = attachCodeIndex(parsed, this.scanResult);
        if (attached > 0 || indexedFiles > 0) {
          this._appendLog(`[Source] 심볼 ${attached}개 코드 발췌 · 파일 ${indexedFiles}개 코드 탐색 인덱스 연결 완료`);
        }
      }

      this.lastJson = parsed;
      this.els.btnDownloadJson.hidden = false;
      this._setProgress('뷰어 반영 완료');
      this.onGenerated?.(parsed, { isUpdate: isUpdateMode, baseJson: this.baseJson });
      this.isRunning = false;
      this.abortController = null;
      this._syncRunButton();
      this.close();
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        this._setProgress('생성 취소됨');
        this._appendLog('[CANCEL] 사용자가 다이어그램 생성을 취소했습니다.');
      } else {
        this._setProgress('생성 실패');
        this._appendLog(`[ERROR] ${err.message}`);
      }
      this.isRunning = false;
      this.abortController = null;
      this._syncRunButton();
    }
  }

  _bindEvents() {
    this.els.btnClose.addEventListener('click', () => this.close());
    this.els.btnCancel.addEventListener('click', () => this.close());

    if (this.els.genModeBar) {
      this.els.genModeBar.querySelectorAll('.studio-gen-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.genMode = btn.dataset.genmode === 'update' ? 'update' : 'new';
          this._syncGenModeUI();
        });
      });
    }

    if (this.els.btnPickBaseJson && this.els.baseJsonInput) {
      this.els.btnPickBaseJson.addEventListener('click', () => this.els.baseJsonInput.click());
      this.els.baseJsonInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            this.baseJson = JSON.parse(String(reader.result || ''));
            this._refreshUpdateDiff();
            this._showToast(`✓ 기준 JSON 로드됨: ${file.name}`);
          } catch (err) {
            this._showToast('기준 JSON 파싱 실패: ' + err.message, true);
          }
        };
        reader.readAsText(file, 'utf-8');
        e.target.value = '';
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.els.modal.hidden) {
        this.close();
      }
    });

    this.els.btnPickFolder.addEventListener('click', async () => {
      if (supportsDirectoryPicker()) {
        try {
          this.els.folderStatus.textContent = '폴더 스캔 중...';
          const res = await scanFromDirectoryPicker();
          await this._handleScanResult(res);
          return;
        } catch (err) {
          if (err?.name === 'AbortError') {
            this.els.folderStatus.textContent = this.scanResult
              ? `폴더: ${this.scanResult.projectName}`
              : '선택 취소됨';
            return;
          }
          // Fallback to webkitdirectory below if directory picker fails due to policy
        }
      }
      this.els.dirPickerFallback.click();
    });

    this.els.dirPickerFallback.addEventListener('change', async (e) => {
      const fileList = e.target.files;
      if (!fileList || !fileList.length) return;
      try {
        this.els.folderStatus.textContent = '폴더 스캔 중...';
        const res = await scanFromFileList(fileList);
        await this._handleScanResult(res);
      } catch (err) {
        this.els.folderStatus.textContent = '스캔 오류: ' + err.message;
      }
      e.target.value = '';
    });

    if (this.els.btnSelectAllDetected) {
      this.els.btnSelectAllDetected.addEventListener('click', () => {
        for (const d of (this.scanResult?.detectedDocs || [])) {
          this.selectedDetectedDocPaths.add(d.path);
        }
        this._renderDetectedDocs();
        this._updateScanMetaSummary();
      });
    }
    if (this.els.btnClearAllDetected) {
      this.els.btnClearAllDetected.addEventListener('click', () => {
        this.selectedDetectedDocPaths.clear();
        this._renderDetectedDocs();
        this._updateScanMetaSummary();
      });
    }

    if (this.els.btnPickDocs && this.els.docFileInput) {
      this.els.btnPickDocs.addEventListener('click', () => this.els.docFileInput.click());
      this.els.docFileInput.addEventListener('change', async (e) => {
        if (e.target.files?.length) {
          await this._addReferenceDocFiles(e.target.files);
        }
        e.target.value = '';
      });
    }
    if (this.els.btnClearDocs) {
      this.els.btnClearDocs.addEventListener('click', () => {
        this.referenceDocs = [];
        this._renderDocChips();
      });
    }

    this.els.apiKeyInput.addEventListener('input', () => {
      this._saveStoredKey(this.selectedOption.provider, this.els.apiKeyInput.value.trim());
      this._syncOpenRouterUI();
    });

    document.querySelectorAll('input[name="keyStorageMode"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        const currentVal = this.els.apiKeyInput.value.trim();
        this._saveStoredKey(this.selectedOption.provider, currentVal);
      });
    });

    this.els.btnClearApiKey.addEventListener('click', () => {
      this.els.apiKeyInput.value = '';
      this._saveStoredKey(this.selectedOption.provider, '');
      this._syncOpenRouterUI();
    });

    if (this.els.btnConnectOpenRouter) {
      this.els.btnConnectOpenRouter.addEventListener('click', () => this._startOpenRouterOAuth());
    }
    if (this.els.btnDisconnectOpenRouter) {
      this.els.btnDisconnectOpenRouter.addEventListener('click', () => {
        this._saveStoredKey('openrouter', '');
        this.els.apiKeyInput.value = '';
        this._syncOpenRouterUI();
        this._appendLog('[OpenRouter] 연결이 해제되었습니다.');
      });
    }

    if (this.els.btnCopyManualPrompt) {
      this.els.btnCopyManualPrompt.addEventListener('click', async () => {
        const isUpd = this.genMode === 'update' && !!this.baseJson;
        const refDocs = this._buildReferenceDocsText();
        let ctx = isUpd
          ? (this.updateContext || (this.scanResult ? buildUpdateContext(this.baseJson, { added: [], modified: [], deleted: [], unchanged: [] }, this.scanResult) : ''))
          : this.aiContext;
        if (!ctx && !refDocs) {
          if (supportsDirectoryPicker()) {
            try {
              this._showToast('웹 채팅용 프롬프트를 만들 프로젝트 폴더를 선택하세요...');
              const res = await scanFromDirectoryPicker();
              await this._handleScanResult(res);
              ctx = isUpd
                ? (this.updateContext || buildUpdateContext(this.baseJson, { added: [], modified: [], deleted: [], unchanged: [] }, this.scanResult))
                : this.aiContext;
            } catch (err) {
              if (err?.name === 'AbortError') return;
              this._showToast('폴더 선택 실패: ' + err.message, true);
              return;
            }
          } else {
            this._showToast('웹 채팅용 프롬프트는 폴더 선택이 필요합니다. 폴더를 선택해 주세요.', true);
            this.els.dirPickerFallback.click();
            return;
          }
        }
        const prompt = buildManualWebPrompt({
          context: ctx,
          referenceDocs: refDocs,
          projectTitle: this.els.projectTitleInput.value.trim(),
          focusHint: this.els.focusHintInput.value.trim(),
          isUpdate: isUpd
        });
        try {
          await navigator.clipboard.writeText(prompt);
          const tok = estimateTokens(prompt);
          this._setProgress(isUpd ? '부분 갱신 프롬프트 복사 완료' : '프롬프트 복사 완료', `~${tok.toLocaleString()} tok`);
          this._showToast(`✓ ${isUpd ? '부분 갱신용' : '웹 채팅용'} 프롬프트가 복사되었습니다! (~${tok.toLocaleString()} tok)`);
          this._appendLog(`[Manual] ${isUpd ? '부분 갱신(Patch)' : '전체 생성'} 프롬프트(~${tok.toLocaleString()} tok)를 복사했습니다.`);
        } catch {
          this._showToast('클립보드 복사 권한이 거부되었습니다.', true);
          this._appendLog('[ERROR] 클립보드 복사 권한이 거부되었습니다.');
        }
      });
    }

    if (this.els.btnCopyDesktopPrompt) {
      this.els.btnCopyDesktopPrompt.addEventListener('click', async () => {
        const isUpd = this.genMode === 'update';
        const prompt = buildDesktopAgentPrompt({
          projectTitle: this.els.projectTitleInput.value.trim(),
          focusHint: this.els.focusHintInput.value.trim(),
          isUpdate: isUpd
        });
        try {
          await navigator.clipboard.writeText(prompt);
          this._setProgress(isUpd ? '데스크탑 부분 갱신 지시서 복사 완료' : '데스크탑 앱용 지시서 복사 완료');
          this._showToast(`✓ 데스크탑 앱용 ${isUpd ? '부분 갱신 ' : ''}지시서가 복사되었습니다!`);
          this._appendLog(`[Desktop] Claude · Codex · Antigravity 데스크탑용 ${isUpd ? '부분 갱신 ' : ''}지시서를 복사했습니다.`);
        } catch {
          this._showToast('클립보드 복사 권한이 거부되었습니다.', true);
          this._appendLog('[ERROR] 클립보드 복사 권한이 거부되었습니다.');
        }
      });
    }

    if (this.els.btnCopyRepairPrompt) {
      this.els.btnCopyRepairPrompt.addEventListener('click', async () => {
        if (!this.lastManualErrors.length) return;
        const repairPrompt = [
          'The JSON you generated failed DiagramTool validation. Please fix ALL errors below and return ONLY the corrected complete JSON:',
          '',
          ...this.lastManualErrors.map((e) => `- ${e}`)
        ].join('\n');
        try {
          await navigator.clipboard.writeText(repairPrompt);
          this._showToast('✓ 오류 보정 프롬프트가 복사되었습니다!');
          this._appendLog('[Manual] 오류 보정 프롬프트를 복사했습니다. 웹 채팅에 붙여넣어 수정본을 받아주세요.');
        } catch {
          this._showToast('클립보드 복사 실패', true);
          this._appendLog('[ERROR] 클립보드 복사 실패');
        }
      });
    }

    const fetchSkillAsset = async (relPath) => {
      const res = await fetch(relPath, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status} (${relPath})`);
      return await res.text();
    };

    const triggerTextDownload = (filename, content) => {
      const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    if (this.els.btnModalOpenGithub) {
      this.els.btnModalOpenGithub.addEventListener('click', () => {
        this.close();
        document.getElementById('btnOpenUrl')?.click();
      });
    }
    if (this.els.btnModalOpenJson) {
      this.els.btnModalOpenJson.addEventListener('click', () => {
        this.close();
        document.getElementById('btnLoadJson')?.click();
      });
    }
    if (this.els.btnToggleApiSettings) {
      this.els.btnToggleApiSettings.addEventListener('click', () => {
        this.apiSettingsExpanded = !this.apiSettingsExpanded;
        this._syncSavedApiSummary();
      });
    }
    if (this.els.btnInstantStaticRun) {
      this.els.btnInstantStaticRun.addEventListener('click', async () => {
        this._setMethod('static');
        if (this.scanResult) {
          await this._runGeneration();
          return;
        }
        if (supportsDirectoryPicker()) {
          try {
            this.els.folderStatus.textContent = '폴더 스캔 중...';
            const res = await scanFromDirectoryPicker();
            await this._handleScanResult(res);
            await this._runGeneration();
          } catch (err) {
            if (err?.name === 'AbortError') {
              this.els.folderStatus.textContent = '선택 취소됨';
            } else {
              this._showToast('폴더 스캔 실패: ' + err.message, true);
            }
          }
          return;
        }
        this.pendingAutoRunStatic = true;
        this.els.dirPickerFallback.click();
      });
    }

    if (this.els.btnWizardPrev) {
      this.els.btnWizardPrev.addEventListener('click', () => {
        this._setWizardStep(this.wizardStep > 2 ? 2 : 1);
      });
    }
    if (this.els.btnWizardToStep3) {
      this.els.btnWizardToStep3.addEventListener('click', () => this._setWizardStep(3));
    }
    if (this.els.btnCopyCliCmd) {
      this.els.btnCopyCliCmd.addEventListener('click', async () => {
        const cmd = this.els.wizardCliCmd?.textContent?.trim() || 'npx github:dino3208/DiagramTool';
        try {
          await navigator.clipboard.writeText(cmd);
          this._showToast('설치 명령어가 복사되었습니다.');
        } catch {
          this._showToast('클립보드 복사 실패', true);
        }
      });
    }
    if (this.els.btnCopyInvokePhrase) {
      this.els.btnCopyInvokePhrase.addEventListener('click', async () => {
        const phrase = this.els.wizardInvokePhrase?.textContent?.trim() || 'DiagramTool로 이 프로젝트 분석해서 웹으로 열어줘';
        try {
          await navigator.clipboard.writeText(phrase);
          this._showToast('호출 문구가 복사되었습니다.');
        } catch {
          this._showToast('클립보드 복사 실패', true);
        }
      });
    }

    if (this.els.manualSubTabBar) {
      const toolHints = {
        codex: 'Codex: .agents/skills/diagramtool/ 경로에 자동 설치됩니다.',
        claude: 'Claude Code: .claude/skills/diagramtool/ 경로에 자동 설치됩니다.',
        antigravity: 'Antigravity: .agents/skills/diagramtool/ 경로에 자동 설치됩니다.',
        cursor: 'Cursor: .agents/skills/diagramtool/ 경로에 자동 설치됩니다.'
      };
      this.els.manualSubTabBar.querySelectorAll('.studio-subtab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tab = btn.dataset.manualtab === 'web' ? 'web' : 'agent';
          const tool = btn.dataset.tool || 'antigravity';
          this.manualSubTab = tab;
          this.els.manualSubTabBar.querySelectorAll('.studio-subtab-btn').forEach((b) => {
            const active = b === btn;
            b.classList.toggle('active', active);
            b.setAttribute('aria-selected', String(active));
          });
          if (this.els.manualPaneAgent) this.els.manualPaneAgent.hidden = tab !== 'agent';
          if (this.els.manualPaneWeb) this.els.manualPaneWeb.hidden = tab !== 'web';
          if (this.els.wizardCliHint && toolHints[tool]) {
            this.els.wizardCliHint.textContent = toolHints[tool];
          }
          this._syncRunButton();
        });
      });
    }

    if (this.els.btnCopySkillMd) {
      this.els.btnCopySkillMd.addEventListener('click', async () => {
        try {
          const text = await fetchSkillAsset('./agent-kit/skill/SKILL.md');
          await navigator.clipboard.writeText(text);
          this._showToast('✓ SKILL.md 내용이 클립보드에 복사되었습니다!');
        } catch (err) {
          this._showToast('SKILL.md 복사 실패: ' + err.message, true);
        }
      });
    }

    if (this.els.btnDownloadSkillMd) {
      this.els.btnDownloadSkillMd.addEventListener('click', async () => {
        try {
          const text = await fetchSkillAsset('./agent-kit/skill/SKILL.md');
          triggerTextDownload('SKILL.md', text);
          this._showToast('✓ SKILL.md 파일 다운로드를 시작했습니다.');
        } catch (err) {
          this._showToast('SKILL.md 다운로드 실패: ' + err.message, true);
        }
      });
    }

    if (this.els.btnDownloadSchemaSummary) {
      this.els.btnDownloadSchemaSummary.addEventListener('click', async () => {
        try {
          const text = await fetchSkillAsset('./agent-kit/skill/references/schema-summary.md');
          triggerTextDownload('schema-summary.md', text);
          this._showToast('✓ schema-summary.md 파일 다운로드를 시작했습니다.');
        } catch (err) {
          this._showToast('schema-summary.md 다운로드 실패: ' + err.message, true);
        }
      });
    }

    if (this.els.manualJsonInput) {
      this.els.manualJsonInput.addEventListener('input', () => this._syncRunButton());
    }

    if (this.els.methodCardGroup) {
      this.els.methodCardGroup.querySelectorAll('.studio-method-card').forEach((card) => {
        card.addEventListener('click', () => {
          this._setMethod(card.dataset.method);
          this._setWizardStep(2);
        });
      });
    }

    if (this.els.quickConnectBar) {
      this.els.quickConnectBar.querySelectorAll('.studio-quick-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          const targetId = btn.dataset.quick;
          for (const tier of MODEL_TIERS) {
            const found = tier.options.find((o) => o.id === targetId);
            if (found) {
              this.method = 'api';
              this.lastApiOption = found;
              this.selectedOption = found;
              this._renderModelList();
              this._syncModelPanels();
              break;
            }
          }
        });
      });
    }

    this.els.btnRun.addEventListener('click', () => this._runGeneration());

    if (this.els.btnCancelGenerate) {
      this.els.btnCancelGenerate.addEventListener('click', () => {
        if (this.isRunning && this.abortController) {
          this.abortController.abort();
        }
      });
    }

    if (this.els.btnCopyLog) {
      this.els.btnCopyLog.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(this.els.logPre.value || '');
          const orig = this.els.btnCopyLog.textContent;
          this.els.btnCopyLog.textContent = '복사됨';
          setTimeout(() => { this.els.btnCopyLog.textContent = orig; }, 1500);
        } catch {
          this.els.logPre.focus();
          this.els.logPre.select();
        }
      });
    }

    this.els.btnDownloadJson.addEventListener('click', () => {
      if (!this.lastJson) return;
      const prefix = this.lastJson.meta?.exportPrefix || 'architecture';
      const blob = new Blob([JSON.stringify(this.lastJson, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${prefix}.architecture.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
}
