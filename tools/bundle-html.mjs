#!/usr/bin/env node
/**
 * Bundles index.html + css/viewer.css + pure viewer js/*.js + <architecture.json>
 * into a single self-contained HTML file usable via file:// double-click.
 *
 * Usage: node tools/bundle-html.mjs <data-json-path> [output-html-path]
 */

import fs from 'node:fs';
import path from 'node:path';
import { PURE_VIEWER_MODULES, assembleStandaloneHtml } from '../js/shared/html-bundler.js';

const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const args = process.argv.slice(2);
const dataArg = args[0] || 'data/sample.architecture.json';
const dataPath = path.resolve(process.cwd(), dataArg);

if (!fs.existsSync(dataPath)) {
  console.error(`[ERROR] JSON 파일을 찾을 수 없습니다: ${dataPath}`);
  process.exit(1);
}

const parsed = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));
const defaultBase = parsed.meta?.exportPrefix || path.basename(dataPath, '.json');
const outArg = args[1] || path.join('dist', `${defaultBase}.html`);
const outPath = path.resolve(process.cwd(), outArg);

const htmlTemplate = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf-8');
const cssContent = fs.readFileSync(path.join(rootDir, 'css', 'viewer.css'), 'utf-8');

const modulesMap = {};
for (const file of PURE_VIEWER_MODULES) {
  modulesMap[file] = fs.readFileSync(path.join(rootDir, 'js', file), 'utf-8');
}

const outputHtml = assembleStandaloneHtml({
  htmlTemplate,
  cssContent,
  modulesMap,
  data: parsed
});

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, outputHtml, 'utf-8');

console.log(`[DONE] 단일 공유용 HTML 생성 완료: ${outPath}`);
