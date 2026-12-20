import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSES, type CodeRecord, type CourseId, type CourseState, type Settings } from '../src/types';
import { KEYS } from '../src/store/keys';
import { migrateOnFirstLoad } from '../src/store/migration';
import type { Repo } from '../src/store/repo';

/** In-memory Repo: seeds stand in for IndexedDB (local) and the account (remote). */
class FakeRepo implements Repo {
  data = new Map<string, unknown>();
  setCalls: string[] = [];

  constructor(seed: Record<string, unknown> = {}) {
    for (const [key, value] of Object.entries(seed)) this.data.set(key, value);
  }

  async get<T>(key: string): Promise<T | undefined> {
    return this.data.get(key) as T | undefined;
  }

  async set(key: string, value: unknown): Promise<void> {
    this.setCalls.push(key);
    this.data.set(key, value);
  }

  async del(key: string): Promise<void> {
    this.data.delete(key);
  }

  async keys(prefix: string): Promise<string[]> {
    return [...this.data.keys()].filter((k) => k.startsWith(prefix));
  }
}

const settingsFixture = (theme: Settings['theme']): Settings => ({
  theme,
  pistonUrl: 'http://localhost:2000',
  engine: 'auto',
  timeoutMs: 5000,
  memoryMb: 256,
  dailyReviewCap: 25,
  pythonVersion: '*',
  javaVersion: '*',
  skipLock: false,
});

const course = (id: CourseId, notes: Record<string, string>): CourseState => ({
  version: 1,
  course: id,
  completedDays: {},
  problems: {},
  reviews: {},
  customCards: [],
  notes,
  lessonsDone: {},
  activity: {},
  interviews: [],
  templatesReviewed: {},
  recall: {},
  skipPassed: {},
  hintsUsed: {},
  topics: {},
  plans: {},
  resolves: {},
});

/** Pre-account progress in the local repo: settings, both courses, and code records for both
 *  languages, each holding a current draft plus a snapshot history. */
function localWithProgress() {
  const settings = settingsFixture('dark');
  const python = course('python', { arrays: 'local python notes' });
  const java = course('java', { trees: 'local java notes' });
  const pythonCode: CodeRecord = {
    current: 'def two_sum(nums, target):  # draft',
    snapshots: [
      { at: 100, code: 'def two_sum(nums, target): return []', passed: 0, total: 3, source: 'editor' },
      { at: 200, code: 'def two_sum(nums, target):  # draft', passed: 2, total: 3, source: 'editor' },
    ],
  };
  const secondPythonCode: CodeRecord = {
    current: 'def is_palindrome(s): ...',
    snapshots: [{ at: 300, code: 'def is_palindrome(s): return s == s[::-1]', passed: 4, total: 4, source: 'leetcode' }],
  };
  const javaCode: CodeRecord = {
    current: 'class TwoSum { } // draft',
    snapshots: [{ at: 400, code: 'class TwoSum { int[] twoSum() { return null; } }', passed: 1, total: 2, source: 'editor' }],
  };
  const entries: Record<string, unknown> = {
    [KEYS.settings]: settings,
    [KEYS.course('python')]: python,
    [KEYS.course('java')]: java,
    [KEYS.code('python', 'two-sum')]: pythonCode,
    [KEYS.code('python', 'palindrome')]: secondPythonCode,
    [KEYS.code('java', 'two-sum')]: javaCode,
  };
  return { repo: new FakeRepo(entries), entries, settings, python, java, pythonCode, secondPythonCode, javaCode };
}

/** The slice of loadAll around migration: read the account, then migrate on first load. */
async function firstLoad(local: FakeRepo, remote: FakeRepo) {
  const savedSettings = await remote.get<Settings>(KEYS.settings);
  const savedCourses = await Promise.all(COURSES.map((c) => remote.get<CourseState>(KEYS.course(c))));
  return migrateOnFirstLoad(local, remote, savedSettings, savedCourses);
}

