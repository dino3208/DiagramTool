#!/usr/bin/env node
/**
 * Architecture JSON Validator CLI
 * Usage: node tools/validate.mjs <path-to-architecture.json> [--strict]
 */

import fs from 'node:fs';
import path from 'node:path';
import { validateArchitecture } from '../js/shared/validator.js';

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const targetArg = args.find((a) => !a.startsWith('-')) || 'data/sample.architecture.json';
const targetPath = path.resolve(process.cwd(), targetArg);

if (!fs.existsSync(targetPath)) {
  console.error(`[ERROR] 파일을 찾을 수 없습니다: ${targetPath}`);
  process.exit(1);
}

let data;
try {
  data = JSON.parse(fs.readFileSync(targetPath, 'utf-8'));
} catch (err) {
  console.error(`[ERROR] JSON 파싱 실패: ${err.message}`);
  process.exit(1);
}

const result = validateArchitecture(data);

console.log(`검증 대상: ${targetPath}`);
console.log(`- Owners: ${result.stats.owners}, Views: ${result.stats.views}, Nodes: ${result.stats.nodes}, Symbols: ${result.stats.symbols}, Tours: ${result.stats.tours ?? 0}`);

if (result.warnings.length) {
  console.log(`\n[WARN] ${result.warnings.length}건:`);
  for (const w of result.warnings) console.log(`  - ${w}`);
}

if (result.errors.length) {
  console.error(`\n[ERROR] ${result.errors.length}건:`);
  for (const e of result.errors) console.error(`  - ${e}`);
  process.exit(1);
}

if (strict && result.warnings.length) {
  console.error('\n[--strict] 경고가 존재하여 실패 처리합니다.');
  process.exit(1);
}

console.log('\n[PASS] 아키텍처 JSON 검증 통과!');
