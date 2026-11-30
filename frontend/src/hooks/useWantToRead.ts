import { useEffect, useRef, useState } from 'react';
import { memberPortalApi } from '@/api/memberPortalApi';
import { useToast } from '@/context/ToastContext';
import type { Book } from '@/types/api';
import { formatApiErrorMessage } from '@/utils/errors';

export function useWantToRead(owner?: string) {
  const { notify } = useToast();
  const [attempt, setAttempt] = useState(0);
  const [books, setBooks] = useState<Book[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());
  const session = useRef<{ owner: string; controller: AbortController; pending: Set<number> } | null>(null);

  useEffect(() => {
    setBooks([]);
    setReady(false);
    setError('');
    setBusy(new Set());
    if (!owner) return;
    const controller = new AbortController();
    session.current = { owner, controller, pending: new Set() };
    memberPortalApi.getWantToRead(controller.signal).then(items => {
      if (controller.signal.aborted) return;
      setBooks(items);
      setReady(true);
    }).catch(err => {
      if (!controller.signal.aborted) setError(formatApiErrorMessage(err));
    });
    return () => {
      controller.abort();
      session.current = null;
    };
  }, [owner, attempt]);

  async function toggle(book: Book) {
    const current = session.current;
    if (!ready || !current || current.owner !== owner || current.pending.has(book.id)) return;
    const save = !books.some(item => item.id === book.id);
    current.pending.add(book.id);
    setBusy(new Set(current.pending));
    const { signal } = current.controller;
    try {
      await memberPortalApi.setWantToRead(book.id, save, signal);
      if (signal.aborted) return;
      setBooks(items => save ? [book, ...items] : items.filter(item => item.id !== book.id));
      notify({ variant: 'success', title: save ? 'Added to Want to Read' : 'Removed from Want to Read', message: book.title });
    } catch (err) {
      if (!signal.aborted) notify({ variant: 'error', title: 'Could not update Want to Read', message: formatApiErrorMessage(err) });
    } finally {
      current.pending.delete(book.id);
      if (!signal.aborted) setBusy(new Set(current.pending));
    }
  }

  const matchesOwner = !!owner && session.current?.owner === owner;
  return { books: matchesOwner ? books : [], ready: matchesOwner && ready, busy, error, toggle, retry: () => setAttempt(n => n + 1) };
}

export type WantToRead = ReturnType<typeof useWantToRead>;
