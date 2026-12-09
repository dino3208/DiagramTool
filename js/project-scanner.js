/**
 * Browser Project Scanner & Zero-AI Static Architecture Analyzer.
 * Supports File System Access API (showDirectoryPicker) with webkitdirectory fallback.
 */

export const MAX_FILE_BYTES = 1024 * 1024; // 1 MB
export const MAX_SCANNED_FILES = 5000;
export const MAX_AI_CONTEXT_CHARS = 24000;

export const DEFAULT_IGNORE_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '.vs', 'dist', 'build', 'out',
  '.next', '.nuxt', '.output', '.vercel', 'coverage',
  'Library', 'Temp', 'Obj', 'Intermediate', 'Binaries', 'Saved', 'DerivedDataCache',
  '__pycache__', '.venv', 'venv', '.mypy_cache', '.pytest_cache',
  'target', '.idea', '.vscode', '.gradle', '.dart_tool'
]);

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.tiff', '.svg',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp3', '.wav', '.ogg', '.flac', '.mp4', '.mov', '.webm', '.avi',
  '.zip', '.tar', '.gz', '.7z', '.rar', '.bz2',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.exe', '.dll', '.so', '.dylib', '.a', '.lib', '.pdb', '.obj', '.o',
  '.class', '.jar', '.pyc', '.pyo', '.wasm',
  '.uasset', '.umap', '.uexp', '.ubulk', '.pak', '.utoc', '.ucas',
  '.ipch', '.pch', '.suo', '.sdf', '.opensdf',
  '.fbx', '.blend', '.psd', '.tga', '.exr',
  '.sqlite', '.sqlite3', '.db', '.bin', '.dat', '.lock'
]);

const TEXT_CONFIG_EXTS = new Set([
  '.json', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.uproject', '.uplugin', '.csproj', '.xml'
]);

const SOURCE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.rs', '.java', '.kt', '.cs', '.cpp', '.cc', '.c', '.h', '.hpp',
  '.vue', '.svelte', '.rb', '.php', '.swift', '.dart', '.scala', '.lua',
  '.sql', '.graphql', '.proto'
]);

const MANIFEST_NAMES = new Set([
  'package.json', 'tsconfig.json', 'pyproject.toml', 'requirements.txt',
  'go.mod', 'Cargo.toml', 'README.md', 'readme.md', 'vercel.json', 'Dockerfile'
]);

const DOC_EXTS = new Set(['.md', '.markdown', '.txt', '.rst', '.adoc']);
const DOC_PRIORITY_RE = /(?:^|\/)(?:docs?|plans?|specs?|design|arch(?:itecture)?|roadmap|prd|gdd|todo|readme|overview|기획|설계|아키텍처)/i;
const DOC_SKIP_RE = /(?:^|\/)(?:license|copying|notice|changelog|history|code_of_conduct|contributing)(?:\.[^/]+)?$/i;

const OWNER_PALETTE = [
  { id: 'frontend', label: 'Client · UI', shortLabel: 'UI', fill: '#2b1f36', stroke: '#a855f7', text: '#f5f3ff', borderLabel: '#d8b4fe', badgeText: '#ede9fe' },
  { id: 'core', label: 'Core · Domain', shortLabel: 'Core', fill: '#142b25', stroke: '#10b981', text: '#ecfdf5', borderLabel: '#6ee7b7', badgeText: '#d1fae5' },
  { id: 'api', label: 'API · Server', shortLabel: 'API', fill: '#1b263b', stroke: '#60a5fa', text: '#eff6ff', borderLabel: '#93c5fd', badgeText: '#dbeafe' },
  { id: 'infra', label: 'Data · Tools', shortLabel: 'Infra', fill: '#2d2214', stroke: '#f59e0b', text: '#fffbeb', borderLabel: '#fcd34d', badgeText: '#fef3c7' }
];

export function supportsDirectoryPicker() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

function getExt(filePath) {
  const base = filePath.split('/').pop() || '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx).toLowerCase() : '';
}

function isReadableProjectFile(filePath) {
  const name = filePath.split('/').pop() || '';
  const ext = getExt(filePath);
  return SOURCE_EXTS.has(ext) || DOC_EXTS.has(ext) || MANIFEST_NAMES.has(name) || TEXT_CONFIG_EXTS.has(ext);
}

export function getDirWalkPriority(name) {
  const low = String(name || '').toLowerCase();
  if (/^(?:source|src|app|apps|services|packages|core|lib)$/.test(low)) return 0;
  if (/^(?:docs?|plans?|specs?)$/.test(low)) return 1;
  if (/^(?:plugins|config)$/.test(low)) return 2;
  if (/^(?:content|assets|thirdparty|vendor|external)$/.test(low)) return 4;
  return 3;
}

export function isBinaryOrIgnoredFile(filePath, size) {
  const name = filePath.split('/').pop() || '';
  if (name === 'package-lock.json' || name === 'pnpm-lock.yaml' || name === 'yarn.lock') return true;
  if (name.endsWith('.min.js') || name.endsWith('.min.css') || name.endsWith('.map')) return true;
  const ext = getExt(filePath);
  if (BINARY_EXTS.has(ext)) return true;
  if (!isReadableProjectFile(filePath)) return true;
  if (typeof size === 'number' && size > MAX_FILE_BYTES) return true;
  return false;
}

export function compileGitignore(gitignoreText) {
  const matchers = [];
  for (const rawLine of String(gitignoreText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const dirOnly = line.endsWith('/');
    let pat = line.replace(/^\/+/, '').replace(/\/+$/, '');
    if (!pat || pat === '*' || pat === '**') continue;
    const regexStr = pat
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*/g, '.__GLOBSTAR__.')
      .replace(/\*/g, '[^/]*')
      .replace(/\?/g, '[^/]')
      .replace(/\.__GLOBSTAR__\./g, '.*');
    const anchored = line.startsWith('/') || pat.includes('/');
    const re = anchored
      ? new RegExp(`^${regexStr}(?:/.*)?$`)
      : new RegExp(`(?:^|/)${regexStr}(?:/.*)?$`);
    matchers.push({ re, dirOnly });
  }
  return (relPath, isDir = false) => {
    for (const m of matchers) {
      if (m.dirOnly && !isDir && !relPath.includes('/')) continue;
      if (m.re.test(relPath)) return true;
    }
    return false;
  };
}

function looksBinaryContent(text) {
  return /\u0000/.test(text.slice(0, 1024));
}

