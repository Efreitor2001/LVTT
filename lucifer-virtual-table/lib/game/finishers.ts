export const finisherClasses = [
  'barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk',
  'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard',
] as const;

export type FinisherClass = typeof finisherClasses[number];

export function finisherClass(id?: string): FinisherClass | undefined {
  return finisherClasses.find(value => value === id);
}
