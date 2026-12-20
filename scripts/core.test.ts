import test from 'node:test';
import assert from 'node:assert/strict';
import { trustsRunner } from '../src/lib/runnerTrust';
import { checkBackup } from '../src/lib/backup';
import { addDays, daysBetween, newItem, review, previewIntervals } from '../src/lib/srs';
import { reviewForecast } from '../src/lib/items';
import { compareOutput, MARKER, parseRun } from '../src/lib/harness';
import type { CourseState, ReviewItem } from '../src/types';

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

const forecastCourse = (dues: string[]): CourseState => {
  const reviews: Record<string, ReviewItem> = {};
  dues.forEach((due, i) => {
    const item: ReviewItem = {
      id: `problem:p${i}`, kind: 'problem', refId: `p${i}`, step: 0, interval: 1,
      due, lapses: 0, reviews: 0, createdAt: '2025-01-01',
    };
    reviews[item.id] = item;
  });
  return { course: 'python', reviews, customCards: [] } as unknown as CourseState;
};

test('forecast buckets roll over the month and keep overdue separate', () => {
  const c = forecastCourse(['2025-01-01', '2025-01-29', '2025-01-30', '2025-01-31', '2025-01-31', '2025-02-01', '2025-02-06', '2025-02-07']);
  const before = JSON.stringify(c.reviews);
  const f = reviewForecast(c, '2025-01-30');
  assert.deepEqual(f.days.map((b) => b.date), [
    '2025-01-30', '2025-01-31', '2025-02-01', '2025-02-02', '2025-02-03', '2025-02-04', '2025-02-05', '2025-02-06',
  ]);
  assert.deepEqual(f.days.map((b) => b.items.length), [1, 2, 1, 0, 0, 0, 0, 1]);
  assert.deepEqual(f.days.slice(1).reduce((a, b) => a + b.items.length, 0), 4);
  assert.deepEqual(f.overdue.map((i) => i.due), ['2025-01-01', '2025-01-29']);
  assert.equal(JSON.stringify(c.reviews), before);
});

test('forecast of an empty course is eight empty calendar days', () => {
  const f = reviewForecast(forecastCourse([]), '2025-01-30');
  assert.deepEqual(f.overdue, []);
  assert.equal(f.days.length, 8);
  assert.ok(f.days.every((b) => b.items.length === 0));
  assert.equal(f.days[0].date, '2025-01-30');
  assert.equal(f.days[2].date, '2025-02-01');
  assert.equal(f.days[7].date, '2025-02-06');
});

test('forecast follows calendar days across daylight-saving changes without rescheduling', () => {
  const prev = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    // US spring-forward and fall-back really are 23h / 25h local days in this zone.
    assert.equal(new Date(2025, 2, 10).getTime() - new Date(2025, 2, 9).getTime(), 23 * 3600000);
    assert.equal(new Date(2025, 10, 3).getTime() - new Date(2025, 10, 2).getTime(), 25 * 3600000);
    assert.equal(addDays('2025-03-08', 2), '2025-03-10');
    assert.equal(daysBetween('2025-03-08', '2025-03-10'), 2);
    assert.equal(addDays('2025-11-01', 2), '2025-11-03');

    const spring = forecastCourse(['2025-03-09', '2025-03-10']);
    const f = reviewForecast(spring, '2025-03-07');
    assert.deepEqual(f.days.map((b) => b.date), [
      '2025-03-07', '2025-03-08', '2025-03-09', '2025-03-10', '2025-03-11', '2025-03-12', '2025-03-13', '2025-03-14',
    ]);
    assert.deepEqual(f.days.map((b) => b.items.length), [0, 0, 1, 1, 0, 0, 0, 0]);

    const fall = forecastCourse(['2025-11-03']);
    const g = reviewForecast(fall, '2025-10-31');
    assert.equal(g.days[3].date, '2025-11-03');
    assert.equal(g.days[3].items.length, 1);

    assert.deepEqual(Object.values(spring.reviews).map((i) => i.due), ['2025-03-09', '2025-03-10']);
    assert.deepEqual(Object.values(fall.reviews).map((i) => i.due), ['2025-11-03']);
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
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

test('duplicate and out-of-range judge lines cannot stand in for a missing case', () => {
  const line = (i: number) => MARKER + JSON.stringify({ i, ok: true, out: 1 });
  const output = [line(0), line(0), line(-1), line(2), MARKER + '{}'].join('\n');
  const result = parseRun(output, 2);
  assert.deepEqual(result.cases.map(c => c.index), [0]);
  assert.ok(result.trailing.includes(line(2)));
});
