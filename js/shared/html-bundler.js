/**
 * Shared Standalone HTML Bundler (Browser & Node.js compatible).
 * Strips studio/generator UI blocks so exported HTML is a pure self-contained viewer.
 */

export const PURE_VIEWER_MODULES = [
  'theme-registry.js',
  'hover-glossary.js',
  'syntax-highlighter.js',
  'flow-highlighter.js',
  'exporter.js',
  'diagram-renderer.js',
  'detail-panel.js',
  'code-explorer.js',
  'tour-stage.js',
  'tour-player.js',
  'main.js'
];

const moduleFileToVar = (file) => '__mod_' + file.replace(/[^A-Za-z0-9]/g, '_');

function transformModule(filename, code) {
  const varName = moduleFileToVar(filename);
  const exportsList = [];

  const body = String(code || '')
    .replace(/^\s*import\s*\{([\s\S]*?)\}\s*from\s*'\.\/([^']+)';\s*$/gm, (_, specifiers, relFile) => {
      const targetVar = moduleFileToVar(relFile);
      const cleaned = specifiers.replace(/\s+as\s+/g, ': ');
      return `const {${cleaned}} = ${targetVar};`;
    })
    .replace(/^\s*export\s+(async\s+)?function\s+([A-Za-z0-9_]+)/gm, (_, asyncKw, name) => {
      exportsList.push(name);
      return `${asyncKw || ''}function ${name}`;
    })
    .replace(/^\s*export\s+class\s+([A-Za-z0-9_]+)/gm, (_, name) => {
      exportsList.push(name);
      return `class ${name}`;
    })
    .replace(/^\s*export\s+(const|let|var)\s+([A-Za-z0-9_]+)/gm, (_, decl, name) => {
      exportsList.push(name);
      return `${decl} ${name}`;
    });

  if (filename === 'main.js') {
    return `(async () => {\n${body}\n})();`;
  }

  return `const ${varName} = (() => {\n${body}\nreturn { ${exportsList.join(', ')} };\n})();`;
}

export function stripStudioBlocks(html) {
  return String(html || '')
    .replace(/<!--\s*STUDIO:START\s*-->[\s\S]*?<!--\s*STUDIO:END\s*-->/g, '')
    .replace(/<link[^>]*href="\.\/css\/studio\.css"[^>]*\/?>/gi, '')
    .replace(/<script[^>]*src="\.\/js\/studio\.js"[^>]*><\/script>/gi, '');
}

export function assembleStandaloneHtml({ htmlTemplate, cssContent, modulesMap, data }) {
  const bundledJs = PURE_VIEWER_MODULES
    .map((f) => `// === ${f} ===\n${transformModule(f, modulesMap[f] || '')}`)
    .join('\n\n');

  const safeJson = JSON.stringify(data).replace(/<\/script/gi, '<\\/script');
  let outputHtml = stripStudioBlocks(htmlTemplate);

  outputHtml = outputHtml
    .replace(
      /<link[^>]*href="\.\/css\/viewer\.css"[^>]*\/?>/i,
      () => `<style>\n${cssContent}\n  </style>`
    )
    .replace(
      /<script[^>]*src="\.\/js\/main\.js"[^>]*><\/script>/i,
      () => `<script>\n    window.__ARCH_DATA__ = ${safeJson};\n  </script>\n  <script type="module">\n${bundledJs}\n  </script>`
    );

  return outputHtml;
}
