/**
 * Normalizes GitHub repo shorthand, GitHub blob/tree URLs, or direct JSON URLs
 * into a fetchable Raw JSON URL for the DiagramTool web viewer.
 */

export function normalizeArchitectureUrl(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) {
    return { error: 'GitHub 레포지토리(owner/repo) 또는 JSON URL을 입력하세요.' };
  }

  // 1) Full HTTP(S) URL
  if (/^https?:\/\//i.test(input)) {
    let parsed;
    try {
      parsed = new URL(input);
    } catch {
      return { error: '올바른 URL 형식이 아닙니다.' };
    }

    const host = parsed.hostname.toLowerCase();
    if (host === 'github.com' || host === 'www.github.com') {
      const parts = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
      if (parts.length < 2) {
        return { error: 'GitHub URL에 owner/repo 경로가 포함되어야 합니다.' };
      }
      const owner = parts[0];
      const repo = parts[1].replace(/\.git$/i, '');

      // https://github.com/owner/repo/blob/<branch>/<path...>
      if (parts[2] === 'blob' && parts.length >= 5) {
        const branch = parts[3];
        const filePath = parts.slice(4).join('/');
        return {
          url: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`,
          label: `${owner}/${repo}@${branch}:${filePath}`
        };
      }

      // https://github.com/owner/repo/tree/<branch>[/<subpath...>]
      if (parts[2] === 'tree' && parts.length >= 4) {
        const branch = parts[3];
        const sub = parts.slice(4).join('/');
        const filePath = !sub
          ? 'docs/architecture.json'
          : (sub.endsWith('.json') ? sub : `${sub}/architecture.json`);
        return {
          url: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`,
          label: `${owner}/${repo}@${branch}:${filePath}`
        };
      }

      // https://github.com/owner/repo
      return {
        url: `https://raw.githubusercontent.com/${owner}/${repo}/main/docs/architecture.json`,
        label: `${owner}/${repo}@main:docs/architecture.json`
      };
    }

    // Any other direct HTTPS/HTTP JSON URL (e.g., raw.githubusercontent.com)
    return {
      url: parsed.toString(),
      label: parsed.hostname + parsed.pathname
    };
  }

  // 2) Shorthand: owner/repo[@branch][/path/to/file.json]
  const clean = input.replace(/^\/+|\/+$/g, '');
  const m = clean.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:@([A-Za-z0-9_./-]+?))?(?:\/(.+))?$/);
  if (!m) {
    return { error: '형식 예: owner/repo, owner/repo@main, 또는 https://raw.githubusercontent.com/.../architecture.json' };
  }
  const owner = m[1];
  const repo = m[2].replace(/\.git$/i, '');
  const branch = m[3] || 'main';
  let filePath = m[4] || 'docs/architecture.json';
  if (!filePath.endsWith('.json')) {
    filePath = `${filePath.replace(/\/+$/, '')}/architecture.json`;
  }

  return {
    url: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`,
    label: `${owner}/${repo}@${branch}:${filePath}`
  };
}
