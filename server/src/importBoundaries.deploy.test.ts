import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * P2-03: graph-check границ слоёв. Проверяет не только bare-импорты, но и
 * относительные пути, а также root `shared`, в который не должны вернуться rules/compiler.
 */

const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const sourceDirs = ['shared/src', 'server/src', 'client/src'];

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function specifiers(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  for (const stmt of sf.statements) {
    if ((ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      out.push(stmt.moduleSpecifier.text);
    }
  }
  return out;
}

function resolvesUnder(file: string, spec: string, dir: string): boolean {
  if (!spec.startsWith('.')) return false;
  const target = path.resolve(path.dirname(file), spec);
  return target === dir || target.startsWith(dir + path.sep);
}

function isTestFile(file: string): boolean {
  return file.endsWith('.test.ts') || file.endsWith('.test.tsx') || file.endsWith('.deploy.test.ts');
}

describe('границы слоёв', () => {
  it('shared/domain не импортирует rules/socket, client/server не тянут друг друга', () => {
    const sharedSrc = path.join(repoRoot, 'shared/src');
    const domainDir = path.join(sharedSrc, 'domain');
    const rulesDir = path.join(sharedSrc, 'rules');
    const socketDir = path.join(sharedSrc, 'socket');
    const serverDir = path.join(repoRoot, 'server');
    const clientDir = path.join(repoRoot, 'client');
    const violations: string[] = [];

    for (const dir of sourceDirs) {
      for (const file of walk(path.join(repoRoot, dir))) {
        if (isTestFile(file)) continue;
        const rel = path.relative(repoRoot, file).replaceAll('\\', '/');
        const isShared = rel.startsWith('shared/src/');
        const isClient = rel.startsWith('client/src/');
        const isServer = rel.startsWith('server/src/');
        const isDomain = isShared && path.dirname(file) === domainDir;

        for (const spec of specifiers(file)) {
          const bare = !spec.startsWith('.');
          const serverImport = bare ? spec === 'server' || spec.startsWith('server/') : resolvesUnder(file, spec, serverDir);
          const clientImport = bare ? spec === 'client' || spec.startsWith('client/') : resolvesUnder(file, spec, clientDir);
          const nodeImport = spec.startsWith('node:');

          if (isShared && (serverImport || clientImport)) {
            violations.push(`${rel}: shared → ${spec}`);
          }
          if (isShared && nodeImport) {
            violations.push(`${rel}: shared → Node API ${spec}`);
          }
          if (isClient && (serverImport || nodeImport)) {
            violations.push(`${rel}: client → ${spec}`);
          }
          if (isServer && clientImport) {
            violations.push(`${rel}: server → ${spec}`);
          }
          if (
            isDomain &&
            (resolvesUnder(file, spec, rulesDir) || resolvesUnder(file, spec, socketDir))
          ) {
            violations.push(`${rel}: domain → ${spec}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('root shared не экспортирует rules/compiler', () => {
    const index = fs.readFileSync(path.join(repoRoot, 'shared/src/index.ts'), 'utf8');
    expect(index).not.toMatch(/export\s+\*\s+from\s+['"]\.\/rules['"]/);
    expect(index).not.toMatch(/rules\/automation|rules\/automation\/compile|materialize|AUTOMATION_SPECS/);
  });
});
