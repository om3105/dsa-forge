import test from 'node:test';
import assert from 'node:assert/strict';
import { trustsRunner } from '../src/lib/runnerTrust';
import { checkBackup } from '../src/lib/backup';
import { addDays, daysBetween, newItem, review, previewIntervals } from '../src/lib/srs';
import { wellUnderstood } from '../src/lib/stats';
import { compareOutput, MARKER, parseRun } from '../src/lib/harness';
import type { CourseState, ProblemLog, ReviewItem } from '../src/types';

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

test('assisted solves need two actual reviews to count as well understood', () => {
  const pid = 'sample';
  const courseWith = (log: ProblemLog, item?: ReviewItem): CourseState => ({
    version: 1, course: 'python', completedDays: {}, problems: { [pid]: log },
    reviews: item ? { [item.id]: item } : {}, customCards: [], notes: {}, lessonsDone: {},
    activity: {}, interviews: [], templatesReviewed: {}, recall: {}, skipPassed: {},
    hintsUsed: {}, topics: {}, plans: {}, resolves: {},
  });
  // High confidence does not help here: unaided credit requires an unaided solve.
  const assisted: ProblemLog = { status: 'solved-with-help', confidence: 5, attempts: 1, wrong: 1, updatedAt: 0 };
  let item = newItem('problem', pid, { confidence: 5, withHelp: true });
  assert.equal(wellUnderstood(courseWith(assisted, item), pid), false);
  item = review(item, 'easy');
  assert.deepEqual([item.step, item.reviews], [2, 1]);
  assert.equal(wellUnderstood(courseWith(assisted, item), pid), false);
  item = review(item, 'good');
  assert.equal(wellUnderstood(courseWith(assisted, item), pid), true);
  item = review(item, 'again');
  assert.equal(wellUnderstood(courseWith(assisted, item), pid), false);
  // Unaided solves still earn credit on confidence alone, without any reviews.
  assert.equal(wellUnderstood(courseWith({ ...assisted, status: 'solved', confidence: 4, wrong: 0 }), pid), true);
  assert.equal(wellUnderstood(courseWith({ ...assisted, status: 'solved', confidence: 3, wrong: 0 }), pid), false);
});

test('unordered comparisons respect multiplicity and preserve nested order', () => {
  assert.ok(compareOutput('unordered', [2, 1], [1, 2]));
  assert.ok(!compareOutput('unordered', [2, 2], [1, 2]));
  assert.ok(!compareOutput('unordered', [[2, 1]], [[1, 2]]));
});

test('duplicate and out-of-range judge lines cannot stand in for a missing case', () => {
  const line = (i: number) => MARKER + JSON.stringify({ i, ok: true, out: 1 });
  const output = [line(0), line(0), line(-1), line(2), MARKER + '{}'].join('\n');
  const result = parseRun(output, 2);
  assert.deepEqual(result.cases.map(c => c.index), [0]);
  assert.ok(result.trailing.includes(line(2)));
});
