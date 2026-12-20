import type { CourseId, CourseState, Flashcard, ReviewItem } from '../types';
import { PROBLEM_BY_ID } from '../data/problems';
import { TOPIC_BY_ID } from '../data/topics';
import { allCards } from '../data/lessons';
import { addDays, daysBetween, isDue, priority, today } from './srs';

const cardCache: Partial<Record<CourseId, Map<string, Flashcard>>> = {};
export function cardMap(course: CourseId, c: CourseState): Map<string, Flashcard> {
  if (!cardCache[course]) cardCache[course] = new Map(allCards(course).map((x) => [x.id, x]));
  const m = new Map(cardCache[course]);
  for (const x of c.customCards) m.set(x.id, x);
  return m;
}

export function itemTitle(item: ReviewItem, cards?: Map<string, Flashcard>): string {
  if (item.kind === 'problem') return PROBLEM_BY_ID[item.refId]?.title ?? item.refId;
  if (item.kind === 'concept') return `${TOPIC_BY_ID[item.refId]?.title ?? item.refId} — concept`;
  return cards?.get(item.refId)?.front ?? 'Flashcard';
}

export function itemTopic(item: ReviewItem, cards?: Map<string, Flashcard>): string | undefined {
  if (item.kind === 'problem') return PROBLEM_BY_ID[item.refId]?.topic;
  if (item.kind === 'concept') return item.refId;
  return cards?.get(item.refId)?.topic;
}

// Keep retired question hashes in stored backups, but never count them as actionable.
export function activeReviews(c: CourseState): ReviewItem[] {
  const cards = cardMap(c.course, c);
  return Object.values(c.reviews).filter(r => r.kind !== 'card' || cards.has(r.refId));
}

/** Today's revision queue, capped, highest priority first. Orphaned items (deleted cards) are skipped. */
export function reviewQueue(course: CourseId, c: CourseState, cap: number, kinds?: ReviewItem['kind'][]): ReviewItem[] {
  return activeReviews(c)
    .filter((r) => isDue(r))
    .filter((r) => (kinds ? kinds.includes(r.kind) : true))
    .filter((r) => r.kind !== 'problem' || PROBLEM_BY_ID[r.refId])
    .sort((a, b) => priority(b) - priority(a))
    .slice(0, cap);
}

export interface ReviewDayBucket {
  date: string;
  items: ReviewItem[];
}

export interface ReviewForecast {
  /** Items due before `on`, kept out of the daily buckets. */
  overdue: ReviewItem[];
  /** `days[0]` is `on` itself (today), followed by the next seven calendar days. */
  days: ReviewDayBucket[];
}

/**
 * Review load grouped by local calendar day. Purely derived from the stored
 * YYYY-MM-DD due dates via addDays/daysBetween, so month rollover and DST
 * transitions (23/25-hour local days) land on the right bucket and no
 * schedule is mutated. Items due after the window are omitted.
 */
export function reviewForecast(c: CourseState, on = today(), days = 7): ReviewForecast {
  const buckets: ReviewDayBucket[] = Array.from({ length: days + 1 }, (_, i) => ({ date: addDays(on, i), items: [] }));
  const overdue: ReviewItem[] = [];
  for (const item of activeReviews(c)) {
    if (item.due < on) {
      overdue.push(item);
      continue;
    }
    const offset = daysBetween(on, item.due);
    if (offset >= 0 && offset <= days) buckets[offset].items.push(item);
  }
  return { overdue, days: buckets };
}
