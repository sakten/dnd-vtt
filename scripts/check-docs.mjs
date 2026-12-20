import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();

const STRUCTURAL = new Set(['README.md', 'ARCHITECTURE.md', 'AUTOMATION.md', 'REFACTOR.md', 'ROADMAP.md', 'TODO.md']);
const STRUCTURAL_LIMITS = { bytes: 10000, lines: 150, line: 300 };
const BACKLOG_LIMITS = { bytes: 30000, lines: 200, line: 2000 };
const DOCS_LIMITS = { bytes: 20000, lines: 300, line: 500 };
const AUDIT_LIMITS = { bytes: 50000, lines: 400, line: 600 };
const ROOT_EXTRA_LIMITS = { bytes: 30000, lines: 300, line: 500 };
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', 'artifacts', 'test-images']);

const toPosix = (value) => value.split(sep).join('/');

function listTrackedMarkdown(root) {
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--', '*.md'], { cwd: root, encoding: 'utf8' });
    return out
      .split('\0')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map(toPosix);
  } catch {
    return walkMarkdown(root, root);
  }
}

function walkMarkdown(root, dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.') continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      out.push(...walkMarkdown(root, join(dir, entry.name)));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(toPosix(relative(root, join(dir, entry.name))));
    }
  }
  return out;
}

function limitsFor(rel) {
  if (STRUCTURAL.has(rel)) return STRUCTURAL_LIMITS;
  if (rel.startsWith('docs/backlog/')) return BACKLOG_LIMITS;
  if (rel.startsWith('docs/')) return DOCS_LIMITS;
  if (rel.startsWith('audits/')) return AUDIT_LIMITS;
  return ROOT_EXTRA_LIMITS;
}

function checkSize(root, rel, failures) {
  const limits = limitsFor(rel);
  const file = join(root, rel);
  const bytes = statSync(file).size;
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const maxLine = Math.max(...lines.map((line) => line.length));
  if (limits.bytes && bytes > limits.bytes) failures.push(`${rel}: ${bytes} bytes > ${limits.bytes}`);
  if (limits.lines && lines.length > limits.lines) failures.push(`${rel}: ${lines.length} lines > ${limits.lines}`);
  if (limits.line && maxLine > limits.line) failures.push(`${rel}: line ${maxLine} > ${limits.line}`);
}

/** Маскирует code-блоки и inline-код, сохраняя номера строк. */
function maskCode(body) {
  const lines = body.split(/\r?\n/);
  let inFence = false;
  let fence = '';
  return lines
    .map((line) => {
      const trimmed = line.trimStart();
      const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
      if (!inFence && fenceMatch) {
        inFence = true;
        fence = fenceMatch[1];
        return '';
      }
      if (inFence) {
        if (trimmed.startsWith(fence) && trimmed.slice(fence.length).trim() === '') inFence = false;
        return '';
      }
      return line.replace(/`[^`]*`/g, (match) => ' '.repeat(match.length));
    })
    .join('\n');
}

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

function slugify(title) {
  return title
    .trim()
    .toLowerCase()
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

function headingsOf(body) {
  const masked = maskCode(body);
  const anchors = new Set();
  const counts = new Map();
  for (const line of masked.split('\n')) {
    const match = line.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/);
    if (match) {
      const base = slugify(match[1]);
      if (!base) continue;
      const count = counts.get(base) ?? 0;
      counts.set(base, count + 1);
      anchors.add(count === 0 ? base : `${base}-${count}`);
    }
    for (const html of line.matchAll(/<a\s+(?:name|id)=["']([^"']+)["']/g)) anchors.add(html[1]);
  }
  return anchors;
}

function cleanLinkTarget(raw) {
  return raw
    .trim()
    .replace(/\s+(?:"[^"]*"|'[^']*')$/, '')
    .replace(/^<|>$/g, '');
}

function parseLinks(masked) {
  const links = [];
  for (const match of masked.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    links.push({ raw: cleanLinkTarget(match[1] ?? ''), index: match.index ?? 0 });
  }
  return links;
}

function decodePath(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function checkLinksAndAnchors(root, files, bodies, failures) {
  const headingCache = new Map();
  const anchorsOf = (absFile) => {
    if (!headingCache.has(absFile)) {
      const body = existsSync(absFile) ? readFileSync(absFile, 'utf8') : '';
      headingCache.set(absFile, headingsOf(body));
    }
    return headingCache.get(absFile);
  };
  const edges = new Map(files.map((rel) => [rel, new Set()]));
  for (const rel of files) {
    const body = bodies.get(rel);
    const masked = maskCode(body);
    const file = join(root, rel);
    for (const link of parseLinks(masked)) {
      const raw = link.raw;
      if (!raw || /^(https?:|mailto:|tel:|data:)/.test(raw)) continue;
      const line = lineAt(masked, link.index);
      const [pathPart, ...anchorParts] = raw.split('#');
      const targetPath = decodePath(pathPart ?? '');
      const anchor = decodePath(anchorParts.join('#'));
      if (!targetPath) {
        if (anchor && !anchorsOf(file).has(anchor)) {
          failures.push(`${rel}:${line}: missing anchor #${anchor}`);
        }
        continue;
      }
      const abs = resolve(dirname(file), targetPath);
      if (!existsSync(abs)) {
        failures.push(`${rel}:${line}: missing link ${raw}`);
        continue;
      }
      const targetRel = toPosix(relative(root, abs));
      if (edges.has(rel) && edges.has(targetRel)) edges.get(rel).add(targetRel);
      if (anchor && targetRel.endsWith('.md') && !anchorsOf(abs).has(anchor)) {
        failures.push(`${rel}:${line}: missing anchor ${raw}`);
      }
    }
  }
  return edges;
}

