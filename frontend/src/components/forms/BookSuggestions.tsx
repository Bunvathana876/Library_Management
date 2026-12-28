import { useEffect, useRef, useState, type FormEvent } from 'react';
import { booksApi } from '@/api/booksApi';
import { ModalDialog } from '@/components/ui/ModalDialog';
import { useToast } from '@/context/ToastContext';
import type { BookSuggestion, ReaderSuggestion } from '@/types/api';
import { formatApiErrorMessage } from '@/utils/errors';
import { useConfirmation } from '@/hooks/useConfirmation';

export function SuggestBookForm({ initialTitle, onClose }: { initialTitle: string; onClose: () => void }) {
  const [title, setTitle] = useState(initialTitle);
  const [author, setAuthor] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const { notify } = useToast();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    if (!title.trim() || !author.trim()) {
      setError('Enter both the title and the author.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await booksApi.suggestBook(title.trim(), author.trim());
      notify({ variant: 'success', title: 'Suggestion sent to the library', message: title.trim() });
      onClose();
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <ModalDialog open size="sm" title="Suggest a Book" subtitle="A librarian will review your suggestion." onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body form-stack">
          <label className="field field-label">Title<input className="input-control" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label className="field field-label">Author<input className="input-control" data-dialog-autofocus required maxLength={150} value={author} onChange={e => setAuthor(e.target.value)} /></label>
          {error && <p className="alert alert-danger" role="alert">{error}</p>}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send suggestion'}</button>
        </div>
      </form>
    </ModalDialog>
  );
}

export function SuggestionInbox({ onAdd, onClose }: { onAdd: (item: BookSuggestion) => void; onClose: () => void }) {
  const { confirm, confirmationDialog } = useConfirmation();
  const [items, setItems] = useState<BookSuggestion[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    booksApi.pendingSuggestions(controller.signal).then(data => {
      if (!controller.signal.aborted) setItems(data);
    }).catch(err => {
      if (!controller.signal.aborted) setError(formatApiErrorMessage(err));
    });
    return () => controller.abort();
  }, [attempt]);

  async function dismiss(item: BookSuggestion) {
    if (!await confirm({ title: 'Dismiss suggestion?',
      message: `${item.title} by ${item.author} will leave the review queue.`,
      confirmLabel: 'Dismiss suggestion', variant: 'danger' })) return;
    setBusyId(item.id);
    setError('');
    try {
      await booksApi.dismissSuggestion(item.id);
      setItems(current => current?.filter(suggestion => suggestion.id !== item.id) ?? null);
    } catch (err) {
      setError(formatApiErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (<>
    <ModalDialog open title="Reader suggestions" onClose={onClose}>
      <div className="modal-body form-stack">
        {error ? <div className="alert alert-danger alert-row" role="alert">{error}
          <button className="btn btn-secondary btn-sm" onClick={() => setAttempt(n => n + 1)}>Retry</button></div>
          : !items ? <p role="status">Loading suggestions…</p>
          : items.length === 0 ? <p>No pending suggestions.</p>
          : items.map(item => (
            <article key={item.id} className="bookshelf-loan-card">
              <div className="queue-row-main"><h3 className="highlight-title">{item.title}</h3><p className="queue-row-sub">{item.author}</p></div>
              <button className="btn btn-secondary btn-sm" aria-label={`Add ${item.title} to catalog`} onClick={() => onAdd(item)}>Add to catalog</button>
              <button className="btn btn-secondary btn-sm" disabled={busyId !== null} onClick={() => dismiss(item)}>Dismiss</button>
            </article>
          ))}
      </div>
    </ModalDialog>
    {confirmationDialog}
  </>);
}

export function MyBookSuggestions() {
  const [items, setItems] = useState<ReaderSuggestion[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    booksApi.mySuggestions(controller.signal).then(data => {
      if (!controller.signal.aborted) setItems(data);
    }).catch(err => {
      if (!controller.signal.aborted) setError(formatApiErrorMessage(err));
    });
    return () => controller.abort();
  }, [attempt]);

  if (error) return <div role="alert" className="alert alert-danger alert-row">{error}
    <button className="btn btn-secondary btn-sm" onClick={() => setAttempt(n => n + 1)}>Retry</button>
  </div>;
  if (!items) return <p role="status">Loading your suggestions…</p>;
  if (!items.length) return <p>No suggestions yet. If a catalog search comes up empty, you can suggest the missing book.</p>;

  return <div className="bookshelf-loan-list">
    {items.map(item => (
      <article className="bookshelf-loan-card" key={`${item.status}-${item.id}`}>
        <div className="queue-row-main">
          <h3 className="highlight-title">{item.bookId ? <a href={`#books/${item.bookId}`}>{item.title}</a> : item.title}</h3>
          {item.author && <p className="queue-row-sub">{item.author}</p>}
        </div>
        <span className={item.status === 'PENDING' ? 'badge badge-warning' : 'badge badge-success'}>
          {item.status === 'PENDING' ? 'Pending' : 'Added to catalog'}
        </span>
      </article>
    ))}
  </div>;
}
