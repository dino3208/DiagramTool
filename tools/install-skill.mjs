#!/usr/bin/env node
/**
 * DiagramTool AI Skill Interactive Setup Wizard (Zero external dependencies, Node 20+ ESM)
 *
 * Usage:
 *   npx github:dino3208/DiagramTool
 *   node tools/install-skill.mjs [--tool codex|claude|antigravity|cursor|all] [--scope project|global] [--dir <path>] [--run|--no-run] [--yes]
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { stdin as input, stdout as output } from 'node:process';

const pkgRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '..'
);

const ANALYZE_PROMPT = 'DiagramTool 스킬을 사용해 이 프로젝트를 분석하고 docs/architecture.json을 생성·검증한 뒤 웹 뷰어로 열어줘';
const INVOKE_CREATE_PHRASE = 'DiagramTool로 이 프로젝트 분석해서 웹으로 열어줘';
const INVOKE_UPDATE_PHRASE = 'DiagramTool로 아키텍처 JSON 갱신해줘';

const AI_CLI_DEFS = [
  { id: 'codex', tool: 'codex', bin: 'codex', label: 'Codex CLI' },
  { id: 'claude', tool: 'claude', bin: 'claude', label: 'Claude Code' },
  { id: 'agy', tool: 'antigravity', bin: 'agy', label: 'Antigravity (agy)' }
];

function parseArgs(argv) {
  const opts = {
    tool: '',
    scope: '',
    dir: '',
    run: null, // true (--run), false (--no-run), null (ask)
    yes: false,
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--yes' || a === '-y') opts.yes = true;
    else if (a === '--run') opts.run = true;
    else if (a === '--no-run') opts.run = false;
    else if (a === '--tool' && argv[i + 1]) opts.tool = argv[++i].toLowerCase();
    else if (a === '--scope' && argv[i + 1]) opts.scope = argv[++i].toLowerCase();
    else if (a === '--dir' && argv[i + 1]) opts.dir = argv[++i];
  }
  return opts;
}

function detectInstalledClis() {
  const isWin = process.platform === 'win32';
  const lookupCmd = isWin ? 'where.exe' : 'which';
  const found = [];

  for (const def of AI_CLI_DEFS) {
    try {
      const res = spawnSync(lookupCmd, [def.bin], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      });
      if (res.status === 0 && res.stdout) {
        const lines = res.stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length) {
          // On Windows, prefer .exe or .cmd over extensionless shims
          const preferred = isWin
            ? (lines.find((l) => /\.exe$/i.test(l)) || lines.find((l) => /\.(cmd|bat)$/i.test(l)) || lines[0])
            : lines[0];
          found.push({ ...def, resolvedPath: preferred });
        }
      }
    } catch {
      // ignore detection error
    }
  }
  return found;
}

function resolveSourceSkillFiles() {
  const candidates = [
    path.join(pkgRoot, 'skills', 'diagramtool'),
    path.join(pkgRoot, 'agent-kit', 'skill')
  ];
  for (const dir of candidates) {
    const skillMd = path.join(dir, 'SKILL.md');
    const schemaRef = path.join(dir, 'references', 'schema-summary.md');
    if (fs.existsSync(skillMd)) {
      return {
        skillMd,
        schemaRef: fs.existsSync(schemaRef) ? schemaRef : null
      };
    }
  }
  throw new Error('패키지 내에서 SKILL.md 원본 파일을 찾지 못했습니다.');
}

function resolveTargetDirs(tool, scope, baseDir) {
  const root = scope === 'global' ? os.homedir() : path.resolve(baseDir || process.cwd());
  const agentsDir = path.join(root, '.agents', 'skills', 'diagramtool');
  const claudeDir = path.join(root, '.claude', 'skills', 'diagramtool');

  if (tool === 'claude') return [claudeDir];
  if (tool === 'codex' || tool === 'antigravity' || tool === 'cursor') return [agentsDir];
  return [agentsDir, claudeDir]; // 'all'
}

function buildCliArgs(cliId, prompt) {
  if (cliId === 'agy') return ['-i', prompt];
  return [prompt];
}

function launchAiCli(cli, prompt, cwd) {
  const args = buildCliArgs(cli.id, prompt);
  const isWin = process.platform === 'win32';
  const targetPath = cli.resolvedPath || cli.bin;

  console.log('');
  console.log(`[RUN] ${cli.label} (${cli.bin}) 실행 중...`);
  console.log(`      작업 폴더: ${cwd}`);
  console.log('');

  let res;
  if (isWin && /\.(cmd|bat)$/i.test(targetPath)) {
    const quotedArgs = args.map((a) => `"${String(a).replace(/"/g, '\\"')}"`);
    res = spawnSync(cli.bin, quotedArgs, {
      stdio: 'inherit',
      cwd,
      shell: true
    });
  } else {
    res = spawnSync(targetPath, args, {
      stdio: 'inherit',
      cwd,
      shell: false
    });
  }

  if (res.error) {
    console.error(`[ERROR] ${cli.bin} 실행 실패: ${res.error.message}`);
    return false;
  }
  return res.status === 0;
}

function pickDefaultCli(detectedClis, selectedTool) {
  if (!detectedClis.length) return null;
  const direct = detectedClis.find((c) => c.tool === selectedTool);
  return direct || detectedClis[0];
}

async function promptSetup(opts, detectedClis) {
  let tool = opts.tool;
  let scope = opts.scope;

  const validTools = new Set(['codex', 'claude', 'antigravity', 'cursor', 'all']);
  const validScopes = new Set(['project', 'global']);

  if (opts.yes) {
    if (!validTools.has(tool)) tool = 'all';
    if (!validScopes.has(scope)) scope = 'project';
    return { tool, scope };
  }

  const rl = readline.createInterface({ input, output });
  try {
    console.log('');
    console.log('=== DiagramTool 원스톱 설치·실행 마법사 ===');
    if (detectedClis.length) {
      console.log(`감지된 AI CLI: ${detectedClis.map((c) => `${c.bin} (${c.label})`).join(', ')}`);
    } else {
      console.log('감지된 AI CLI: 없음 (설치 후 AI 앱에서 직접 실행할 수 있습니다)');
    }
    console.log('');

    if (!validTools.has(tool)) {
      console.log('1. 어떤 AI 도구를 사용하시나요?');
      console.log('   [1] Codex (.agents/skills/diagramtool)');
      console.log('   [2] Claude Code (.claude/skills/diagramtool)');
      console.log('   [3] Antigravity (.agents/skills/diagramtool)');
      console.log('   [4] Cursor (.agents/skills/diagramtool)');
      console.log('   [5] 전체 공통 - 권장 (.agents + .claude 동시 설치)');
      const ans = (await rl.question('선택 (1-5, 기본값 5): ')).trim();
      const map = {
        '1': 'codex',
        '2': 'claude',
        '3': 'antigravity',
        '4': 'cursor',
        '5': 'all',
        '': 'all'
      };
      tool = map[ans] || 'all';
      console.log('');
    }

    if (!validScopes.has(scope)) {
      console.log('2. 어디에 설치할까요?');
      console.log('   [1] 현재 프로젝트 (팀원 공유용, 권장)');
      console.log('   [2] 내 PC 전역 (모든 프로젝트 공통: 홈 디렉터리)');
      const ans = (await rl.question('선택 (1-2, 기본값 1): ')).trim();
      scope = ans === '2' ? 'global' : 'project';
      console.log('');
    }
  } finally {
    rl.close();
  }

  return { tool, scope };
}

async function promptAutoRun(opts, detectedClis, selectedTool) {
  if (opts.run === false) return null;
  if (!detectedClis.length) return null;

  const defaultCli = pickDefaultCli(detectedClis, selectedTool);

  if (opts.run === true) {
    return defaultCli;
  }

  if (opts.yes) {
    return null;
  }

  const rl = readline.createInterface({ input, output });
  try {
    const answer = (await rl.question('지금 바로 이 프로젝트 분석해서 웹으로 열까요? [Y/n] ')).trim().toLowerCase();
    if (answer === 'n' || answer === 'no') {
      return null;
    }

    const direct = detectedClis.find((c) => c.tool === selectedTool);
    if (direct || detectedClis.length === 1) {
      return direct || detectedClis[0];
    }

    console.log('');
    console.log('실행할 AI CLI를 선택하세요:');
    detectedClis.forEach((c, idx) => {
      console.log(`   [${idx + 1}] ${c.label} (${c.bin})`);
    });
    const pick = (await rl.question(`선택 (1-${detectedClis.length}, 기본값 1): `)).trim();
    const pickIdx = parseInt(pick, 10) - 1;
    if (Number.isInteger(pickIdx) && pickIdx >= 0 && pickIdx < detectedClis.length) {
      return detectedClis[pickIdx];
    }
    return detectedClis[0];
  } finally {
    rl.close();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      'Usage: npx github:dino3208/DiagramTool [--tool codex|claude|antigravity|cursor|all] [--scope project|global] [--dir <path>] [--run|--no-run] [--yes]'
    );
    process.exit(0);
  }

  const detectedClis = detectInstalledClis();
  const { skillMd, schemaRef } = resolveSourceSkillFiles();
  const { tool, scope } = await promptSetup(opts, detectedClis);
  const targetDirs = resolveTargetDirs(tool, scope, opts.dir);
  const projectCwd = path.resolve(opts.dir || process.cwd());

  const installedPaths = [];
  for (const destDir of targetDirs) {
    fs.mkdirSync(destDir, { recursive: true });
    const destSkill = path.join(destDir, 'SKILL.md');
    fs.copyFileSync(skillMd, destSkill);
    installedPaths.push(destSkill);

    if (schemaRef) {
      const refDir = path.join(destDir, 'references');
      fs.mkdirSync(refDir, { recursive: true });
      const destRef = path.join(refDir, 'schema-summary.md');
      fs.copyFileSync(schemaRef, destRef);
      installedPaths.push(destRef);
    }
  }

  console.log('[DONE] DiagramTool 스킬 설치가 완료되었습니다.');
  console.log('');
  console.log('설치된 파일:');
  for (const p of installedPaths) {
    console.log(`  - ${p}`);
  }
  console.log('');

  const cliToRun = await promptAutoRun(opts, detectedClis, tool);
  if (cliToRun) {
    launchAiCli(cliToRun, ANALYZE_PROMPT, projectCwd);
    return;
  }

  console.log('사용 방법 (Codex · Claude · Antigravity · Cursor 공통):');
  console.log(`  - 최초 생성: "${INVOKE_CREATE_PHRASE}"`);
  console.log(`  - 코드 갱신: "${INVOKE_UPDATE_PHRASE}"`);
  console.log('');
}

main().catch((err) => {
  console.error(`[ERROR] 설치 실패: ${err?.message || err}`);
  process.exit(1);
});
