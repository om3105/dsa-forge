import { BUILTIN_PROBLEMS } from '../data/problems';
import type { CourseState, Problem } from '../types';

export function pickProblems(
  c: Pick<CourseState, 'lessonsDone' | 'problems'>,
  count: number,
  scope: 'studied' | 'all',
  confirmWiden: () => boolean,
): Problem[] | null {
  const studied = new Set(Object.keys(c.lessonsDone));
  const all = BUILTIN_PROBLEMS.filter((p) => p.signature);
  let pool = scope === 'all' ? all : all.filter((p) => studied.has(p.topic));
  if (scope === 'studied' && pool.length < count) {
    if (!confirmWiden()) return null;
    pool = all;
  }
  const recent = (p: Problem) => (c.problems[p.id]?.solvedAt ?? 0) > Date.now() - 7 * 86400000;
  const weight = (p: Problem) => (p.difficulty === 'Medium' ? 6 : p.difficulty === 'Hard' ? 2 : 2) * (recent(p) ? 0.2 : 1) * (c.problems[p.id]?.status === 'solved' ? 0.6 : 1);
  const chosen: Problem[] = [];
  const want = count === 1 ? ['Medium'] : ['Medium', Math.random() < 0.35 ? 'Hard' : 'Medium'];
  for (const d of want) {
    const cand = pool.filter((p) => !chosen.includes(p) && p.difficulty === d && !chosen.some((x) => x.topic === p.topic));
    const list = cand.length ? cand : pool.filter((p) => !chosen.includes(p));
    const total = list.reduce((s, p) => s + weight(p), 0);
    let r = Math.random() * total;
    const pick = list.find((p) => (r -= weight(p)) <= 0) ?? list[list.length - 1];
    if (pick) chosen.push(pick);
  }
  return chosen;
}
