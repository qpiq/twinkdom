export type Phase = 'TITLE' | 'MORNING' | 'NIGHT' | 'RENT_CHECK' | 'VICTORY' | 'GAME_OVER';

/** Legal phase transitions. The sim refuses anything not listed here. */
export const PHASE_TRANSITIONS: Record<Phase, readonly Phase[]> = {
  TITLE: ['MORNING'],
  MORNING: ['NIGHT', 'TITLE'],
  NIGHT: ['MORNING', 'RENT_CHECK', 'VICTORY', 'GAME_OVER'],
  RENT_CHECK: ['MORNING'],
  VICTORY: ['TITLE', 'MORNING'],
  GAME_OVER: ['TITLE', 'MORNING'],
};

export function canTransition(from: Phase, to: Phase): boolean {
  return PHASE_TRANSITIONS[from].includes(to);
}