const PATH_ROOTS = new Set(['client', 'server', 'shared', 'scripts', 'docs', 'audits']);
const ROOT_PATH_RE =
  /^(?:(?:README|ARCHITECTURE|AUTOMATION|REFACTOR|ROADMAP|TODO|HANDOFF|DEPLOY|AGENTS|ISSUES_RELEASE|PLAN|SESSION)\.md|package(?:-lock)?\.json|tsconfig(?:\.[\w-]+)?\.json|eslint\.config\.\w+|vite\.config\.\w+|vitest(?:\.\w+)?\.config\.\w+|Dockerfile|\.gitignore)$/;
const SNAPSHOT_DOC_RE = /^(?:HANDOFF\.md|audit_todo\.md|audits\/)/;

const sharedExportsCache = new Map();
function sharedExportExists(root, subpath) {
  if (!sharedExportsCache.has(root)) {
    try {
      sharedExportsCache.set(root, JSON.parse(readFileSync(join(root, 'shared', 'package.json'), 'utf8')).exports ?? {});
    } catch {
      sharedExportsCache.set(root, {});
    }
  }
  const exports = sharedExportsCache.get(root);
  const entry = exports[`./${subpath}`];
  const target = typeof entry === 'string' ? entry : entry?.import ?? entry?.types;
  return typeof target === 'string' && existsSync(resolve(root, 'shared', target));
}

function checkBacktickPaths(root, files, bodies, failures) {
  for (const rel of files) {
    if (SNAPSHOT_DOC_RE.test(rel)) continue;
    const lines = bodies.get(rel).split(/\r?\n/);
    let inFence = false;
    let fence = '';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trimStart();
      const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
      if (!inFence && fenceMatch) {
        inFence = true;
        fence = fenceMatch[1];
        continue;
      }
      if (inFence) {
        if (trimmed.startsWith(fence) && trimmed.slice(fence.length).trim() === '') inFence = false;
        continue;
      }
      for (const match of line.matchAll(/`([^`]+)`/g)) {
        let token = (match[1] ?? '').trim();
        if (!token || /\s/.test(token)) continue;
        if (/^(https?:|mailto:|tel:|npm\b|npx\b|git\b|node\b)/.test(token)) continue;
        if (/[*<>{}?=|'"]/.test(token) || token.includes('...') || token.includes('…')) continue;
        token = token.replace(/:\d+(?:-\d+)?$/, '');
        if (token.includes('#')) token = token.split('#')[0];
        if (!token || token.startsWith('/') || token.includes('\\')) continue;
        const rootName = token.split('/')[0];
        const isPath = token.includes('/')
          ? PATH_ROOTS.has(rootName)
          : ROOT_PATH_RE.test(token);
        if (!isPath) continue;
        if (token.startsWith('shared/') && sharedExportExists(root, token.slice('shared/'.length))) continue;
        const abs = resolve(root, token);
        if (!existsSync(abs)) {
          failures.push(`${rel}:${i + 1}: missing backtick path ${token}`);
        }
      }
    }
  }
}

function checkOrphans(files, edges, failures) {
  const entries = new Set(['README.md', 'ARCHITECTURE.md', 'AUTOMATION.md', 'REFACTOR.md', 'ROADMAP.md', 'TODO.md', 'docs/README.md']);
  const reachable = new Set();
  const queue = [...entries].filter((entry) => files.includes(entry));
  for (const entry of queue) reachable.add(entry);
  while (queue.length) {
    const current = queue.shift();
    for (const next of edges.get(current) ?? []) {
      if (reachable.has(next)) continue;
      reachable.add(next);
      queue.push(next);
    }
  }
  for (const rel of files) {
    if (!reachable.has(rel)) failures.push(`${rel}: orphan document (not reachable from index docs)`);
  }
}

export function checkDocs({ root = ROOT, files = listTrackedMarkdown(root) } = {}) {
  const failures = [];
  const bodies = new Map();
  for (const rel of files) {
    checkSize(root, rel, failures);
    bodies.set(rel, readFileSync(join(root, rel), 'utf8'));
  }
  const edges = checkLinksAndAnchors(root, files, bodies, failures);
  checkBacktickPaths(root, files, bodies, failures);
  checkOrphans(files, edges, failures);
  const todoPath = join(root, 'TODO.md');
  if (files.includes('TODO.md') && existsSync(todoPath)) {
    const todo = readFileSync(todoPath, 'utf8');
    const activeTodos = (todo.match(/^- \[ \]/gm) ?? []).length;
    if (activeTodos > 10) failures.push(`TODO.md: ${activeTodos} active items > 10`);
    if (/^- \[x\]/im.test(todo)) failures.push('TODO.md: completed items are not allowed');
  }
  return [...new Set(failures)];
}

function main() {
  const files = listTrackedMarkdown(ROOT);
  const failures = checkDocs({ root: ROOT, files });
  if (failures.length) {
    console.error('docs check failed:');
    for (const failure of failures.slice(0, 80)) console.error(`- ${failure}`);
    if (failures.length > 80) console.error(`... and ${failures.length - 80} more`);
    process.exit(1);
  }
  console.log(`docs check OK (${files.length} files)`);
}

const isDirect = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isDirect) main();
