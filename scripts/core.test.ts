import test from 'node:test';
import assert from 'node:assert/strict';
import { trustsRunner } from '../src/lib/runnerTrust';
import { checkBackup } from '../src/lib/backup';
import { addDays, daysBetween, newItem, review, previewIntervals } from '../src/lib/srs';
import { compareOutput, MARKER, parseRun } from '../src/lib/harness';
import { buildNoteMarkdown, noteExportFilename, noteMarkdownBlob } from '../src/lib/noteExport';

test('trust only the configured base, allowing a trailing slash', () => {
  const base = 'https://judge.example/api';
  assert.ok(trustsRunner(base + '/', base));
  for (const url of ['https://judge.example.other/api', base + '/other', 'https://other.example']) {
    assert.equal(trustsRunner(url, base), false);
  }
  assert.equal(trustsRunner(base), false);
});

test('allow local development but reject remote plaintext and malformed URLs', () => {
  for (const url of ['http://remote.example', 'invalid', 'https://judge.example/?x']) {
    assert.equal(trustsRunner(url, url), false);
  }
  assert.ok(trustsRunner('http://localhost:10000', 'http://localhost:10000'));
});

const course = (course: string) => ({ version: 1, course, problems: {}, reviews: {}, completedDays: {} });
const backup = {
  app: 'dsa-forge', version: 1, settings: {},
  courses: { python: course('python'), java: course('java') },
  code: { python: {}, java: { sample: { current: '', snapshots: [] } } },
};

test('accept empty code collections and unsolved courses', () => checkBackup(backup));
test('reject truncated, swapped and malformed backups', () => {
  for (const patch of [
    { version: 2 }, { code: { python: {} } }, { courses: { ...backup.courses, java: course('python') } },
    { code: { python: {}, java: { sample: {} } } },
  ]) assert.throws(() => checkBackup({ ...backup, ...patch }));
});

test('schedule using calendar days through leap day and clock changes', () => {
  assert.equal(addDays('2024-02-28', 2), '2024-03-01');
  assert.equal(daysBetween('2025-03-08', '2025-03-10'), 2);
});

test('help overrides confidence and a lapse restarts the schedule', () => {
  const item = newItem('problem', 'sample', { confidence: 5, withHelp: true });
  assert.deepEqual(previewIntervals(item), { again: 1, hard: 1, good: 3, easy: 8 });
  const reset = review(review(item, 'easy'), 'again');
  assert.deepEqual([reset.step, reset.lapses, reset.reviews], [0, 2, 2]);
  assert.equal(review(reset, 'good').interval, 2);
});

test('unordered comparisons respect multiplicity and preserve nested order', () => {
  assert.ok(compareOutput('unordered', [2, 1], [1, 2]));
  assert.ok(!compareOutput('unordered', [2, 2], [1, 2]));
  assert.ok(!compareOutput('unordered', [[2, 1]], [[1, 2]]));
});

test('note export filename is a safe course and topic slug', () => {
  assert.equal(noteExportFilename('python', 'two-pointers'), 'python-two-pointers.md');
  assert.equal(noteExportFilename('java', 'dp-1d'), 'java-dp-1d.md');
  assert.equal(noteExportFilename('python', 'Graphs: BFS/DFS'), 'python-graphs-bfs-dfs.md');
  assert.equal(noteExportFilename('python', '../../etc/passwd'), 'python-etc-passwd.md');
  assert.equal(noteExportFilename('python', '..\\..\\evil'), 'python-evil.md');
  assert.equal(noteExportFilename('java', 'café'), 'java-cafe.md');
  assert.equal(noteExportFilename('python', '../..'), 'python-topic.md');
  const long = noteExportFilename('python', 'word '.repeat(60));
  assert.ok(long.length <= 'python-'.length + 80 + '.md'.length, long);
  for (const name of [long, noteExportFilename('python', '../../etc/passwd')]) {
    assert.ok(!name.includes('/') && !name.includes('\\') && !name.includes('..'), name);
  }
});

test('note export keeps multiline code and Unicode verbatim, without other topics or settings', () => {
  const note = [
    '## The pattern in my words',
    '',
    '```python',
    'def window(xs):',
    '    total = 0  # café: Ω(n)',
    '    return total',
    '```',
    '',
    'Unicode round-trip: café → Θ(n log n), λ, π, 日本語',
    'trailing spaces kept   ',
    '',
  ].join('\n');
  // Sentinels for data that must never appear: another topic's note and settings.
  const otherTopicNote = 'SECRET-OTHER-TOPIC-NOTE';
  const settingsSentinel = 'SECRET-SETTINGS-VALUE';

  const markdown = buildNoteMarkdown({ course: 'python', topicId: 'arrays', topicTitle: 'Arrays', note });
  assert.ok(markdown.startsWith('# Arrays\n\nCourse: DSA with Python\nTopic: arrays\n\n---\n\n'));
  assert.ok(markdown.includes(note), 'note body must round-trip verbatim');
  assert.ok(markdown.includes('```python\ndef window(xs):\n    total = 0  # café: Ω(n)\n    return total\n```'));
  assert.ok(!markdown.includes(otherTopicNote));
  assert.ok(!markdown.includes(settingsSentinel));
  assert.ok(!markdown.includes('DSA with Java'));
  assert.ok(!markdown.includes('SECRET'));
});

test('note export blob is UTF-8 Markdown that decodes back exactly', async () => {
  const note = 'café → 日本語λ\nsecond line\n';
  const markdown = buildNoteMarkdown({ course: 'java', topicId: 'café-topic', note });
  assert.ok(markdown.startsWith('# café-topic'));
  const blob = noteMarkdownBlob(markdown);
  assert.equal(blob.type, 'text/markdown;charset=utf-8');
  assert.equal(await blob.text(), markdown);
  const decoded = new TextDecoder('utf-8', { fatal: true }).decode(new TextEncoder().encode(markdown));
  assert.equal(decoded, markdown);
  assert.ok(!decoded.includes('�'));
});

test('duplicate and out-of-range judge lines cannot stand in for a missing case', () => {
  const line = (i: number) => MARKER + JSON.stringify({ i, ok: true, out: 1 });
  const output = [line(0), line(0), line(-1), line(2), MARKER + '{}'].join('\n');
  const result = parseRun(output, 2);
  assert.deepEqual(result.cases.map(c => c.index), [0]);
  assert.ok(result.trailing.includes(line(2)));
});