/** Migration writes are fire-and-forget (see migrateLocalData); let them land before asserting. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const snapshot = (repo: FakeRepo) =>
  JSON.stringify([...repo.data.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));

test('fresh account: settings, courses, drafts and snapshots are copied once', async () => {
  const local = localWithProgress();
  const remote = new FakeRepo();

  const [settings, python, java] = await firstLoad(local.repo, remote);
  await settle();

  assert.deepEqual(settings, local.settings);
  assert.deepEqual(python, local.python);
  assert.deepEqual(java, local.java);
  for (const [key, value] of Object.entries(local.entries)) assert.deepEqual(remote.data.get(key), value, key);
  // the code record carries both the draft and its snapshot history
  assert.deepEqual(await remote.get<CodeRecord>(KEYS.code('python', 'two-sum')), local.pythonCode);
  assert.equal(remote.data.size, Object.keys(local.entries).length);
  assert.deepEqual([...remote.setCalls].sort(), Object.keys(local.entries).sort());
  assert.equal(new Set(remote.setCalls).size, remote.setCalls.length);
  assert.deepEqual(local.repo.setCalls, []);
});

test('already populated account: existing remote notes win and nothing is copied', async () => {
  const local = localWithProgress();
  const remoteSettings = settingsFixture('light');
  const remotePython = course('python', { arrays: 'remote python notes' });
  const remoteJava = course('java', { trees: 'remote java notes' });
  const remoteCode: CodeRecord = { current: 'remote draft', snapshots: [{ at: 999, code: 'remote draft', passed: 3, total: 3 }] };
  const remote = new FakeRepo({
    [KEYS.settings]: remoteSettings,
    [KEYS.course('python')]: remotePython,
    [KEYS.course('java')]: remoteJava,
    [KEYS.code('python', 'two-sum')]: remoteCode,
  });
  const before = snapshot(remote);

  const [settings, python, java] = await firstLoad(local.repo, remote);
  await settle();

  assert.deepEqual(settings, remoteSettings);
  assert.equal(python?.notes.arrays, 'remote python notes');
  assert.equal(java?.notes.trees, 'remote java notes');
  assert.deepEqual(remote.setCalls, []);
  assert.equal(snapshot(remote), before);
  assert.deepEqual(await remote.get<CodeRecord>(KEYS.code('python', 'two-sum')), remoteCode);
  // a local-only code record is not added to a populated account either
  assert.equal(await remote.get(KEYS.code('java', 'two-sum')), undefined);
});

test('repeat sign-in is idempotent: the first copy is not repeated or overwritten', async () => {
  const local = localWithProgress();
  const remote = new FakeRepo();

  const first = await firstLoad(local.repo, remote);
  await settle();
  const writesAfterFirst = [...remote.setCalls];
  const dataAfterFirst = snapshot(remote);
  assert.ok(writesAfterFirst.length > 0);

  // the browser copy is stale once the account owns the data; changing it must not leak back
  local.repo.data.set(KEYS.course('python'), course('python', { arrays: 'changed local notes' }));
  local.repo.data.set(KEYS.code('python', 'two-sum'), { current: 'changed draft', snapshots: [] } satisfies CodeRecord);

  const second = await firstLoad(local.repo, remote);
  await settle();
  assert.deepEqual(second, first);
  assert.equal(second[1]?.notes.arrays, 'local python notes');
  assert.deepEqual(remote.setCalls, writesAfterFirst);
  assert.equal(snapshot(remote), dataAfterFirst);
  assert.deepEqual(await remote.get<CodeRecord>(KEYS.code('python', 'two-sum')), local.pythonCode);

  const third = await firstLoad(local.repo, remote);
  await settle();
  assert.deepEqual(third, first);
  assert.deepEqual(remote.setCalls, writesAfterFirst);
  assert.equal(snapshot(remote), dataAfterFirst);
});

test('partially populated account: any existing settings or course blocks migration', async () => {
  const local = localWithProgress();

  const remotePython = course('python', { arrays: 'remote notes' });
  const courseOnly = new FakeRepo({ [KEYS.course('python')]: remotePython });
  const [settings, python, java] = await firstLoad(local.repo, courseOnly);
  await settle();
  assert.equal(settings, undefined);
  assert.deepEqual(python, remotePython);
  assert.equal(java, undefined);
  assert.deepEqual(courseOnly.setCalls, []);
  assert.equal(await courseOnly.get(KEYS.code('python', 'two-sum')), undefined);

  const remoteSettings = settingsFixture('light');
  const settingsOnly = new FakeRepo({ [KEYS.settings]: remoteSettings });
  const [savedSettings, savedPython, savedJava] = await firstLoad(local.repo, settingsOnly);
  await settle();
  assert.deepEqual(savedSettings, remoteSettings);
  assert.equal(savedPython, undefined);
  assert.equal(savedJava, undefined);
  assert.deepEqual(settingsOnly.setCalls, []);
});

test('fresh account with an empty local repo copies nothing', async () => {
  const remote = new FakeRepo();

  const result = await firstLoad(new FakeRepo(), remote);
  await settle();

  assert.deepEqual(result, [undefined, undefined, undefined]);
  assert.deepEqual(remote.setCalls, []);
  assert.equal(remote.data.size, 0);
});

test('signed out: the local repo is never migrated onto itself', async () => {
  const local = localWithProgress();
  const before = snapshot(local.repo);

  const result = await migrateOnFirstLoad(local.repo, local.repo, undefined, [undefined, undefined]);
  await settle();

  assert.deepEqual(result, [undefined, undefined, undefined]);
  assert.deepEqual(local.repo.setCalls, []);
  assert.equal(snapshot(local.repo), before);
});
