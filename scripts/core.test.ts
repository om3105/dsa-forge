import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trustsRunner } from '../src/lib/runnerTrust';
import { checkBackup } from '../src/lib/backup';
import { addDays, daysBetween, newItem, review, previewIntervals } from '../src/lib/srs';
import { compareOutput, MARKER, parseRun } from '../src/lib/harness';
import { filterFlashcards } from '../src/lib/items';
import type { Flashcard, ReviewItem } from '../src/types';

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

const sampleCards: Flashcard[] = [
  { id: 'a', topic: 'arrays', front: 'What index does a binary search return?', back: 'The position of the target, otherwise minus one', custom: false },
  { id: 'b', topic: 'arrays', front: 'How do you reverse a singly linked list?', back: 'Walk the list flipping each next pointer', custom: true },
  { id: 'c', topic: 'graphs', front: 'What does Dijkstra compute?', back: 'Shortest paths from one source', custom: false },
];
const dueReview = (id: string): ReviewItem => ({ ...newItem('card', id), due: '2020-01-01' });
const futureReview = (id: string): ReviewItem => ({ ...newItem('card', id), due: '2999-01-01' });
const reviews: Record<string, ReviewItem> = {
  'card:a': dueReview('a'),
  'card:b': futureReview('b'),
  'card:c': dueReview('c'),
};
const ids = (list: Flashcard[]) => list.map((x) => x.id);

test('flashcard search matches front and answer-only text, case-insensitively', () => {
  assert.deepEqual(ids(filterFlashcards(sampleCards, reviews, { query: 'DIJKSTRA' })), ['c']);
  // Answer-only matches: these words appear only in the back of the card.
  assert.deepEqual(ids(filterFlashcards(sampleCards, reviews, { query: 'FLIPPING' })), ['b']);
  assert.deepEqual(ids(filterFlashcards(sampleCards, reviews, { query: 'position of the Target' })), ['a']);
});

test('flashcard search with no matches returns an empty list', () => {
  assert.deepEqual(filterFlashcards(sampleCards, reviews, { query: 'zzz-no-such-text' }), []);
});

test('clearing the flashcard query restores every card the other filters allow', () => {
  assert.deepEqual(ids(filterFlashcards(sampleCards, reviews, { query: 'flipping' })), ['b']);
  assert.deepEqual(ids(filterFlashcards(sampleCards, reviews, { query: '' })), ['a', 'b', 'c']);
  assert.deepEqual(ids(filterFlashcards(sampleCards, reviews, { query: '   ' })), ['a', 'b', 'c']);
  assert.deepEqual(ids(filterFlashcards(sampleCards, reviews, { query: '', filter: 'due' })), ['a', 'c']);
});

test('flashcard search composes with the topic and due filters', () => {
  assert.deepEqual(ids(filterFlashcards(sampleCards, reviews, { query: 'search', topic: 'arrays' })), ['a']);
  assert.deepEqual(filterFlashcards(sampleCards, reviews, { query: 'search', topic: 'graphs' }), []);
  assert.deepEqual(ids(filterFlashcards(sampleCards, reviews, { query: 'shortest', filter: 'due' })), ['c']);
  // The text matches card b, but it is enrolled for the future, not due.
  assert.deepEqual(filterFlashcards(sampleCards, reviews, { query: 'flipping', filter: 'due' }), []);
  assert.deepEqual(ids(filterFlashcards(sampleCards, reviews, { query: 'list', filter: 'custom' })), ['b']);
});

test('searching or clearing flashcards never reveals a card back', () => {
  const source = readFileSync('src/pages/Flashcards.tsx', 'utf8');
  // A labelled search control whose change handler only updates the query.
  assert.match(source, /<label[^>]*>\s*<span>Search flashcards<\/span>/);
  assert.match(source, /aria-label="Search flashcards"/);
  assert.match(source, /type="search"[^>]*onChange=\{\(e\) => setQuery\(e\.target\.value\)\}/);
  // The back is rendered only behind the flipped state, and the only flip
  // toggle is the row click, so typing or clearing the query cannot reveal it.
  assert.match(source, /flipped\[x\.id\] &&.*x\.back/s);
  assert.equal(source.split('setFlipped(').length - 1, 1);
});

test('duplicate and out-of-range judge lines cannot stand in for a missing case', () => {
  const line = (i: number) => MARKER + JSON.stringify({ i, ok: true, out: 1 });
  const output = [line(0), line(0), line(-1), line(2), MARKER + '{}'].join('\n');
  const result = parseRun(output, 2);
  assert.deepEqual(result.cases.map(c => c.index), [0]);
  assert.ok(result.trailing.includes(line(2)));
});
