/* Arrow-key stepping for the visualizer player. The handler only runs while focus is
   inside the player, and it follows the same gates as the Previous and Next buttons. */

export type VizStep = 'prev' | 'next';

/** Elements that use arrow keys themselves: typing fields and the step slider. */
export function ownsArrowKeys(target: { tagName?: string; isContentEditable?: boolean } | null): boolean {
  const tag = target?.tagName;
  return !!target?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/** Map an arrow key to a player step, or null when the player should stay put. */
export function vizStepForKey(
  key: string,
  state: { index: number; total: number; needsAnswer: boolean },
): VizStep | null {
  if (key === 'ArrowLeft') return state.index > 0 ? 'prev' : null;
  if (key === 'ArrowRight') return state.index < state.total - 1 && !state.needsAnswer ? 'next' : null;
  return null;
}
