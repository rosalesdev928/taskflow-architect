import type { Task, TaskStatus } from '../api';

export interface DropPlace {
  status: TaskStatus;
  /** The card that ends right above, or null to go first. */
  afterId: string | null;
}

/** Where a card would land if dropped with its center at `y`, or null if that is where it is. */
export function findDropPlace(task: Task, status: TaskStatus, y: number): DropPlace | null {
  const cards = [
    ...document.querySelectorAll<HTMLElement>(`[data-column="${status}"] [data-task]`),
  ];
  const idOf = (card: HTMLElement | undefined) => card?.dataset.task ?? null;
  const own = cards.findIndex((card) => idOf(card) === task.id);
  const above = cards.filter((card, index) => {
    const { top, height } = card.getBoundingClientRect();
    return index !== own && top + height / 2 < y;
  });
  const afterId = idOf(above.at(-1));
  return own !== -1 && afterId === idOf(cards[own - 1]) ? null : { status, afterId };
}
