import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Regression check for lazy editor loading (issue #18): the production Monaco editor is a
// ~4 MB chunk, so the initial Today screen must never pull it in eagerly. The vite build
// manifest records exactly which chunks are static (eager) imports of the entry point.

interface ManifestEntry {
  file: string;
  src?: string;
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
  assets?: string[];
}
type Manifest = Record<string, ManifestEntry>;

const manifestPath = 'dist/.vite/manifest.json';

function loadManifest(): Manifest {
  assert.ok(existsSync(manifestPath), `${manifestPath} is missing; run \`npm run build\` first`);
  return JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
}

// Every chunk the entry point loads eagerly, following static imports transitively.
// Dynamic imports are excluded on purpose: they only download when a lazy page renders.
export function eagerClosure(manifest: Manifest, entryKey = 'index.html'): Set<string> {
  const seen = new Set<string>();
  const queue = [entryKey];
  while (queue.length) {
    const key = queue.pop()!;
    if (seen.has(key) || !manifest[key]) continue;
    seen.add(key);
    for (const dep of manifest[key].imports ?? []) queue.push(dep);
  }
  return seen;
}

// The editor chunk is whichever chunk was emitted for src/components/CodeEditor.tsx,
// found by scanning the graph instead of hardcoding a hashed file name.
function editorChunkKeys(manifest: Manifest): string[] {
  return Object.keys(manifest).filter((k) => manifest[k].file.includes('CodeEditor') && manifest[k].file.endsWith('.js') && k !== 'index.html');
}

test('build manifest exists and the editor chunk is a separate lazy chunk', () => {
  const manifest = loadManifest();
  const editors = editorChunkKeys(manifest);
  assert.equal(editors.length, 1, `expected exactly one CodeEditor chunk, got ${editors.join(', ')}`);
  const editor = manifest[editors[0]];
  assert.ok(!editor.isEntry, 'the editor chunk must not be an entry point');
});

test('the initial Today screen never eagerly fetches the editor chunk', () => {
  const manifest = loadManifest();
  const eager = eagerClosure(manifest);
  const eagerFiles = [...eager].map((k) => manifest[k].file);
  for (const key of editorChunkKeys(manifest)) {
    assert.ok(!eager.has(key), `${manifest[key].file} is statically reachable from the entry point`);
  }
  assert.ok(
    !eagerFiles.some((f) => f.includes('python') || f.includes('java.') || f.includes('editor.worker')),
    `a monaco language or worker file leaked into the eager set: ${eagerFiles.join(', ')}`,
  );
  // The editor must still be reachable dynamically, otherwise workspaces would never load it.
  const dynamic = new Set<string>();
  const queue = [...(manifest['index.html'].dynamicImports ?? [])];
  while (queue.length) {
    const key = queue.pop()!;
    if (dynamic.has(key) || !manifest[key]) continue;
    dynamic.add(key);
    queue.push(...(manifest[key].imports ?? []), ...(manifest[key].dynamicImports ?? []));
  }
  for (const key of editorChunkKeys(manifest)) {
    assert.ok(dynamic.has(key), `${manifest[key].file} is not reachable through any lazy page`);
  }
});

test('controlled failure: the checker rejects an eager editor import', () => {
  // Simulate someone importing CodeEditor statically (e.g. `import CodeEditor from ...`
  // in Today.tsx). The editor chunk would then appear in the entry's static imports and
  // the regression check above must fail. Verified once against a real build too: adding
  // an eager import to src/main.tsx makes vite fold monaco into the entry graph.
  const manifest = loadManifest();
  const broken: Manifest = JSON.parse(JSON.stringify(manifest)) as Manifest;
  const editorKey = editorChunkKeys(manifest)[0];
  broken['index.html'] = { ...broken['index.html'], imports: [...(broken['index.html'].imports ?? []), editorKey] };
  assert.ok(eagerClosure(broken).has(editorKey), 'eager closure must detect the injected static import');
  assert.ok(!eagerClosure(manifest).has(editorKey), 'the real manifest must stay clean');
});
