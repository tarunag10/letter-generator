import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repoRoot = new URL('..', import.meta.url).pathname;

function run(script, cwd) {
  return spawnSync(process.execPath, [join(repoRoot, 'scripts', script)], {
    cwd,
    encoding: 'utf8'
  });
}

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'letter-generator-build-'));
  const project = join(dir, 'project');
  const shared = join(dir, 'shared');
  mkdirSync(join(project, 'src'), { recursive: true });
  mkdirSync(shared, { recursive: true });

  writeFileSync(
    join(shared, 'theme.mjs'),
    "export const THEME = 'dark';\nexport function resolveTheme() { return THEME; }\n"
  );
  writeFileSync(
    join(shared, 'base.css'),
    ':root { color-scheme: light dark; }\n'
  );
  writeFileSync(
    join(project, 'src', 'app.js'),
    "import { resolveTheme } from '../../shared/theme.mjs';\nconsole.log(resolveTheme());\n"
  );
  writeFileSync(
    join(project, 'styles.css'),
    '@import url("../shared/base.css");\nbody { margin: 0; }\n'
  );
  copyFileSync(join(repoRoot, 'index.html'), join(project, 'index.html'));

  return { dir, project };
}

test('verify mode succeeds on the committed bundle and fails on un-inlined shared imports', () => {
  const ok = run('build-static.mjs', repoRoot);
  assert.equal(ok.status, 0, ok.stderr || ok.stdout);
  assert.match(ok.stdout, /verified committed bundle/);

  const { dir } = fixture();
  try {
    // Place the project one level below a directory with no sibling shared/ folder.
    const verifyRoot = join(dir, 'isolated', 'verify');
    mkdirSync(join(verifyRoot, 'src'), { recursive: true });
    writeFileSync(join(verifyRoot, 'src', 'app.js'), "import { x } from '../../shared/x.mjs';\n");
    writeFileSync(join(verifyRoot, 'styles.css'), '@import url("../shared/base.css");\n');

    const failed = run('build-static.mjs', verifyRoot);
    assert.equal(failed.status, 1, failed.stdout);
    assert.match(failed.stderr, /src\/app\.js has un-inlined/);
    assert.match(failed.stderr, /styles\.css has un-inlined/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bundle mode inlines shared JS and CSS imports', () => {
  const { dir, project } = fixture();
  try {
    const result = run('build-static.mjs', project);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Build complete \(bundled output committed\)/);

    const js = readFileSync(join(project, 'src', 'app.js'), 'utf8');
    assert.match(js, /shared\/theme\.mjs/);
    assert.match(js, /const THEME = 'dark'/);
    assert.doesNotMatch(js, /^import\s/m);

    const css = readFileSync(join(project, 'styles.css'), 'utf8');
    assert.match(css, /color-scheme: light dark/);
    assert.match(css, /body \{ margin: 0; \}/);
    assert.doesNotMatch(css, /@import/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('check-static passes on the committed index and fails when markers are missing', () => {
  const ok = run('check-static.mjs', repoRoot);
  assert.equal(ok.status, 0, ok.stderr || ok.stdout);
  assert.match(ok.stdout, /Static accessibility smoke check passed/);

  const dir = mkdtempSync(join(tmpdir(), 'letter-generator-check-'));
  try {
    writeFileSync(join(dir, 'index.html'), '<html><body><p>no landmarks</p></body></html>');
    const failed = run('check-static.mjs', dir);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /Missing <main landmark/);

    writeFileSync(join(dir, 'index.html'), '<main><label for="x">X</label><div aria-live="polite"></div></main>');
    const passed = run('check-static.mjs', dir);
    assert.equal(passed.status, 1, 'minimal page now needs lang, title, viewport and disclaimer');

    writeFileSync(join(dir, 'index.html'), '<!doctype html><html lang="en-GB"><head><title>T</title><meta name="viewport" content="width=device-width"><meta name="description" content="Not legal advice."></head><body><main><label for="x">X</label><input id="x"><div aria-live="polite"></div></main></body></html>');
    const valid = run('check-static.mjs', dir);
    assert.equal(valid.status, 0, valid.stderr);

    writeFileSync(join(dir, 'index.html'), '<!doctype html><html lang="en-GB"><head><title>T</title><meta name="viewport" content="width=device-width"><meta name="description" content="Not legal advice."></head><body><main><label for="x">X</label><input id="x"><input id="y"><div aria-label="Role-less" aria-live="polite"></div><div role="group" aria-label="Group"></div></main></body></html>');
    const invalid = run('check-static.mjs', dir);
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /Form control #y has no label/);
    assert.match(invalid.stderr, /aria-label on role-less div/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
