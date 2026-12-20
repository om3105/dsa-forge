import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

// Workspace editor verification (issue #18): when a learner navigates to a workspace,
// the Monaco editor worker must start and syntax highlighting must be available for
// both course languages. These checks run against the real monaco-editor sources and
// the emitted production bundle in dist/ (run `npm run build` first).

const pyRegister = 'node_modules/monaco-editor/esm/vs/languages/definitions/python/register.js';
const javaRegister = 'node_modules/monaco-editor/esm/vs/languages/definitions/java/register.js';
const pyLanguage = 'node_modules/monaco-editor/esm/vs/languages/definitions/python/python.js';
const javaLanguage = 'node_modules/monaco-editor/esm/vs/languages/definitions/java/java.js';
const workerEntry = 'node_modules/monaco-editor/esm/vs/editor/editor.worker.js';
const workerStart = 'node_modules/monaco-editor/esm/vs/editor/editor.worker.start.js';

function distAsset(pattern: RegExp): string {
  const dir = 'dist/assets';
  assert.ok(existsSync(dir), 'dist/ is missing; run `npm run build` first');
  const match = readdirSync(dir).filter((f) => pattern.test(f));
  assert.equal(match.length, 1, `expected exactly one asset matching ${pattern}, got ${match.join(', ') || 'none'}`);
  return `${dir}/${match[0]}`;
}

test('the workspace editor wires MonacoEnvironment.getWorker to the bundled editor worker', () => {
  const source = readFileSync('src/components/CodeEditor.tsx', 'utf8');
  assert.match(source, /from\s+['"]monaco-editor\/editor\/editor\.worker\?worker['"]/);
  assert.match(source, /MonacoEnvironment\s*=\s*\{[\s\S]*getWorker/);
  assert.match(source, /new\s+EditorWorker\(\)/);
});

test('the editor worker source starts its message pump in plain Node', async () => {
  // editor.worker.js only wires self.onmessage and lazily starts the worker host, so it
  // executes outside a browser. Importing it proves the entry point is loadable and the
  // pump is armed; starting the worker must not throw.
  (globalThis as Record<string, unknown>).self = globalThis;
  const workerUrl = new URL('../node_modules/monaco-editor/esm/vs/editor/editor.worker.js', import.meta.url);
  const mod = (await import(/* @vite-ignore */ workerUrl.href)) as { initialize: unknown };
  assert.equal(typeof mod.initialize, 'function');
  const g = globalThis as unknown as { onmessage: unknown; postMessage: () => void; close: () => void };
  assert.equal(typeof g.onmessage, 'function', 'editor.worker.js must arm self.onmessage');
  g.postMessage = () => {};
  g.close = () => {};
  assert.doesNotThrow(() => (g.onmessage as (ev: { data: null }) => void)({ data: null }));
});

test('the worker host creates the real EditorWorker with diff computation', () => {
  const start = readFileSync(workerStart, 'utf8');
  assert.match(start, /EditorWorkerHost\.getChannel\(/);
  assert.match(start, /new EditorWorker\(/);
  const impl = readFileSync('node_modules/monaco-editor/esm/vs/editor/common/services/editorWebWorker.js', 'utf8');
  assert.match(impl, /computeDiff/);
});

test('the production build emits a loadable editor worker asset', () => {
  const asset = distAsset(/^editor\.worker-.*\.js$/);
  const content = readFileSync(asset, 'utf8');
  assert.match(content, /computeDiff/, 'the built worker must contain the editor worker implementation');
  assert.ok(content.length > 100_000, 'the built worker should be a substantial bundle');
});

test('both course languages register with monaco and ship monarch tokenizers', () => {
  for (const [lang, register, language, keywords] of [
    ['python', pyRegister, pyLanguage, ['def', 'elif', 'lambda', 'import']],
    ['java', javaRegister, javaLanguage, ['abstract', 'synchronized', 'instanceof']],
  ] as const) {
    const reg = readFileSync(register, 'utf8');
    assert.match(reg, /registerLanguage\(\{/, `${lang} must register itself with monaco`);
    assert.ok(reg.includes(`id: "${lang}"`), `${lang} must register under its own id`);
    // The register module lazy-loads the tokenizer module, so highlighting activates
    // the first time a workspace model uses that language.
    const langSrc = readFileSync(language, 'utf8');
    assert.match(langSrc, /export \{ conf, language \}|export\s*\{[\s\S]*language/, `${lang} must export its monarch grammar`);
    assert.match(langSrc, /tokenizer\s*:/, `${lang} must define a monarch tokenizer`);
    for (const kw of keywords) {
      assert.ok(langSrc.includes(`"${kw}"`) || langSrc.includes(`'${kw}'`), `${lang} tokenizer must know the keyword ${kw}`);
    }
  }
});

test('the production build emits both language grammars as lazy chunks wired to the editor', () => {
  const manifest = JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8')) as Record<string, {
    file: string; imports?: string[]; dynamicImports?: string[];
  }>;
  const editorKey = Object.keys(manifest).find((k) => manifest[k].file.includes('CodeEditor'))!;
  assert.ok(editorKey, 'the editor chunk must exist in the manifest');
  for (const lang of ['python', 'java']) {
    const key = `node_modules/monaco-editor/esm/vs/languages/definitions/${lang}/${lang}.js`;
    assert.ok(manifest[key], `${key} must be its own manifest entry`);
    assert.ok(
      (manifest[editorKey].dynamicImports ?? []).includes(key),
      `the editor chunk must lazy-load the ${lang} grammar`,
    );
    const asset = readFileSync(`dist/${manifest[key].file}`, 'utf8');
    assert.match(asset, /tokenizer|keywords/, `the built ${lang} chunk must contain the grammar`);
  }
});

test('workspace pages pass the course language straight to the editor', () => {
  // CodeEditor hands `course` (which is exactly 'python' or 'java') to monaco as the
  // model language, so the monarch tokenizers above are what power highlighting.
  const editorSrc = readFileSync('src/components/CodeEditor.tsx', 'utf8');
  assert.match(editorSrc, /language=\{course\}/);
  assert.match(editorSrc, /import 'monaco-editor\/languages\/definitions\/python\/register'/);
  assert.match(editorSrc, /import 'monaco-editor\/languages\/definitions\/java\/register'/);
  const solveView = readFileSync('src/components/SolveView.tsx', 'utf8');
  assert.match(solveView, /<CodeEditor course=\{course\}/);
});
