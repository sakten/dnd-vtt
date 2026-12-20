import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { checkDocs } from './check-docs.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'vtt-docs-'));
  for (const [rel, body] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, body);
  }
  return root;
}

function run(files) {
  const root = fixture(files);
  try {
    return checkDocs({ root, files: Object.keys(files).filter((file) => file.endsWith('.md')) });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('docs:check пропускает валидный набор: ссылки, якоря, backtick-пути и package-subpath', () => {
  const failures = run({
    'README.md': '# Root\n\n[Guide](docs/guide.md#section-one) и `docs/guide.md`; импорт `shared/data` и `package.json`.\n',
    'package.json': '{}\n',
    'shared/package.json': JSON.stringify({ exports: { './data': { import: './src/data.ts' } } }),
    'shared/src/data.ts': 'export {};\n',
    'docs/README.md': '# Docs\n\n- [Guide](guide.md#section-one)\n',
    'docs/guide.md': '# Guide\n\n## Section One\n\nТекст.\n',
  });
  assert.deepEqual(failures, []);
});

test('docs:check ловит битые ссылки, якоря, backtick-пути и сирот', () => {
  const failures = run({
    'README.md': '# Root\n\n[Missing](docs/missing.md), [Bad anchor](docs/guide.md#nope), `client/src/nope.ts`.\n',
    'docs/README.md': '# Docs\n\n- [Guide](guide.md)\n',
    'docs/guide.md': '# Guide\n\n## Section One\n',
    'docs/orphan.md': '# Orphan\n',
  });
  assert(failures.some((failure) => failure.includes('missing link docs/missing.md')));
  assert(failures.some((failure) => failure.includes('missing anchor docs/guide.md#nope')));
  assert(failures.some((failure) => failure.includes('missing backtick path client/src/nope.ts')));
  assert(failures.some((failure) => failure.includes('docs/orphan.md: orphan document')));
});

test('docs:check контролирует лимиты структурных доков и документов docs', () => {
  const longLine = `# Root\n\n[Guide](docs/guide.md) ${'x'.repeat(300)}\n`;
  const longDoc = `# Guide\n\n${'строка\n'.repeat(305)}`;
  const failures = run({
    'README.md': longLine,
    'docs/README.md': '# Docs\n\n- [Guide](guide.md)\n',
    'docs/guide.md': longDoc,
  });
  assert(failures.some((failure) => failure.includes('README.md: line') && failure.includes('> 300')));
  assert(failures.some((failure) => failure.includes('docs/guide.md:') && failure.includes('lines > 300')));
});

test('docs:check не проверяет backtick-пути в исторических снимках', () => {
  const failures = run({
    'README.md': '# Root\n\n[Audit](audits/old.md) и [Docs](docs/README.md)\n',
    'docs/README.md': '# Docs\n\n- [Audit](../audits/old.md)\n',
    'audits/old.md': '# Old\n\nИсторический путь `client/src/removed.ts` — удалён.\n',
  });
  assert.deepEqual(failures, []);
});