export async function scanDirectoryHandle(rootHandle) {
  const projectName = rootHandle.name || 'Project';

  let isGitignored = () => false;
  let isUnrealProject = false;
  try {
    for await (const [name, handle] of rootHandle.entries()) {
      if (handle.kind === 'file' && name.endsWith('.uproject')) {
        isUnrealProject = true;
        break;
      }
    }
  } catch {
    // ignore
  }
  try {
    const giHandle = await rootHandle.getFileHandle('.gitignore');
    const giFile = await giHandle.getFile();
    isGitignored = compileGitignore(await giFile.text());
  } catch {
    // no root .gitignore
  }

  const files = [];
  const allPaths = [];
  let skippedCount = 0;

  async function walk(dirHandle, prefix) {
    if (files.length >= MAX_SCANNED_FILES) return;
    const entries = [];
    for await (const pair of dirHandle.entries()) {
      entries.push(pair);
    }
    // Walk Source/src/docs before Plugins/Content so core source files are NEVER cut off
    entries.sort(([nameA, hA], [nameB, hB]) => {
      if (hA.kind === 'directory' && hB.kind === 'directory') {
        const diff = getDirWalkPriority(nameA) - getDirWalkPriority(nameB);
        if (diff !== 0) return diff;
      }
      return nameA.localeCompare(nameB);
    });

    for (const [name, handle] of entries) {
      if (files.length >= MAX_SCANNED_FILES) break;
      const relPath = prefix ? `${prefix}/${name}` : name;

      if (handle.kind === 'directory') {
        // Unreal Content/ contains binary assets (.uasset/.umap), no C++ source
        if (isUnrealProject && name === 'Content' && !prefix) {
          skippedCount++;
          continue;
        }
        if (DEFAULT_IGNORE_DIRS.has(name) || isGitignored(relPath, true)) {
          skippedCount++;
          continue;
        }
        await walk(handle, relPath);
      } else if (handle.kind === 'file') {
        if (isGitignored(relPath, false)) {
          skippedCount++;
          continue;
        }
        const file = await handle.getFile();
        if (isBinaryOrIgnoredFile(relPath, file.size)) {
          skippedCount++;
          continue;
        }
        allPaths.push(relPath);
        const text = await file.text();
        if (looksBinaryContent(text)) {
          skippedCount++;
          continue;
        }
        files.push({
          path: relPath,
          size: file.size,
          lastModified: file.lastModified || 0,
          content: text
        });
      }
    }
  }

  await walk(rootHandle, '');
  const result = analyzeScannedFiles({ projectName, files, allPaths, skippedCount });
  result.rootHandle = rootHandle;
  return result;
}

export async function scanFromDirectoryPicker() {
  if (!supportsDirectoryPicker()) {
    throw new Error('이 브라우저는 폴더 선택 API(showDirectoryPicker)를 지원하지 않습니다.');
  }
  const rootHandle = await window.showDirectoryPicker({ mode: 'read' });
  return scanDirectoryHandle(rootHandle);
}

export async function scanFromFileList(fileList) {
  const rawFiles = Array.from(fileList || []);
  if (!rawFiles.length) throw new Error('선택된 파일이 없습니다.');

  const firstRel = rawFiles[0].webkitRelativePath || rawFiles[0].name;
  const rootPrefix = firstRel.includes('/') ? firstRel.split('/')[0] : '';
  const projectName = rootPrefix || 'Project';

  const normalized = rawFiles.map((file) => {
    const rel = file.webkitRelativePath || file.name;
    const stripped = rootPrefix && rel.startsWith(rootPrefix + '/')
      ? rel.slice(rootPrefix.length + 1)
      : rel;
    return { file, relPath: stripped.replace(/\\/g, '/') };
  });

  let isGitignored = () => false;
  const giEntry = normalized.find((e) => e.relPath === '.gitignore');
  if (giEntry) {
    try {
      isGitignored = compileGitignore(await giEntry.file.text());
    } catch {
      // ignore
    }
  }

  normalized.sort((a, b) => {
    const pA = getDirWalkPriority(a.relPath.split('/')[0]);
    const pB = getDirWalkPriority(b.relPath.split('/')[0]);
    return (pA - pB) || a.relPath.localeCompare(b.relPath);
  });

  const files = [];
  const allPaths = [];
  let skippedCount = 0;

  for (const { file, relPath } of normalized) {
    if (!relPath) continue;
    const parts = relPath.split('/');
    if (parts.slice(0, -1).some((p) => DEFAULT_IGNORE_DIRS.has(p)) || isGitignored(relPath, false)) {
      skippedCount++;
      continue;
    }
    if (isBinaryOrIgnoredFile(relPath, file.size)) {
      skippedCount++;
      continue;
    }
    allPaths.push(relPath);
    if (files.length >= MAX_SCANNED_FILES) {
      skippedCount++;
      continue;
    }
    const text = await file.text();
    if (looksBinaryContent(text)) {
      skippedCount++;
      continue;
    }
    files.push({ path: relPath, size: file.size, content: text });
  }

  return analyzeScannedFiles({ projectName, files, allPaths, skippedCount });
}

export function detectPreset(files) {
  const paths = files.map((f) => f.path);
  const hasExt = (ext) => paths.some((p) => p.endsWith(ext));
  const hasName = (name) => paths.some((p) => p.endsWith('/' + name) || p === name);

  if (hasExt('.uproject') || files.some((f) => /\b(UCLASS|UPROPERTY|UFUNCTION|USTRUCT)\b/.test(f.content))) {
    return 'cpp-unreal';
  }
  if (hasExt('.csproj') && files.some((f) => /\b(MonoBehaviour|UnityEngine|ScriptableObject)\b/.test(f.content))) {
    return 'csharp-unity';
  }
  if (hasName('tsconfig.json') || hasExt('.ts') || hasExt('.tsx') || hasName('package.json')) {
    return 'typescript';
  }
  if (hasName('pyproject.toml') || hasName('requirements.txt') || hasExt('.py')) {
    return 'python';
  }
  if (hasName('go.mod') || hasExt('.go')) {
    return 'go';
  }
  if (hasName('Cargo.toml') || hasExt('.rs')) {
    return 'rust';
  }
  return 'generic';
}

