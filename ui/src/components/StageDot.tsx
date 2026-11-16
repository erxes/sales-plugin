import { cn } from 'erxes-ui';

/** The colours a stage can take: core's lead-stage hues, the won green and the lost grey. */
export const STAGE_COLORS: Record<string, string> = {
  blue: '#3b82f6',
  violet: '#8b5cf6',
  amber: '#f59e0b',
  pink: '#ec4899',
  cyan: '#06b6d4',
  orange: '#f97316',
  indigo: '#6366f1',
  teal: '#14b8a6',
  green: '#10b981',
  red: '#dc2626',
  slate: '#94a3b8',
};

/** A stage's colour as a small dot beside its name. */
export const StageDot = ({ color, className }: { color: string; className?: string }) => (
  <span
    aria-hidden="true"
    className={cn('size-2.5 shrink-0 rounded-full bg-(--stage-color)', className)}
    style={{ '--stage-color': color }}
  />
);
