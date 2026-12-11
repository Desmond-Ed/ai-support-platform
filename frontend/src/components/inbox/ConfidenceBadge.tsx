import { getConfidenceBand } from '../../constants/confidence';
import { cn } from '../../utils/cn';

type ConfidenceBadgeProps = {
  score: number | null | undefined;
};

export function ConfidenceBadge({ score }: ConfidenceBadgeProps) {
  const band = getConfidenceBand(score);
  if (!band) return null;

  return (
    <span
      data-testid="confidence-badge"
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
        band === 'High' && 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
        band === 'Medium' && 'bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)]',
        band === 'Low' && 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
      )}
    >
      {band} confidence
    </span>
  );
}
