import type { ClientRect, CollisionDetection, DropAnimationFunction } from '@dnd-kit/core';

type Point = { x: number; y: number };

const LANDING_FRAMES = 12;

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const middle = (rect: ClientRect) => ({
  x: rect.left + rect.width / 2,
  y: rect.top + rect.height / 2,
});

const holds = (rect: ClientRect, { x, y }: Point) =>
  rect.left <= x && x <= rect.right && rect.top <= y && y <= rect.bottom;

/**
 * The board's drop target is where the pointer is: the column under it takes the card, above
 * the first card whose middle is below the pointer, or last. A drop that leaves the card where
 * it is targets the card itself. A keyboard drag goes by the dragged card's middle, in the
 * nearest column.
 */
export const pointerSlot: CollisionDetection = ({
  active,
  collisionRect,
  droppableContainers,
  droppableRects,
  pointerCoordinates,
}) => {
  const point = pointerCoordinates ?? middle(collisionRect);

  const rects = droppableContainers.flatMap(({ id }) => {
    const rect = droppableRects.get(id);

    return rect ? [{ id: String(id), rect }] : [];
  });

  const columns = rects.filter(({ id }) => !id.startsWith('before:'));

  const column = pointerCoordinates
    ? columns.find(({ rect }) => holds(rect, point))
    : columns.toSorted(
        (a, b) => Math.abs(middle(a.rect).x - point.x) - Math.abs(middle(b.rect).x - point.x),
      )[0];

  if (!column) return [];

  const cards = rects
    .filter(({ id, rect }) => {
      const { x } = middle(rect);

      return id.startsWith('before:') && column.rect.left <= x && x <= column.rect.right;
    })
    .toSorted((a, b) => a.rect.top - b.rect.top);

  const below = cards.findIndex(({ rect }) => middle(rect).y > point.y);
  const at = below === -1 ? cards.length : below;
  const own = `before:${active.id}`;

  if (cards[at]?.id === own || cards[at - 1]?.id === own) return [{ id: own }];

  return [{ id: cards[at]?.id ?? column.id }];
};

/**
 * The dragged copy glides onto the card: where it landed when `moved()`, which takes a few
 * frames while the board's cache takes the move, else back to where it was.
 */
export const glideToCard =
  (moved: () => boolean): DropAnimationFunction =>
  async ({ active, dragOverlay, draggableNodes, transform }) => {
    let card = active.node;

    for (let frame = 0; moved() && frame < LANDING_FRAMES; frame++) {
      card = draggableNodes.get(active.id)?.node.current ?? card;

      const { top, left } = card.getBoundingClientRect();

      if (card !== active.node || top !== active.rect.top || left !== active.rect.left) break;

      await nextFrame();
    }

    if (!card.isConnected) return;

    const to = card.getBoundingClientRect();
    const x = transform.x + to.left - dragOverlay.rect.left;
    const y = transform.y + to.top - dragOverlay.rect.top;

    const timing = {
      duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    };

    card.animate({ opacity: [0, 0] }, timing);
    await dragOverlay.node.animate(
      {
        transform: [
          `translate3d(${transform.x}px, ${transform.y}px, 0)`,
          `translate3d(${x}px, ${y}px, 0)`,
        ],
      },
      { ...timing, fill: 'forwards' },
    ).finished;
  };
