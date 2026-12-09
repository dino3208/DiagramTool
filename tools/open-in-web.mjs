#!/usr/bin/env node
/**
 * One-shot Local Bridge: Serves a local architecture.json over 127.0.0.1
 * with CORS + Private Network Access headers and opens the DiagramTool Vercel web viewer.
 *
 * Zero external dependencies (Node 20+ built-ins only).
 *
 * Usage:
 *   node tools/open-in-web.mjs <path-to-architecture.json> [options]
 *
 * Options:
 *   --url <baseUrl>   Web viewer base URL (default: https://diagram-tool-rho.vercel.app)
 *   --no-open         Print URL without launching the OS browser (useful for CLI/CI tests)
 *   --timeout <sec>   Max lifetime in seconds before auto-exit (default: 60)
 *   --grace <ms>      Delay in ms after first GET before auto-exit (default: 3000)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const DEFAULT_WEB_URL = 'https://diagram-tool-rho.vercel.app';

function parseArgs(argv) {
  const opts = {
    jsonPath: '',
    webUrl: DEFAULT_WEB_URL,
    noOpen: false,
    timeoutSec: 60,
    graceMs: 3000,
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--no-open') opts.noOpen = true;
    else if (a === '--url' && argv[i + 1]) opts.webUrl = argv[++i];
    else if (a === '--timeout' && argv[i + 1]) opts.timeoutSec = Math.max(5, Number(argv[++i]) || 60);
    else if (a === '--grace' && argv[i + 1]) opts.graceMs = Math.max(100, Number(argv[++i]) || 3000);
    else if (!a.startsWith('-') && !opts.jsonPath) opts.jsonPath = a;
  }
  return opts;
}

function openBrowser(targetUrl) {
  const plat = process.platform;
  try {
    if (plat === 'win32') {
      spawn('cmd', ['/c', 'start', '', targetUrl], { detached: true, stdio: 'ignore' }).unref();
    } else if (plat === 'darwin') {
      spawn('open', [targetUrl], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [targetUrl], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  } catch {
    return false;
  }
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help || !opts.jsonPath) {
  console.log('Usage: node tools/open-in-web.mjs <path-to-architecture.json> [--url <web-url>] [--no-open] [--timeout <sec>] [--grace <ms>]');
  process.exit(opts.help ? 0 : 1);
}

const absJson = path.resolve(process.cwd(), opts.jsonPath);
if (!fs.existsSync(absJson)) {
  console.error(`[ERROR] JSON 파일을 찾을 수 없습니다: ${absJson}`);
  process.exit(1);
}

let payloadBytes;
try {
  const raw = fs.readFileSync(absJson, 'utf-8');
  JSON.parse(raw); // sanity check valid JSON
  payloadBytes = Buffer.from(raw, 'utf-8');
} catch (err) {
  console.error(`[ERROR] 유효한 JSON 파일이 아닙니다: ${err.message}`);
  process.exit(1);
}

let shutdownTimer = null;
let maxTimer = null;
let closing = false;

function scheduleShutdown(delayMs, reason) {
  if (closing) return;
  closing = true;
  clearTimeout(maxTimer);
  shutdownTimer = setTimeout(() => {
    server.close(() => {
      console.log(`[BRIDGE] ${reason}`);
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 500).unref();
  }, delayMs);
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Private-Network': 'true',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Cache-Control': 'no-store'
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders);
    res.end();
    return;
  }

  if (req.method === 'GET' && (urlPath === '/architecture.json' || urlPath === '/')) {
    res.writeHead(200, {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(payloadBytes.length)
    });
    res.end(payloadBytes);
    console.log(`[BRIDGE] Served ${path.basename(absJson)} (${payloadBytes.length} bytes). Auto-closing in ${opts.graceMs}ms...`);
    scheduleShutdown(opts.graceMs, 'JSON 전달 완료로 임시 브리지 서버를 종료했습니다.');
    return;
  }

  res.writeHead(404, { ...corsHeaders, 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.listen(0, '127.0.0.1', () => {
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const localDataUrl = `http://127.0.0.1:${port}/architecture.json`;
  const base = opts.webUrl.replace(/\/+$/, '');
  const targetWebUrl = `${base}/?data=${encodeURIComponent(localDataUrl)}`;

  console.log(`[BRIDGE] Local JSON URL: ${localDataUrl}`);
  console.log(`[BRIDGE] Web Viewer URL: ${targetWebUrl}`);

  if (!opts.noOpen) {
    const opened = openBrowser(targetWebUrl);
    if (!opened) {
      console.log('[BRIDGE] 브라우저 자동 실행에 실패했습니다. 위 Web Viewer URL을 직접 열어주세요.');
    }
  }

  maxTimer = setTimeout(() => {
    console.log(`[BRIDGE] ${opts.timeoutSec}초 타임아웃으로 임시 브리지 서버를 종료합니다.`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  }, opts.timeoutSec * 1000);
});
