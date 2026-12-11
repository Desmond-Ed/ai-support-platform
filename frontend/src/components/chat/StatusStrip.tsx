import type { Conversation } from '../../services/api';
import { cn } from '../../utils/cn';

export type StatusStripProps = {
  status: Conversation['status'];
  agentName?: string | null;
};

type StepKey = 'ai' | 'waiting' | 'resolved';

function activeStepFor(status: Conversation['status']): StepKey {
  if (status === 'RESOLVED' || status === 'CLOSED') return 'resolved';
  if (status === 'ESCALATED' || status === 'WITH_AGENT') return 'waiting';
  return 'ai';
}

export function StatusStrip({ status, agentName }: StatusStripProps) {
  const activeStep = activeStepFor(status);
  const middleLabel =
    status === 'WITH_AGENT'
      ? agentName
        ? `With ${agentName}`
        : 'With a support agent'
      : 'Waiting for an agent';

  const steps: Array<{ key: StepKey; label: string }> = [
    { key: 'ai', label: 'AI assistant' },
    { key: 'waiting', label: middleLabel },
    { key: 'resolved', label: 'Resolved' },
  ];

  return (
    <ol
      data-testid="status-strip"
      aria-label="Conversation progress"
      className="flex flex-wrap items-center gap-1.5 text-xs"
    >
      {steps.map((step, index) => {
        const isCurrent = step.key === activeStep;
        const isWaiting = isCurrent && step.key === 'waiting';
        const isResolved = isCurrent && step.key === 'resolved';
        const isAi = isCurrent && step.key === 'ai';

        return (
          <li key={step.key} className="flex items-center gap-1.5">
            {index > 0 && (
              <span aria-hidden="true" className="text-[var(--text-muted)]">
                ›
              </span>
            )}
            <span
              aria-current={isCurrent ? 'step' : undefined}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium',
                isWaiting && 'bg-[var(--status-waiting-bg)] text-[var(--status-waiting-fg)]',
                isResolved && 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
                isAi && 'bg-[var(--surface-accent-tint)] text-[var(--accent-primary)]',
                !isCurrent && 'text-[var(--text-muted)]',
              )}
            >
              {isWaiting && <span aria-hidden="true">●</span>}
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
