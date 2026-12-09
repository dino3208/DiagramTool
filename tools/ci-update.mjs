#!/usr/bin/env node
/**
 * CI / GitHub Actions Architecture Auto-Updater (Node 20+ zero-dependency ESM)
 *
 * Scans a repository, computes incremental diffs against an existing architecture.json,
 * refreshes codeIndex & code snippets statically (0 AI tokens), and optionally runs a
 * minimal-token AI incremental patch update when structural changes are detected.
 *
 * Usage:
 *   node tools/ci-update.mjs --repo . --json docs/architecture.json [options]
 *
 * Options:
 *   --repo <dir>          Repository root directory (default: .)
 *   --json <path>         Target architecture.json path (default: docs/architecture.json)
 *   --bundle-html <path>  Optional standalone HTML output path
 *   --ai                  Enable optional AI incremental patch update on structural changes
 *   --provider <name>     openai | anthropic | gemini | openrouter | groq | custom
 *   --model <id>          Model ID override (or env AI_MODEL)
 *   --endpoint <url>      Custom OpenAI-compatible endpoint (or env AI_ENDPOINT)
 *   --no-embed-code       Omit full source code from codeIndex.files[].code (smaller git diff)
 *   --force               Force rewrite even when 0 source files changed
 *   --dry-run             Analyze and validate without writing output files
 *   --help                Show usage
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_IGNORE_DIRS,
  MAX_FILE_BYTES,
  MAX_SCANNED_FILES,
  compileGitignore,
  getDirWalkPriority,
  isBinaryOrIgnoredFile,
  analyzeScannedFiles,
  buildStaticArchitecture,
  attachCodeSnippets,
  attachCodeIndex,
  computeIncrementalDiff,
  buildUpdateContext,
  applyArchitecturePatch,
  buildAiContext
} from '../js/project-scanner.js';
import { validateArchitecture } from '../js/shared/validator.js';
import { PURE_VIEWER_MODULES, assembleStandaloneHtml } from '../js/shared/html-bundler.js';
import { SYSTEM_PROMPT, buildUserPrompt } from '../api/generate.js';

const toolRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '..'
);

const DEFAULT_MODELS = {
  openai: 'gpt-6-luna',
  anthropic: 'claude-sonnet-5-5',
  gemini: 'gemini-4-neon',
  openrouter: 'qwen/qwen3.8-27b',
  groq: 'llama-3.3-70b-versatile',
  custom: 'default'
};

function parseArgs(argv) {
  const opts = {
    repo: '.',
    json: 'docs/architecture.json',
    bundleHtml: '',
    ai: false,
    provider: process.env.AI_PROVIDER || '',
    model: process.env.AI_MODEL || '',
    endpoint: process.env.AI_ENDPOINT || '',
    embedCode: true,
    force: false,
    dryRun: false,
    help: false
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--ai') opts.ai = true;
    else if (a === '--no-embed-code') opts.embedCode = false;
    else if (a === '--force') opts.force = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--repo' && argv[i + 1]) opts.repo = argv[++i];
    else if (a === '--json' && argv[i + 1]) opts.json = argv[++i];
    else if (a === '--bundle-html' && argv[i + 1]) opts.bundleHtml = argv[++i];
    else if (a === '--provider' && argv[i + 1]) opts.provider = argv[++i];
    else if (a === '--model' && argv[i + 1]) opts.model = argv[++i];
    else if (a === '--endpoint' && argv[i + 1]) opts.endpoint = argv[++i];
  }
  return opts;
}

function scanRepoDirectory(repoDir) {
  const absRepo = path.resolve(repoDir);
  if (!fs.existsSync(absRepo) || !fs.statSync(absRepo).isDirectory()) {
    throw new Error(`레포지토리 폴더를 찾을 수 없습니다: ${absRepo}`);
  }

  let isIgnoredByGit = () => false;
  const gitignorePath = path.join(absRepo, '.gitignore');
  if (fs.existsSync(gitignorePath)) {
    try {
      isIgnoredByGit = compileGitignore(fs.readFileSync(gitignorePath, 'utf-8'));
    } catch {
      // ignore unreadable .gitignore
    }
  }

  let isUnrealProject = false;
  try {
    const rootEntries = fs.readdirSync(absRepo);
    isUnrealProject = rootEntries.some((n) => n.toLowerCase().endsWith('.uproject'));
  } catch {
    // ignore
  }

  const files = [];
  const allPaths = [];
  let skippedCount = 0;

  function walk(dirPath, prefix) {
    if (files.length >= MAX_SCANNED_FILES) return;
    let dirents;
    try {
      dirents = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }

    dirents.sort((a, b) => {
      const aDir = a.isDirectory();
      const bDir = b.isDirectory();
      if (aDir !== bDir) return aDir ? 1 : -1;
      if (aDir && bDir) {
        const pa = getDirWalkPriority(a.name);
        const pb = getDirWalkPriority(b.name);
        if (pa !== pb) return pa - pb;
      }
      return a.name.localeCompare(b.name);
    });

    for (const d of dirents) {
      if (files.length >= MAX_SCANNED_FILES) break;
      const relPath = prefix ? `${prefix}/${d.name}` : d.name;
      const fullPath = path.join(dirPath, d.name);

      if (d.isDirectory()) {
        if (DEFAULT_IGNORE_DIRS.has(d.name)) continue;
        if (isUnrealProject && !prefix && d.name.toLowerCase() === 'content') continue;
        if (d.name.startsWith('.') && d.name !== '.github') continue;
        if (isIgnoredByGit(relPath, true)) continue;
        walk(fullPath, relPath);
      } else if (d.isFile()) {
        allPaths.push(relPath);
        if (isIgnoredByGit(relPath, false)) {
          skippedCount++;
          continue;
        }
        let stat;
        try {
          stat = fs.statSync(fullPath);
        } catch {
          skippedCount++;
          continue;
        }
        if (stat.size > MAX_FILE_BYTES || isBinaryOrIgnoredFile(relPath, stat.size)) {
          skippedCount++;
          continue;
        }
        try {
          const content = fs.readFileSync(fullPath, 'utf-8');
          if (content.includes('\u0000')) {
            skippedCount++;
            continue;
          }
          files.push({
            path: relPath,
            size: stat.size,
            lastModified: Math.floor(stat.mtimeMs || 0),
            content
          });
        } catch {
          skippedCount++;
        }
      }
    }
  }

  walk(absRepo, '');
  const projectName = path.basename(absRepo);
  return analyzeScannedFiles({ projectName, files, allPaths, skippedCount });
}

function resolveAiConfig(opts) {
  let provider = (opts.provider || '').trim().toLowerCase();
  let apiKey = process.env.AI_API_KEY || '';

  if (!apiKey) {
    if (process.env.OPENAI_API_KEY) { apiKey = process.env.OPENAI_API_KEY; provider ||= 'openai'; }
    else if (process.env.ANTHROPIC_API_KEY) { apiKey = process.env.ANTHROPIC_API_KEY; provider ||= 'anthropic'; }
    else if (process.env.GEMINI_API_KEY) { apiKey = process.env.GEMINI_API_KEY; provider ||= 'gemini'; }
    else if (process.env.OPENROUTER_API_KEY) { apiKey = process.env.OPENROUTER_API_KEY; provider ||= 'openrouter'; }
    else if (process.env.GROQ_API_KEY) { apiKey = process.env.GROQ_API_KEY; provider ||= 'groq'; }
  }

  if (!provider) {
    if (apiKey.startsWith('sk-ant-')) provider = 'anthropic';
    else if (apiKey.startsWith('sk-or-')) provider = 'openrouter';
    else if (apiKey.startsWith('gsk_')) provider = 'groq';
    else if (apiKey.startsWith('AIza')) provider = 'gemini';
    else provider = 'openai';
  }

  const model = (opts.model || '').trim() || DEFAULT_MODELS[provider] || DEFAULT_MODELS.openai;
  return { provider, apiKey: apiKey.trim(), model, endpoint: opts.endpoint || '' };
}

function extractJsonText(raw) {
  let s = String(raw || '').trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) s = fenced[1].trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    s = s.slice(start, end + 1);
  }
  return JSON.parse(s);
}

async function callAiJson({ provider, apiKey, model, endpoint, userPrompt }) {
  if (provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model,
        max_tokens: 16384,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }]
      })
    });
    if (!res.ok) throw new Error(`Anthropic API 오류 (${res.status}): ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const text = (data.content || []).map((c) => c.text || '').join('');
    return {
      parsed: extractJsonText(text),
      usage: data.usage ? { input: data.usage.input_tokens, output: data.usage.output_tokens } : null
    };
  }

  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { responseMimeType: 'application/json' }
      })
    });
    if (!res.ok) throw new Error(`Gemini API 오류 (${res.status}): ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    return {
      parsed: extractJsonText(text),
      usage: data.usageMetadata
        ? { input: data.usageMetadata.promptTokenCount, output: data.usageMetadata.candidatesTokenCount }
        : null
    };
  }

  const endpointMap = {
    openai: 'https://api.openai.com/v1/chat/completions',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    custom: endpoint
  };
  const targetUrl = endpointMap[provider];
  if (!targetUrl) throw new Error(`지원하지 않는 provider 또는 endpoint 누락: ${provider}`);

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`
  };
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://diagram-tool-rho.vercel.app';
    headers['X-Title'] = 'DiagramTool CI';
  }

  const body = {
    model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userPrompt }
    ]
  };
  if (provider === 'openai' || provider === 'groq') {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`${provider} API 오류 (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const text = data.choices?.[0]?.message?.content || '';
  return {
    parsed: extractJsonText(text),
    usage: data.usage ? { input: data.usage.prompt_tokens, output: data.usage.completion_tokens } : null
  };
}

function bundleHtmlFile(archData, outPath) {
  const htmlTemplate = fs.readFileSync(path.join(toolRoot, 'index.html'), 'utf-8');
  const cssContent = fs.readFileSync(path.join(toolRoot, 'css', 'viewer.css'), 'utf-8');
  const modulesMap = {};
  for (const file of PURE_VIEWER_MODULES) {
    modulesMap[file] = fs.readFileSync(path.join(toolRoot, 'js', file), 'utf-8');
  }
  const html = assembleStandaloneHtml({ htmlTemplate, cssContent, modulesMap, data: archData });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html, 'utf-8');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('Usage: node tools/ci-update.mjs --repo <dir> --json <path> [--bundle-html <path>] [--ai] [--provider <p>] [--model <m>] [--no-embed-code] [--force] [--dry-run]');
    process.exit(0);
  }

  const absRepo = path.resolve(process.cwd(), opts.repo);
  const absJson = path.isAbsolute(opts.json)
    ? opts.json
    : path.resolve(absRepo, opts.json);

  console.log(`[CI-UPDATE] Scanning repository: ${absRepo}`);
  const scanResult = scanRepoDirectory(absRepo);
  console.log(`[CI-UPDATE] Scanned ${scanResult.totalScanned} files (preset: ${scanResult.preset}, skipped: ${scanResult.skippedCount})`);

  const exists = fs.existsSync(absJson);
  let archData;
  let diff = null;

  if (exists) {
    const baseArch = JSON.parse(fs.readFileSync(absJson, 'utf-8'));
    diff = computeIncrementalDiff(baseArch, scanResult);
    const totalChanges = diff.added.length + diff.modified.length + diff.deleted.length;
    console.log(
      `[CI-UPDATE] Diff: +${diff.added.length} added, ~${diff.modified.length} modified, -${diff.deleted.length} deleted, ${diff.unchanged.length} unchanged (structural=${diff.hasStructuralChanges})`
    );

    if (totalChanges === 0 && !opts.force) {
      console.log('[CI-UPDATE] No source file changes detected. Skipping update.');
      process.exit(0);
    }

    archData = baseArch;

    if (opts.ai && diff.hasStructuralChanges) {
      const aiCfg = resolveAiConfig(opts);
      if (!aiCfg.apiKey) {
        console.warn('[CI-UPDATE] --ai flag set, but no API key env var found (AI_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY). Falling back to static codeIndex refresh.');
      } else {
        console.log(`[CI-UPDATE] Running minimal-token AI incremental patch (${aiCfg.provider} / ${aiCfg.model})...`);
        try {
          const context = buildUpdateContext(baseArch, diff, scanResult);
          const userPrompt = buildUserPrompt({ mode: 'update', context });
          const { parsed: patch, usage } = await callAiJson({ ...aiCfg, userPrompt });
          if (usage) {
            console.log(`[CI-UPDATE] AI token usage: input=${usage.input ?? '?'}, output=${usage.output ?? '?'}`);
          }
          let candidate = applyArchitecturePatch(baseArch, patch);
          let val = validateArchitecture(candidate);

          for (let attempt = 1; attempt <= 2 && !val.valid; attempt++) {
            console.warn(`[CI-UPDATE] Patch validation failed (${val.errors.length} errors). Repair attempt ${attempt}/2...`);
            const repairPrompt = buildUserPrompt({
              mode: 'repair',
              errors: val.errors,
              warnings: val.warnings,
              previousJson: JSON.stringify(candidate)
            });
            const repaired = await callAiJson({ ...aiCfg, userPrompt: repairPrompt });
            candidate = repaired.parsed;
            val = validateArchitecture(candidate);
          }

          if (val.valid) {
            archData = candidate;
            console.log('[CI-UPDATE] AI incremental patch applied and validated successfully.');
          } else {
            console.warn('[CI-UPDATE] AI patch remained invalid after repair; keeping baseline diagram structure and refreshing static codeIndex.');
          }
        } catch (err) {
          console.warn(`[CI-UPDATE] AI incremental patch failed (${err.message}); falling back to static codeIndex refresh.`);
        }
      }
    }
  } else {
    console.log(`[CI-UPDATE] Existing JSON not found at ${absJson}. Creating initial architecture JSON...`);
    const aiCfg = opts.ai ? resolveAiConfig(opts) : null;
    if (opts.ai && aiCfg?.apiKey) {
      console.log(`[CI-UPDATE] Generating initial architecture via AI (${aiCfg.provider} / ${aiCfg.model})...`);
      try {
        const context = buildAiContext(scanResult);
        const userPrompt = buildUserPrompt({ mode: 'generate', context, projectTitle: scanResult.projectName });
        const { parsed } = await callAiJson({ ...aiCfg, userPrompt });
        const val = validateArchitecture(parsed);
        if (val.valid) {
          archData = parsed;
        } else {
          console.warn('[CI-UPDATE] Initial AI JSON failed validation; falling back to static architecture.');
          archData = buildStaticArchitecture(scanResult);
        }
      } catch (err) {
        console.warn(`[CI-UPDATE] Initial AI generation failed (${err.message}); falling back to static architecture.`);
        archData = buildStaticArchitecture(scanResult);
      }
    } else {
      archData = buildStaticArchitecture(scanResult);
    }
  }

  attachCodeSnippets(archData, scanResult);
  const idxRes = attachCodeIndex(archData, scanResult);
  if (!opts.embedCode && archData.codeIndex?.files) {
    for (const entry of Object.values(archData.codeIndex.files)) {
      delete entry.code;
    }
  }
  console.log(`[CI-UPDATE] Refreshed codeIndex (${idxRes.indexedFiles} source files, embedCode=${opts.embedCode}).`);

  const finalCheck = validateArchitecture(archData);
  if (!finalCheck.valid) {
    console.error('[CI-UPDATE] Validation FAILED:');
    for (const err of finalCheck.errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  if (finalCheck.warnings.length) {
    console.warn(`[CI-UPDATE] Validation passed with ${finalCheck.warnings.length} warning(s).`);
  } else {
    console.log('[CI-UPDATE] Validation PASSED (0 errors, 0 warnings).');
  }

  if (opts.dryRun) {
    console.log('[CI-UPDATE] Dry-run complete. No files written.');
    process.exit(0);
  }

  fs.mkdirSync(path.dirname(absJson), { recursive: true });
  fs.writeFileSync(absJson, JSON.stringify(archData, null, 2) + '\n', 'utf-8');
  console.log(`[CI-UPDATE] Updated JSON written to: ${absJson}`);

  if (opts.bundleHtml) {
    const absHtml = path.isAbsolute(opts.bundleHtml)
      ? opts.bundleHtml
      : path.resolve(absRepo, opts.bundleHtml);
    bundleHtmlFile(archData, absHtml);
    console.log(`[CI-UPDATE] Standalone HTML bundled to: ${absHtml}`);
  }
}

main().catch((err) => {
  console.error(`[CI-UPDATE] Fatal error: ${err?.message || err}`);
  process.exit(1);
});
