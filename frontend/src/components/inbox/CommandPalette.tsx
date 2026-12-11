import { useEffect } from 'react';
import { ArrowRight, CheckCircle2, Command, UserCheck, X } from 'lucide-react';

type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
  hasActiveTicket: boolean;
  onAssignToMe: () => void;
  onResolveTicket: () => void;
  onNextTicket: () => void;
};

export function CommandPalette({
  open,
  onClose,
  hasActiveTicket,
  onAssignToMe,
  onResolveTicket,
  onNextTicket,
}: CommandPaletteProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const actions = [
    {
      id: 'assign',
      label: 'Assign current ticket to me',
      icon: UserCheck,
      disabled: !hasActiveTicket,
      run: onAssignToMe,
    },
    {
      id: 'resolve',
      label: 'Resolve current ticket',
      icon: CheckCircle2,
      disabled: !hasActiveTicket,
      run: onResolveTicket,
    },
    {
      id: 'next',
      label: 'Jump to next ticket',
      icon: ArrowRight,
      disabled: !hasActiveTicket,
      run: onNextTicket,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Inbox command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-24"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <Command className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            Quick actions
          </span>
          <button
            type="button"
            aria-label="Close command palette"
            onClick={onClose}
            className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-2">
          {actions.map(({ id, label, icon: Icon, disabled, run }) => (
            <button
              key={id}
              type="button"
              disabled={disabled}
              onClick={() => {
                run();
                onClose();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--surface-raised)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Icon className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