export function extractPrecedingDocComment(lines, declIndex) {
  const collected = [];
  let idx = declIndex - 1;
  let skippedMacros = 0;

  // Walk upward past UE reflection macros (UFUNCTION/UPROPERTY/UCLASS/USTRUCT/UENUM/UINTERFACE) and at most 1 blank line
  while (idx >= 0 && skippedMacros < 5) {
    const t = lines[idx].trim();
    if (!t) {
      if (skippedMacros === 0) { idx--; skippedMacros++; continue; }
      break;
    }
    if (/^(?:UCLASS|UFUNCTION|UPROPERTY|USTRUCT|UENUM|UINTERFACE|GENERATED_BODY|META)\b/.test(t) || /^\[.*\]$/.test(t) || /^@\w+/.test(t)) {
      idx--;
      skippedMacros++;
      continue;
    }
    break;
  }

  if (idx < 0) return '';
  const topLine = lines[idx].trim();

  // Case 1: Block comment ending with */
  if (topLine.endsWith('*/')) {
    let cur = idx;
    while (cur >= 0 && idx - cur < 12) {
      const l = lines[cur].trim();
      collected.unshift(l);
      if (l.startsWith('/*')) break;
      cur--;
    }
    const cleaned = collected
      .map((l) => l.replace(/^\/\*+\s?/, '').replace(/\*+\/$/, '').replace(/^\*+\s?/, '').replace(/^@(?:brief|summary)\s+/i, '').trim())
      .filter((l) => l && !/^@(?:param|return|see|note|deprecated)\b/i.test(l))
      .join(' ');
    return cleaned.slice(0, 220);
  }

  // Case 2: Consecutive single-line comments (// or ///)
  if (topLine.startsWith('//')) {
    let cur = idx;
    while (cur >= 0 && idx - cur < 6) {
      const l = lines[cur].trim();
      if (!l.startsWith('//')) break;
      const body = l.replace(/^\/+\s?/, '').replace(/^@(?:brief|summary)\s+/i, '').trim();
      if (body && !/^[-=*_#]{3,}$/.test(body)) collected.unshift(body);
      cur--;
    }
    return collected.join(' ').slice(0, 220);
  }

  return '';
}

function extractFileDetails(file) {
  const lines = String(file.content || '').split(/\r?\n/);
  const imports = [];
  const symbols = [];
  const ext = getExt(file.path);

  const pushSym = (name, kind, lineNum, sig) => {
    if (!name || name.length < 2 || symbols.length >= 300) return;
    if (symbols.some((s) => s.name === name && s.line === lineNum)) return;
    const doc = extractPrecedingDocComment(lines, lineNum - 1);
    symbols.push({
      name,
      kind,
      line: lineNum,
      file: `${file.path}:${lineNum}`,
      sig: sig.trim().slice(0, 160),
      ...(doc ? { doc } : {})
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('//') || line.startsWith('#!') || line.startsWith('*')) continue;

    // Imports
    let m = line.match(/^import\s+.*?\s+from\s+['"]([^'"]+)['"]/)
      || line.match(/require\(['"]([^'"]+)['"]\)/)
      || line.match(/^#include\s+"([^"]+)"/)
      || line.match(/^from\s+([A-Za-z0-9_.]+)\s+import\s+/)
      || line.match(/^import\s+([A-Za-z0-9_.]+)\s*$/);
    if (m && imports.length < 20) {
      imports.push(m[1]);
    }

    // JS/TS/Java/C#/C++ declarations
    if ((m = line.match(/^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+(?:[A-Z0-9_]+_API\s+)?([A-Za-z_][A-Za-z0-9_]*)/))) {
      pushSym(m[1], 'Class', i + 1, line);
    } else if ((m = line.match(/^(?:export\s+)?interface\s+([A-Za-z_][A-Za-z0-9_]*)/))) {
      pushSym(m[1], 'Interface', i + 1, line);
    } else if ((m = line.match(/^(?:export\s+)?(?:type|enum)\s+(?:class\s+)?([A-Za-z_][A-Za-z0-9_]*)/))) {
      pushSym(m[1], 'Enum / Type', i + 1, line);
    } else if ((m = line.match(/^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/))) {
      pushSym(m[1], 'Function', i + 1, line);
    } else if ((m = line.match(/^export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:\(|async\s*\()/))) {
      pushSym(m[1], 'Function', i + 1, line);
    } else if (ext === '.py' && (m = line.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/))) {
      if (!m[1].startsWith('_')) pushSym(m[1], 'Function', i + 1, line);
    } else if (ext === '.go' && (m = line.match(/^func\s+(?:\([^)]+\)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(/))) {
      pushSym(m[1], 'Function', i + 1, line);
    } else if (ext === '.go' && (m = line.match(/^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)\b/))) {
      pushSym(m[1], m[2] === 'interface' ? 'Interface' : 'Struct', i + 1, line);
    } else if (ext === '.rs' && (m = line.match(/^pub\s+(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)/))) {
      pushSym(m[1], 'Function', i + 1, line);
    } else if (ext === '.rs' && (m = line.match(/^pub\s+(struct|enum|trait)\s+([A-Za-z_][A-Za-z0-9_]*)/))) {
      pushSym(m[2], m[1], i + 1, line);
    } else if ((ext === '.h' || ext === '.hpp') && (m = line.match(/^(?:struct|class)\s+(?:[A-Z0-9_]+_API\s+)?([A-Za-z_][A-Za-z0-9_]*)/))) {
      pushSym(m[1], 'Class / Struct', i + 1, line);
    } else if ((ext === '.cpp' || ext === '.cc') && (m = line.match(/^(?:[A-Za-z0-9_:*&<>]+\s+)+([A-Za-z_][A-Za-z0-9_]*::[A-Za-z_~][A-Za-z0-9_]*)\s*\(/))) {
      pushSym(m[1], 'Method', i + 1, line);
    } else if ((ext === '.h' || ext === '.hpp') && (m = line.match(/^(?:virtual\s+|static\s+|FORCEINLINE\s+)?(?:const\s+)?[A-Za-z_][A-Za-z0-9_:*&<>]*\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;]*\)\s*(?:const)?\s*(?:override)?\s*(?:;|\{)/))) {
      if (!/^(if|for|while|switch|return|DECLARE_|UCLASS|UFUNCTION|UPROPERTY|USTRUCT|UENUM)$/.test(m[1])) {
        pushSym(m[1], 'Method', i + 1, line);
      }
    } else if ((ext === '.h' || ext === '.hpp') && (m = line.match(/^DECLARE_(?:DYNAMIC_)?(?:MULTICAST_)?DELEGATE[^(]*\(\s*([A-Za-z_][A-Za-z0-9_]*)/))) {
      pushSym(m[1], 'Delegate', i + 1, line);
    } else if ((ext === '.h' || ext === '.hpp') && i > 0 && /UPROPERTY\s*\(/.test(lines[i - 1]) && (m = line.match(/\b([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|;)/))) {
      pushSym(m[1], 'Property', i + 1, line);
    } else if ((ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.jsx') && (m = line.match(/^(?:public\s+|private\s+|protected\s+)?(?:static\s+)?(?:async\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{/))) {
      if (!/^(if|for|while|switch|catch|constructor)$/.test(m[1])) {
        pushSym(m[1], 'Method', i + 1, line);
      }
    }
  }

  return {
    path: file.path,
    ext,
    isManifest: MANIFEST_NAMES.has(file.path.split('/').pop() || '') || file.path.endsWith('.uproject'),
    imports,
    symbols
  };
}

export function analyzeScannedFiles({ projectName, files, allPaths, skippedCount }) {
  const preset = detectPreset(files);
  const analyzed = files.map((f) => ({
    ...extractFileDetails(f),
    size: f.size,
    lastModified: f.lastModified || 0,
    rawHead: f.content.slice(0, 1800)
  }));

  const detectedDocs = files
    .filter((f) => {
      const ext = getExt(f.path);
      if (!DOC_EXTS.has(ext)) return false;
      if (DOC_SKIP_RE.test(f.path)) return false;
      return f.content.trim().length >= 30;
    })
    .map((f) => ({
      path: f.path,
      size: f.size,
      priority: DOC_PRIORITY_RE.test(f.path) ? 1 : 0,
      content: f.content.slice(0, 16000)
    }))
    .sort((a, b) => (b.priority - a.priority) || a.path.localeCompare(b.path))
    .slice(0, 20);

  const fileContents = new Map();
  for (const f of files) {
    fileContents.set(f.path, f.content);
  }

  return {
    projectName,
    preset,
    totalScanned: files.length,
    totalDiscovered: allPaths.length,
    skippedCount,
    allPaths: allPaths.slice(0, 300),
    detectedDocs,
    fileContents,
    files: analyzed
  };
}

function sanitizeNodeId(name, used) {
  let base = String(name || 'MOD').replace(/[^A-Za-z0-9_]/g, '_').replace(/^_+/, '') || 'MOD';
  if (/^[0-9]/.test(base)) base = 'M_' + base;
  base = base.slice(0, 20).toUpperCase();
  let id = base;
  let n = 2;
  while (used.has(id) || id === 'END' || id === 'SUBGRAPH') {
    id = `${base}_${n++}`;
  }
  used.add(id);
  return id;
}

function classifyGroupOwner(groupName) {
  const low = groupName.toLowerCase();
  if (/ui|web|client|frontend|pages|components|views|hud|widget|app/.test(low)) return 'frontend';
  if (/api|server|route|controller|gateway|handler|endpoint|session/.test(low)) return 'api';
  if (/db|data|infra|config|schema|tool|script|test|util|lib|shared|common/.test(low)) return 'infra';
  return 'core';
}

function getModuleBucket(filePath) {
  const parts = filePath.split('/');
  if (parts.length === 1) return 'root';
  if ((parts[0] === 'src' || parts[0] === 'Source' || parts[0] === 'app' || parts[0] === 'apps' || parts[0] === 'services' || parts[0] === 'packages') && parts.length >= 3) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0];
}

export function buildStaticArchitecture(scanResult, options = {}) {
  const title = options.title?.trim() || `${scanResult.projectName} Architecture`;
  const groupsMap = new Map();

  for (const f of scanResult.files) {
    if (!SOURCE_EXTS.has(f.ext) && !f.isManifest) continue;
    const bucket = getModuleBucket(f.path);
    if (!groupsMap.has(bucket)) {
      groupsMap.set(bucket, { bucket, files: [], symbols: [], imports: [] });
    }
    const g = groupsMap.get(bucket);
    g.files.push(f);
    g.symbols.push(...f.symbols);
    g.imports.push(...f.imports);
  }

  let groups = Array.from(groupsMap.values())
    .sort((a, b) => (b.files.length + b.symbols.length) - (a.files.length + a.symbols.length));

  if (!groups.length) {
    groups = [{
      bucket: 'root',
      files: scanResult.files.slice(0, 10),
      symbols: [],
      imports: []
    }];
  }

  // Cap at 10 nodes for clean visual layout
  if (groups.length > 10) {
    const primary = groups.slice(0, 9);
    const rest = groups.slice(9);
    const otherBucket = {
      bucket: 'other-modules',
      files: rest.flatMap((r) => r.files),
      symbols: rest.flatMap((r) => r.symbols),
      imports: rest.flatMap((r) => r.imports)
    };
    groups = [...primary, otherBucket];
  }

  const usedNodeIds = new Set();
  const bucketToNodeId = new Map();
  const nodes = {};
  const symbols = {};
  const usedOwnerIds = new Set();

  for (const g of groups) {
    const nid = sanitizeNodeId(g.bucket, usedNodeIds);
    bucketToNodeId.set(g.bucket, nid);
    const ownerId = classifyGroupOwner(g.bucket);
    usedOwnerIds.add(ownerId);

    const uniqueSyms = [];
    const seenSym = new Set();
    for (const s of g.symbols) {
      if (!seenSym.has(s.name)) {
        seenSym.add(s.name);
        uniqueSyms.push(s);
      }
    }

    const topSyms = uniqueSyms.slice(0, 6);
    for (const s of topSyms) {
      if (!symbols[s.name]) {
        symbols[s.name] = {
          kind: s.kind,
          ownerIds: [ownerId],
          file: s.file,
          sig: s.sig,
          how: [`${g.bucket} 모듈에 정의된 ${s.kind} 심볼입니다.`],
          related: topSyms.filter((o) => o.name !== s.name).slice(0, 4).map((o) => o.name)
        };
      }
    }

    const sampleFiles = g.files.slice(0, 5).map((f) => `\`${f.path.split('/').pop()}\``);
    const symTags = topSyms.map((s) => `\`${s.name}\``);

    nodes[nid] = {
      title: g.bucket === 'root' ? `${scanResult.projectName} Root` : g.bucket,
      ownerIds: [ownerId],
      meta: `${g.files.length} files`,
      path: g.bucket === 'root' ? '/' : `${g.bucket}/`,
      summary: `${g.bucket} 영역의 소스 파일 ${g.files.length}개와 주요 선언 ${uniqueSyms.length}개를 정적 분석으로 요약했습니다.`,
      sections: [
        ...(symTags.length ? [{ title: '추출된 주요 심볼', items: [symTags.join(' · ')] }] : []),
        { title: '포함 파일 (상위)', items: sampleFiles.length ? sampleFiles : ['소스 파일 없음'] }
      ]
    };
  }

  // Build inter-module edges based on imports/includes matching bucket names or file names
  const filePathToBucket = new Map();
  for (const g of groups) {
    for (const f of g.files) {
      filePathToBucket.set(f.path, g.bucket);
      const base = f.path.split('/').pop()?.replace(/\.[^.]+$/, '');
      if (base && base.length > 2) filePathToBucket.set(base, g.bucket);
    }
  }

  const edgeSet = new Set();
  const edges = [];
  for (const g of groups) {
    const fromId = bucketToNodeId.get(g.bucket);
    for (const imp of g.imports) {
      const cleanImp = imp.replace(/^\.\//, '').replace(/^\.\.\//g, '');
      let targetBucket = null;

      for (const other of groups) {
        if (other.bucket === g.bucket) continue;
        const shortName = other.bucket.split('/').pop();
        if (cleanImp.includes(other.bucket) || (shortName && shortName.length > 2 && cleanImp.split('/').includes(shortName))) {
          targetBucket = other.bucket;
          break;
        }
      }
      if (!targetBucket) {
        const lastSeg = cleanImp.split('/').pop()?.replace(/\.[^.]+$/, '');
        if (lastSeg && filePathToBucket.has(lastSeg)) {
          const candidate = filePathToBucket.get(lastSeg);
          if (candidate !== g.bucket) targetBucket = candidate;
        }
      }

      if (targetBucket) {
        const toId = bucketToNodeId.get(targetBucket);
        const key = `${fromId}->${toId}`;
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          edges.push(`    ${fromId} -->|"참조"| ${toId}`);
        }
      }
    }
  }

  // Build Mermaid overview code grouped by owner layer
  const byOwner = new Map();
  for (const g of groups) {
    const nid = bucketToNodeId.get(g.bucket);
    const ownerId = classifyGroupOwner(g.bucket);
    if (!byOwner.has(ownerId)) byOwner.set(ownerId, []);
    byOwner.get(ownerId).push({ g, nid });
  }

  const mermaidLines = ['flowchart LR'];
  for (const [ownerId, items] of byOwner.entries()) {
    const ownerMeta = OWNER_PALETTE.find((o) => o.id === ownerId) || OWNER_PALETTE[1];
    mermaidLines.push(`    subgraph SG_${ownerId.toUpperCase()}["${ownerMeta.label}"]`);
    for (const { g, nid } of items) {
      const safeTitle = (g.bucket === 'root' ? 'Root Entry' : g.bucket).replace(/"/g, "'");
      const symPreview = g.symbols.slice(0, 2).map((s) => s.name).join(' · ') || '모듈 구성';
      const line2 = `${g.files.length}개 파일`;
      const line3 = symPreview.replace(/"/g, "'").slice(0, 26);
      mermaidLines.push(`        ${nid}["${safeTitle}<br/>${line2}<br/>${line3}"]:::${ownerId}`);
    }
    mermaidLines.push('    end');
  }
  if (edges.length) {
    mermaidLines.push('');
    mermaidLines.push(...edges.slice(0, 24));
  }

  const owners = OWNER_PALETTE
    .filter((o) => usedOwnerIds.has(o.id))
    .map(({ id, label, shortLabel, fill, stroke, text, borderLabel, badgeText }) => ({
      id,
      label,
      shortLabel,
      isPending: false,
      colors: { fill, stroke, text, borderLabel, badgeText, dashed: false }
    }));

  return {
    schemaVersion: '1.0',
    meta: {
      title,
      subtitle: `정적 코드 스캔 결과 (${scanResult.totalScanned}개 파일 분석) · 박스 클릭 시 심볼 상세 확인`,
      revision: `Static Scan · ${scanResult.preset}`,
      exportPrefix: scanResult.projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'architecture',
      locale: 'ko',
      defaultFlowMode: 'chain',
      pendingToggle: { enabled: false }
    },
    owners,
    syntax: {
      preset: scanResult.preset,
      showLegend: true
    },
    views: [
      {
        id: 'overview',
        tabLabel: '① 모듈 구조 (정적 스캔)',
        filename: 'static-overview',
        mermaidCode: mermaidLines
      }
    ],
    nodes,
    symbols
  };
}

export function buildAiContext(scanResult) {
  const parts = [];
  parts.push(`# Project: ${scanResult.projectName}`);
  parts.push(`Detected Stack / Syntax Preset: ${scanResult.preset}`);
  parts.push(`Files Scanned: ${scanResult.totalScanned} (Skipped: ${scanResult.skippedCount})`);
  parts.push('');
  parts.push('## File Tree (sample)');
  parts.push(scanResult.allPaths.slice(0, 180).join('\n'));
  parts.push('');

  const manifests = scanResult.files.filter((f) => f.isManifest).slice(0, 6);
  if (manifests.length) {
    parts.push('## Manifests & Configs');
    for (const mf of manifests) {
      parts.push(`### ${mf.path}`);
      parts.push(mf.rawHead.slice(0, 1200));
    }
    parts.push('');
  }

  parts.push('## Modules & Extracted Symbols');
  for (const f of scanResult.files) {
    if (!SOURCE_EXTS.has(f.ext)) continue;
    if (!f.symbols.length && !f.imports.length) continue;
    const symList = f.symbols.slice(0, 10).map((s) => `${s.kind}:${s.name} -> ${s.sig}`).join(' | ');
    const impList = f.imports.slice(0, 8).join(', ');
    const line = `- ${f.path}${impList ? ` [imports: ${impList}]` : ''}${symList ? ` [symbols: ${symList}]` : ''}`;
    parts.push(line);
  }

  let text = parts.join('\n');
  if (text.length > MAX_AI_CONTEXT_CHARS) {
    text = text.slice(0, MAX_AI_CONTEXT_CHARS) + '\n... (truncated for token budget)';
  }
  return text;
}

function resolveScannedFilePath(rawFile, fileContents) {
  if (!rawFile || !fileContents || !fileContents.size) return null;
  const cleaned = String(rawFile).replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (fileContents.has(cleaned)) return cleaned;

  const lower = cleaned.toLowerCase();
  for (const key of fileContents.keys()) {
    const kl = key.toLowerCase();
    if (kl === lower || kl.endsWith('/' + lower)) return key;
  }

  const baseName = lower.split('/').pop();
  if (baseName && baseName.includes('.')) {
    for (const key of fileContents.keys()) {
      if (key.toLowerCase().endsWith('/' + baseName) || key.toLowerCase() === baseName) {
        return key;
      }
    }
  }
  return null;
}

function findSymbolLineInText(content, symName) {
  const lines = content.split(/\r?\n/);
  const escaped = symName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declRe = new RegExp(`\\b(?:class|struct|interface|enum|type|function|def|fn|const|let|var|void|bool|auto|async)\\b[^\\n]*\\b${escaped}\\b`);
  for (let i = 0; i < lines.length; i++) {
    if (declRe.test(lines[i])) return i + 1;
  }
  const plainRe = new RegExp(`\\b${escaped}\\b`);
  for (let i = 0; i < lines.length; i++) {
    if (plainRe.test(lines[i])) return i + 1;
  }
  return 1;
}

/**
 * Enriches archData.symbols with exact real source snippets extracted from scanned local files.
 * Zero extra AI tokens and 100% grounded in actual files.
 */
export function attachCodeSnippets(archData, scanResult, { beforeLines = 3, afterLines = 21 } = {}) {
  const fileContents = scanResult?.fileContents;
  if (!archData || !archData.symbols || !fileContents || !fileContents.size) {
    return { attached: 0 };
  }

  let attached = 0;
  for (const [symKey, sym] of Object.entries(archData.symbols)) {
    if (!sym || typeof sym !== 'object') continue;
    const rawFileRef = String(sym.file || '').trim();
    if (!rawFileRef) continue;

    // Parse "path/to/file.ts:48" or "path/to/file.ts"
    const lineMatch = rawFileRef.match(/^(.*?):(\d+)(?:-\d+)?$/);
    const filePart = lineMatch ? lineMatch[1].trim() : rawFileRef;
    let targetLine = lineMatch ? parseInt(lineMatch[2], 10) : null;

    const resolvedPath = resolveScannedFilePath(filePart, fileContents);
    if (!resolvedPath) continue;

    const fullText = fileContents.get(resolvedPath);
    if (!fullText) continue;

    const allLines = fullText.split(/\r?\n/);
    if (!targetLine || targetLine < 1 || targetLine > allLines.length) {
      targetLine = findSymbolLineInText(fullText, symKey);
    }

    const startLine = Math.max(1, targetLine - beforeLines);
    const endLine = Math.min(allLines.length, targetLine + afterLines);
    const code = allLines.slice(startLine - 1, endLine).join('\n');

    sym.file = `${resolvedPath}:${targetLine}`;
    sym.snippet = {
      file: resolvedPath,
      startLine,
      endLine,
      highlightLine: targetLine,
      code
    };
    attached++;
  }

  return { attached };
}

function resolveImportToFilePath(fromPath, imp, allFilePaths) {
  if (!imp) return null;
  const clean = String(imp).replace(/\\/g, '/').replace(/^['"]|['"]$/g, '').trim();
  if (!clean) return null;

  // Relative resolution for ./ or ../
  if (clean.startsWith('./') || clean.startsWith('../')) {
    const baseParts = fromPath.split('/').slice(0, -1);
    for (const seg of clean.split('/')) {
      if (seg === '.' || !seg) continue;
      if (seg === '..') baseParts.pop();
      else baseParts.push(seg);
    }
    const candidate = baseParts.join('/');
    const exact = allFilePaths.find((p) => p === candidate || p.replace(/\.[^.]+$/, '') === candidate);
    if (exact && exact !== fromPath) return exact;
  }

  // Suffix / basename match (handles C++ #include "Core/MMGameMode.h", Python module imports, etc.)
  const normalized = clean.replace(/\./g, '/');
  const lowerClean = clean.toLowerCase();
  const lowerNorm = normalized.toLowerCase();
  const base = lowerClean.split('/').pop();

  for (const p of allFilePaths) {
    if (p === fromPath) continue;
    const pl = p.toLowerCase();
    const plNoExt = pl.replace(/\.[^.]+$/, '');
    if (pl === lowerClean || pl.endsWith('/' + lowerClean) || plNoExt.endsWith('/' + lowerNorm) || plNoExt === lowerNorm) {
      return p;
    }
  }
  if (base && base.includes('.')) {
    for (const p of allFilePaths) {
      if (p === fromPath) continue;
      const pl = p.toLowerCase();
      if (pl.endsWith('/' + base) || pl === base) return p;
    }
  }
  return null;
}

/**
 * Builds a lightweight file-level code index (imports, importedBy, symbols)
 * directly from scanned local files with zero AI token cost.
 */
export function attachCodeIndex(archData, scanResult) {
  if (!archData || !scanResult || !Array.isArray(scanResult.files)) {
    return { indexedFiles: 0 };
  }

  const sourcePriority = (p) => {
    const low = p.toLowerCase();
    if (/^(?:source|src|app|apps|services|packages)\//.test(low)) return 0;
    if (/^plugins\//.test(low)) return 1;
    return 2;
  };
  const sourceFiles = scanResult.files
    .filter((f) => SOURCE_EXTS.has(f.ext))
    .sort((a, b) => (sourcePriority(a.path) - sourcePriority(b.path)) || a.path.localeCompare(b.path))
    .slice(0, 1500);
  const allPaths = sourceFiles.map((f) => f.path);

  const filesMap = {};
  const knownCallableNames = new Set();
  const fileContents = scanResult.fileContents;
  const MAX_EMBEDDED_CODE_BYTES = 8 * 1024 * 1024; // 8 MB total budget for persisted full source
  let embeddedCodeBytes = 0;

  for (const f of sourceFiles) {
    const syms = (f.symbols || []).slice(0, 300).map((s) => {
      const shortName = s.name.includes('::') ? s.name.split('::').pop() : s.name;
      if (shortName && shortName.length >= 3 && !/^(if|for|while|switch|return|new|get|set)$/i.test(shortName)) {
        knownCallableNames.add(shortName);
      }
      return {
        name: s.name,
        kind: s.kind,
        line: s.line || 1,
        sig: s.sig || '',
        ...(s.doc ? { doc: s.doc } : {}),
        calls: []
      };
    });
    const rawCode = fileContents?.get(f.path);
    let embeddedCode;
    if (typeof rawCode === 'string' && embeddedCodeBytes + rawCode.length <= MAX_EMBEDDED_CODE_BYTES) {
      embeddedCode = rawCode;
      embeddedCodeBytes += rawCode.length;
    }
    filesMap[f.path] = {
      imports: [],
      importedBy: [],
      ...(embeddedCode !== undefined ? { code: embeddedCode } : {}),
      symbols: syms
    };
  }

  // Extract static function-to-function calls + trigger/arg/output edge labels
  if (fileContents && knownCallableNames.size) {
    const callTokenRe = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)/g;
    const cleanEdgeText = (s) => String(s || '').replace(/["|<>]/g, '').replace(/\s+/g, ' ').trim();

    const buildCallLabel = (lineText, prevLineText, argsText) => {
      const parts = [];
      // 1) Leading condition (same line or previous line `if (...)`)
      const condMatch = lineText.match(/\bif\s*\(([^)]{1,28})\)/)
        || prevLineText.match(/\bif\s*\(([^)]{1,28})\)\s*\{?\s*$/);
      if (condMatch) {
        parts.push(`조건:${cleanEdgeText(condMatch[1])}`);
      }
      // 2) Passed arguments
      const cleanArgs = cleanEdgeText(argsText);
      if (cleanArgs) {
        parts.push(`(${cleanArgs.slice(0, 20)}${cleanArgs.length > 20 ? '…' : ''})`);
      }
      // 3) Return / assignment output
      const assignMatch = lineText.match(/^(?:const|let|var|auto|bool|int32?|float|F\w+\*?|T\w+<[^>]+>)?\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:await\s+)?/);
      if (assignMatch && !/^(if|for|while|return)$/.test(assignMatch[1])) {
        parts.push(`→ ${assignMatch[1]}`);
      } else if (/^\s*return\b/.test(lineText)) {
        parts.push('→ return');
      }
      return parts.join(' ').slice(0, 34) || '실행';
    };

    for (const f of sourceFiles) {
      const text = fileContents.get(f.path);
      if (!text) continue;
      const lines = text.split(/\r?\n/);
      const syms = filesMap[f.path].symbols;
      for (let i = 0; i < syms.length; i++) {
        const cur = syms[i];
        const selfShort = cur.name.includes('::') ? cur.name.split('::').pop() : cur.name;
        const startIdx = Math.max(0, (cur.line || 1) - 1);
        const nextLine = syms[i + 1]?.line ? syms[i + 1].line - 1 : lines.length;
        const endIdx = Math.min(lines.length, Math.max(startIdx + 1, Math.min(nextLine, startIdx + 90)));

        const foundCalls = new Map(); // callee -> label
        for (let ln = startIdx + 1; ln < endIdx; ln++) {
          const lineText = lines[ln].trim();
          if (!lineText || lineText.startsWith('//') || lineText.startsWith('*')) continue;
          const prevLineText = ln > startIdx + 1 ? lines[ln - 1].trim() : '';
          callTokenRe.lastIndex = 0;
          let m;
          while ((m = callTokenRe.exec(lineText)) !== null) {
            const callee = m[1];
            if (callee === selfShort || callee === cur.name) continue;
            if (knownCallableNames.has(callee) && !foundCalls.has(callee)) {
              foundCalls.set(callee, buildCallLabel(lineText, prevLineText, m[2]));
              if (foundCalls.size >= 30) break;
            }
          }
          if (foundCalls.size >= 30) break;
        }
        cur.calls = Array.from(foundCalls.entries()).map(([name, label]) => ({ name, label }));
      }
    }
  }

  for (const f of sourceFiles) {
    const entry = filesMap[f.path];
    const seenImp = new Set();
    for (const rawImp of (f.imports || [])) {
      const resolved = resolveImportToFilePath(f.path, rawImp, allPaths);
      if (resolved && !seenImp.has(resolved)) {
        seenImp.add(resolved);
        entry.imports.push(resolved);
        if (filesMap[resolved] && !filesMap[resolved].importedBy.includes(f.path)) {
          filesMap[resolved].importedBy.push(f.path);
        }
      }
    }
  }

  archData.codeIndex = { files: filesMap };
  return { indexedFiles: sourceFiles.length };
}

function normalizeSigForStruct(sig) {
  return String(sig || '').replace(/\{[\s\S]*$/, '').replace(/\s+/g, ' ').trim();
}

/**
 * Builds a lightweight snapshot map ({ [path]: { size, lastModified, symHash } })
 * for fast change detection across browser sessions (IndexedDB) or CI runs.
 */
export function buildFileSnapshot(scanResult) {
  const snap = {};
  for (const f of (scanResult?.files || [])) {
    if (!SOURCE_EXTS.has(f.ext)) continue;
    const symHash = `${(f.imports || []).join(',')}|${(f.symbols || []).map((s) => `${s.name}:${normalizeSigForStruct(s.sig)}`).join('|')}`;
    snap[f.path] = {
      size: f.size || 0,
      lastModified: f.lastModified || 0,
      symHash
    };
  }
  return snap;
}

/**
 * Computes incremental diff between a baseline architecture.json (and optional saved fileSnapshot)
 * and a newly scanned folder. Also flags whether structural (files/imports/symbols) changes occurred.
 */
export function computeIncrementalDiff(baseArch, scanResult, savedSnapshot = null) {
  const baseFiles = baseArch?.codeIndex?.files || {};
  const hasBaseCodeIndex = Object.keys(baseFiles).length > 0;
  const hasSnapshot = !!(savedSnapshot && Object.keys(savedSnapshot).length > 0);

  const baseSymbolFiles = new Set();
  for (const sym of Object.values(baseArch?.symbols || {})) {
    const raw = sym?.snippet?.file || sym?.file || '';
    const clean = String(raw).replace(/\\/g, '/').replace(/:\d+(?:-\d+)?$/, '').replace(/^\/+/, '').trim();
    if (clean) baseSymbolFiles.add(clean);
  }

  const currentSourceFiles = (scanResult?.files || []).filter((f) => SOURCE_EXTS.has(f.ext));
  const currentPaths = new Set(currentSourceFiles.map((f) => f.path));

  const added = [];
  const modified = [];
  const unchanged = [];
  const deleted = [];
  let hasStructuralChanges = false;

  for (const f of currentSourceFiles) {
    if (hasBaseCodeIndex || hasSnapshot) {
      const prevIdx = baseFiles[f.path];
      const prevSnap = savedSnapshot?.[f.path];
      if (!prevIdx && !prevSnap) {
        added.push(f);
        hasStructuralChanges = true;
      } else {
        const curCode = scanResult.fileContents?.get(f.path);
        const curSymHash = `${(f.imports || []).join(',')}|${(f.symbols || []).map((s) => `${s.name}:${normalizeSigForStruct(s.sig)}`).join('|')}`;

        let isChanged = false;
        let isStructChanged = false;

        if (prevSnap) {
          if (prevSnap.symHash && prevSnap.symHash !== curSymHash) {
            isChanged = true;
            isStructChanged = true;
          } else if (prevSnap.size !== (f.size || 0) || (prevSnap.lastModified && f.lastModified && prevSnap.lastModified !== f.lastModified)) {
            isChanged = true;
          }
        }
        if (prevIdx) {
          if (typeof prevIdx.code === 'string' && typeof curCode === 'string') {
            if (prevIdx.code !== curCode) isChanged = true;
          }
          const prevSymSig = (prevIdx.symbols || []).map((s) => `${s.name}:${normalizeSigForStruct(s.sig)}`).join('|');
          const curSymSig = (f.symbols || []).map((s) => `${s.name}:${normalizeSigForStruct(s.sig)}`).join('|');
          if (prevSymSig !== curSymSig) {
            isChanged = true;
            isStructChanged = true;
          }
        }

        if (isStructChanged) hasStructuralChanges = true;
        if (isChanged) modified.push(f);
        else unchanged.push(f);
      }
    } else {
      if (!baseSymbolFiles.has(f.path)) {
        added.push(f);
        hasStructuralChanges = true;
      } else {
        unchanged.push(f);
      }
    }
  }

  const prevPathPool = new Set([
    ...Object.keys(baseFiles),
    ...Object.keys(savedSnapshot || {})
  ]);
  if (hasBaseCodeIndex || hasSnapshot) {
    for (const prevPath of prevPathPool) {
      if (!currentPaths.has(prevPath)) {
        deleted.push(prevPath);
        hasStructuralChanges = true;
      }
    }
  }

  return {
    hasBaseCodeIndex: hasBaseCodeIndex || hasSnapshot,
    hasStructuralChanges,
    added,
    modified,
    deleted,
    unchanged
  };
}

/**
 * Builds a compact incremental update context (baseline skeleton + only changed/added/deleted files).
 */
export function buildUpdateContext(baseArch, diff, scanResult) {
  const parts = [];
  parts.push(`# Incremental Update Context: ${scanResult?.projectName || baseArch?.meta?.title || 'Project'}`);
  parts.push(`Detected Stack: ${scanResult?.preset || baseArch?.syntax?.preset || 'generic'}`);
  parts.push(`Diff Summary: Added=${diff.added.length}, Modified=${diff.modified.length}, Deleted=${diff.deleted.length}, Unchanged=${diff.unchanged.length}`);
  parts.push('');

  // 1) Compact baseline skeleton (strip codeIndex & snippets!)
  const skeleton = {
    meta: baseArch?.meta || {},
    owners: (baseArch?.owners || []).map((o) => ({ id: o.id, label: o.label, isPending: !!o.isPending })),
    views: (baseArch?.views || []).map((v) => ({
      id: v.id,
      tabLabel: v.tabLabel,
      mermaidCode: Array.isArray(v.mermaidCode) ? v.mermaidCode : String(v.mermaidCode || '').split(/\r?\n/)
    })),
    nodeIdsAndTitles: Object.fromEntries(
      Object.entries(baseArch?.nodes || {}).map(([k, v]) => [k, v?.title || v?.extends || k])
    ),
    existingSymbolKeys: Object.keys(baseArch?.symbols || {})
  };
  parts.push('## Existing Architecture Skeleton (KEEP untouched items as-is)');
  parts.push(JSON.stringify(skeleton).slice(0, 12000));
  parts.push('');

  if (diff.deleted.length) {
    parts.push('## Deleted Files');
    parts.push(diff.deleted.slice(0, 40).join('\n'));
    parts.push('');
  }

  const formatFileLine = (f) => {
    const symList = (f.symbols || []).slice(0, 14).map((s) => `${s.kind}:${s.name} -> ${s.sig}`).join(' | ');
    const impList = (f.imports || []).slice(0, 8).join(', ');
    return `- ${f.path}${impList ? ` [imports: ${impList}]` : ''}${symList ? ` [symbols: ${symList}]` : ''}`;
  };

  if (diff.added.length) {
    parts.push('## Added Files');
    for (const f of diff.added.slice(0, 50)) parts.push(formatFileLine(f));
    parts.push('');
  }

  if (diff.modified.length) {
    parts.push('## Modified Files');
    for (const f of diff.modified.slice(0, 50)) parts.push(formatFileLine(f));
    parts.push('');
  }

  let text = parts.join('\n');
  if (text.length > MAX_AI_CONTEXT_CHARS) {
    text = text.slice(0, MAX_AI_CONTEXT_CHARS) + '\n... (truncated for token budget)';
  }
  return text;
}

/**
 * Merges a partial AI update patch (or full architecture JSON) onto a baseline architecture JSON.
 */
export function applyArchitecturePatch(baseArch, patch) {
  if (!patch || typeof patch !== 'object') return baseArch;

  // If AI returned a full complete architecture JSON, preserve base codeIndex/defaults and use it
  if (patch.schemaVersion && patch.meta && Array.isArray(patch.owners) && Array.isArray(patch.views) && patch.nodes && Object.keys(patch.nodes).length >= Object.keys(baseArch?.nodes || {}).length * 0.7) {
    return { ...patch };
  }

  const merged = JSON.parse(JSON.stringify(baseArch || {}));
  merged.schemaVersion = merged.schemaVersion || '1.0';

  if (patch.meta && typeof patch.meta === 'object') {
    merged.meta = { ...(merged.meta || {}), ...patch.meta };
  }

  if (Array.isArray(patch.owners) && patch.owners.length) {
    const byId = new Map((merged.owners || []).map((o) => [o.id, o]));
    for (const o of patch.owners) {
      if (o && o.id) byId.set(o.id, { ...(byId.get(o.id) || {}), ...o });
    }
    merged.owners = Array.from(byId.values());
  }

  if (Array.isArray(patch.views) && patch.views.length) {
    const viewOrder = (merged.views || []).map((v) => v.id);
    const byId = new Map((merged.views || []).map((v) => [v.id, v]));
    for (const v of patch.views) {
      if (!v || !v.id) continue;
      if (!byId.has(v.id)) viewOrder.push(v.id);
      byId.set(v.id, { ...(byId.get(v.id) || {}), ...v });
    }
    merged.views = viewOrder.map((id) => byId.get(id)).filter(Boolean);
  }

  merged.nodes = merged.nodes || {};
  if (Array.isArray(patch.removeNodes)) {
    for (const id of patch.removeNodes) delete merged.nodes[id];
  }
  if (patch.nodes && typeof patch.nodes === 'object') {
    for (const [nid, val] of Object.entries(patch.nodes)) {
      if (val === null) delete merged.nodes[nid];
      else merged.nodes[nid] = { ...(merged.nodes[nid] || {}), ...val };
    }
  }

  merged.symbols = merged.symbols || {};
  if (Array.isArray(patch.removeSymbols)) {
    for (const k of patch.removeSymbols) delete merged.symbols[k];
  }
  if (patch.symbols && typeof patch.symbols === 'object') {
    for (const [sk, val] of Object.entries(patch.symbols)) {
      if (val === null) delete merged.symbols[sk];
      else merged.symbols[sk] = { ...(merged.symbols[sk] || {}), ...val };
    }
  }

  return merged;
}
