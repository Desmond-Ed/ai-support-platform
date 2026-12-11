import { useState, type FormEvent } from 'react';
import { Plus, Upload } from 'lucide-react';
import { api } from '../../services/api';

type KnowledgeUploadFormProps = {
  token: string;
  onCreated: () => void;
};

export function KnowledgeUploadForm({ token, onCreated }: KnowledgeUploadFormProps) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [sourceType, setSourceType] = useState<'MANUAL' | 'UPLOAD' | 'URL'>('MANUAL');
  const [content, setContent] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || !content.trim() || isSubmitting) return;
    setError('');
    setIsSubmitting(true);
    try {
      await api.createKnowledgeDocument(token, {
        title: title.trim(),
        content: content.trim(),
        sourceType,
      });
      setTitle('');
      setContent('');
      setOpen(false);
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add knowledge document');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mb-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-[var(--text-primary)]">
            Knowledge base &amp; moderation
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Upload policy documents, monitor ingestion (PENDING → PROCESSING → READY/FAILED), and
            approve before retrieval.
          </p>
        </div>
        <button
          type="button"
          data-testid="knowledge-add-toggle"
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {open ? 'Cancel' : 'Add document'}
        </button>
      </div>

      {open && (
        <form onSubmit={handleSubmit} className="mt-4 space-y-3 border-t border-[var(--border-subtle)] pt-4">
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-[var(--status-danger-fg)]/30 bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]"
            >
              {error}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
            <input
              aria-label="Document title"
              required
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Refund and return policy"
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <select
              aria-label="Source type"
              value={sourceType}
              onChange={(event) => setSourceType(event.target.value as 'MANUAL' | 'UPLOAD' | 'URL')}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="MANUAL">MANUAL</option>
              <option value="UPLOAD">UPLOAD</option>
              <option value="URL">URL</option>
            </select>
          </div>
          <textarea
            aria-label="Document content"
            required
            rows={5}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder="Paste verified support policy text..."
            className="w-full resize-y rounded-lg border border-[var(--border-strong)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={isSubmitting || !title.trim() || !content.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {isSubmitting ? 'Submitting…' : 'Submit for ingestion'}
          </button>
        </form>
      )}
    </div>
  );
}
