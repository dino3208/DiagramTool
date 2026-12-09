#!/usr/bin/env node
/**
 * DiagramTool AI Skill Interactive Setup Wizard (Zero external dependencies, Node 20+ ESM)
 *
 * Usage:
 *   npx github:dino3208/DiagramTool
 *   node tools/install-skill.mjs [--tool antigravity|claude|cursor|all] [--scope project|global] [--dir <path>] [--yes]
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const pkgRoot = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '..'
);

function parseArgs(argv) {
  const opts = {
    tool: '',
    scope: '',
    dir: '',
    yes: false,
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--yes' || a === '-y') opts.yes = true;
    else if (a === '--tool' && argv[i + 1]) opts.tool = argv[++i].toLowerCase();
    else if (a === '--scope' && argv[i + 1]) opts.scope = argv[++i].toLowerCase();
    else if (a === '--dir' && argv[i + 1]) opts.dir = argv[++i];
  }
  return opts;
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
  if (tool === 'antigravity' || tool === 'cursor') return [agentsDir];
  return [agentsDir, claudeDir]; // 'all'
}

async function promptChoices(opts) {
  let tool = opts.tool;
  let scope = opts.scope;

  const validTools = new Set(['antigravity', 'claude', 'cursor', 'all']);
  const validScopes = new Set(['project', 'global']);

  if (opts.yes) {
    if (!validTools.has(tool)) tool = 'all';
    if (!validScopes.has(scope)) scope = 'project';
    return { tool, scope };
  }

  const rl = readline.createInterface({ input, output });
  try {
    console.log('');
    console.log('=== DiagramTool AI 스킬 설치 마법사 ===');
    console.log('');

    if (!validTools.has(tool)) {
      console.log('1. 어떤 AI 도구를 사용하시나요?');
      console.log('   [1] Antigravity (.agents/skills/diagramtool)');
      console.log('   [2] Claude Code (.claude/skills/diagramtool)');
      console.log('   [3] Cursor (.agents/skills/diagramtool)');
      console.log('   [4] 전체 공통 - 권장 (.agents + .claude 동시 설치)');
      const ans = (await rl.question('선택 (1-4, 기본값 4): ')).trim();
      const map = { '1': 'antigravity', '2': 'claude', '3': 'cursor', '4': 'all', '': 'all' };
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

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('Usage: npx github:dino3208/DiagramTool [--tool antigravity|claude|cursor|all] [--scope project|global] [--dir <path>] [--yes]');
    process.exit(0);
  }

  const { skillMd, schemaRef } = resolveSourceSkillFiles();
  const { tool, scope } = await promptChoices(opts);
  const targetDirs = resolveTargetDirs(tool, scope, opts.dir);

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
  console.log('사용 방법:');
  console.log('  프로젝트가 열린 AI 에이전트 채팅창에 아래 문구를 입력하세요:');
  console.log('  "/diagramtool로 분석해서 웹으로 열어줘"');
  console.log('');
}

main().catch((err) => {
  console.error(`[ERROR] 설치 실패: ${err?.message || err}`);
  process.exit(1);
});
