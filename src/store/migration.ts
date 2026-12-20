/* First sign-in migration from the pre-account IndexedDB repo to the account repo.
   Both repositories are injected so tests can exercise the copy with fakes:
   neither store.ts (document/window) nor repo.ts (Firebase/IndexedDB) is loaded here. */
import { COURSES, type CourseState, type Settings } from '../types';
import { KEYS } from './keys';
import type { Repo } from './repo';

export type MigratedValues = [Settings | undefined, ...(CourseState | undefined)[]];

/** Data saved in this browser before accounts existed is copied into the account the first time it signs in.
 *  Copies settings, both courses and every code record (draft plus snapshots). Returns the copied
 *  settings and courses so the caller can use them without re-reading. */
export async function migrateLocalData(localRepo: Repo, repo: Repo): Promise<MigratedValues> {
  const keys = [KEYS.settings, ...COURSES.map((c) => KEYS.course(c))];
  for (const c of COURSES) keys.push(...(await localRepo.keys(KEYS.codePrefix(c))));
  const values = await Promise.all(keys.map((k) => localRepo.get(k)));
  // Not awaited: Firestore applies writes to its local cache at once, and the promise only
  // resolves when the server confirms, which on slow mobile data can take a long time.
  keys.forEach((k, i) => { if (values[i] !== undefined) void repo.set(k, values[i]).catch((e) => console.warn('migration write failed', k, e)); });
  return values.slice(0, 1 + COURSES.length) as MigratedValues;
}

/** Migration gate used on account load: only a fresh account (no saved settings and no saved
 *  course on the remote repo) receives the local data, and never while signed out (repo is the
 *  local repo itself). Anything already on the account wins and is returned unchanged, which
 *  also makes a repeat sign-in a no-op once the first copy has landed. */
export async function migrateOnFirstLoad(
  localRepo: Repo,
  repo: Repo,
  savedSettings: Settings | undefined,
  savedCourses: (CourseState | undefined)[],
): Promise<MigratedValues> {
  if (repo === localRepo || savedSettings !== undefined || !savedCourses.every((x) => !x)) {
    return [savedSettings, ...savedCourses] as MigratedValues;
  }
  return migrateLocalData(localRepo, repo);
}
