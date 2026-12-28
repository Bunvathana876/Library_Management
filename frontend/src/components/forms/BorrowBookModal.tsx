import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, AlertTriangle, CalendarClock, Camera } from 'lucide-react';
import { booksApi } from '@/api/booksApi';
import { loansApi } from '@/api/loansApi';
import { ErrorSummary, type SummaryErrorItem } from '@/components/ui/ErrorSummary';
import { ModalDialog } from '@/components/ui/ModalDialog';
import { useToast } from '@/context/ToastContext';
import type { Book, BookCopyResponse, HoldResponse, LoanResponse, Member } from '@/types/api';
import { formatCalendarDate, previewDueDate, todayPlainDate } from '@/utils/dates';
import { formatApiErrorMessage } from '@/utils/errors';
import { installFormValidationAria } from '@/utils/formValidation';
import { formatCurrency } from '@/utils/formatting';

interface BorrowBookModalProps {
  open: boolean;
  books: Book[];
  members: Member[];
  activeHolds?: HoldResponse[];
  initialBookId?: number | null;
  initialMemberId?: number | null;
  onClose: () => void;
  onBorrowed: (loan: LoanResponse) => void;
  onOpenScanner?: () => void;
}

export function BorrowBookModal({
  open,
  books,
  members,
  activeHolds = [],
  initialBookId = null,
  initialMemberId = null,
  onClose,
  onBorrowed,
  onOpenScanner,
}: BorrowBookModalProps) {
  const { notify } = useToast();
  const formRef = useRef<HTMLFormElement>(null);

  const availableBooks = useMemo(
    () => books.filter((b) => b.available || b.reservedForPickup),
    [books],
  );

  const [bookId, setBookId] = useState('');
  const [copyId, setCopyId] = useState('');
  const [availableCopies, setAvailableCopies] = useState<BookCopyResponse[]>([]);
  const [memberId, setMemberId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summaryErrors, setSummaryErrors] = useState<SummaryErrorItem[]>([]);

  useEffect(() => {
    if (!open) return;
    const defaultBook =
      initialBookId && availableBooks.some((b) => b.id === initialBookId)
        ? String(initialBookId)
        : availableBooks[0]
          ? String(availableBooks[0].id)
          : '';
    const readyHoldForDefault = defaultBook
      ? activeHolds.find(
          (h) => String(h.bookId) === defaultBook && h.status === 'READY_FOR_PICKUP',
        )
      : undefined;
    const defaultMember =
      readyHoldForDefault
        ? String(readyHoldForDefault.memberId)
        : initialMemberId && members.some((m) => m.id === initialMemberId)
          ? String(initialMemberId)
          : members[0]
            ? String(members[0].id)
            : '';
    setBookId(defaultBook);
    setCopyId('');
    setMemberId(defaultMember);
    setErrorMsg(null);
    setSummaryErrors([]);
    if (formRef.current) {
      return installFormValidationAria(formRef.current);
    }
  }, [open, initialBookId, initialMemberId, availableBooks, members, activeHolds]);

  useEffect(() => {
    if (!open || !bookId) {
      setAvailableCopies([]);
      setCopyId('');
      return;
    }
    const controller = new AbortController();
    booksApi
      .listCopies(Number(bookId), controller.signal)
      .then((copies) => {
        if (!controller.signal.aborted) {
          setAvailableCopies(copies.filter((c) => c.status === 'AVAILABLE'));
          setCopyId('');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAvailableCopies([]);
        }
      });
    return () => controller.abort();
  }, [open, bookId]);

  const selectedBook = open && availableBooks.find((book) => String(book.id) === bookId);
  const selectedMember = useMemo(
    () => members.find((m) => String(m.id) === memberId) ?? null,
    [members, memberId],
  );

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const collected: SummaryErrorItem[] = [];
      if (!bookId) {
        collected.push({
          fieldId: 'borrow-book-select',
          label: 'Available Book',
          message: 'Select an available book.',
        });
      }
      if (!memberId) {
        collected.push({
          fieldId: 'borrow-member-select',
          label: 'Borrower',
          message: 'Select a registered member.',
        });
      }
      setSummaryErrors(collected);
      return;
    }

    setSummaryErrors([]);
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const loan = await loansApi.borrowBook({
        bookId: Number(bookId),
        memberId: Number(memberId),
        ...(copyId ? { copyId: Number(copyId) } : {}),
      });
      onBorrowed(loan);
      onClose();
      notify({
        variant: 'success',
        title: 'Book checked out',
        message: `Loan #${loan.id}: "${loan.bookTitle}" issued to ${loan.memberName}${loan.copyBarcode ? ` (${loan.copyBarcode})` : ''}.`,
      });
    } catch (err) {
      setErrorMsg(formatApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const canBorrow = availableBooks.length > 0 && members.length > 0;
  const checkoutToday = formatCalendarDate(todayPlainDate().toString());
  const calculatedDue = previewDueDate(14);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Issue a loan"
      subtitle="Choose a book and a member for a 14-day loan."
    >
      <form ref={formRef} className="form-stack" onSubmit={handleSubmit} noValidate>
        <div className="modal-body form-stack">
          <ErrorSummary errors={summaryErrors} />

          {errorMsg ? (
            <div className="alert alert-danger" role="alert">
              <AlertCircle size={18} aria-hidden="true" className="alert-icon" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {availableBooks.length === 0 ? (
            <div className="alert alert-warning">
              <span>No books are currently available for checkout. Return a loan or add a book first.</span>
            </div>
          ) : null}

          {members.length === 0 ? (
            <div className="alert alert-warning">
              <span>No members are registered yet. Register a library member before issuing a loan.</span>
            </div>
          ) : null}

          <div className="field">
            <div className="field-label-row">
              <label className="field-label" htmlFor="borrow-book-select">
                Available Book
              </label>
              {onOpenScanner ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    onClose();
                    onOpenScanner();
                  }}
                >
                  <Camera size={14} aria-hidden="true" />
                  <span>Scan with Camera</span>
                </button>
              ) : null}
            </div>
            <span id="borrow-book-hint" className="field-hint">
              {selectedBook
                ? `${selectedBook.title} · ${selectedBook.author}`
                : 'Available titles and reserved pickups ready for checkout.'}
            </span>
            <select
              id="borrow-book-select"
              name="bookId"
              className="select-control"
              required
              autoFocus
              data-dialog-autofocus
              disabled={availableBooks.length === 0}
              value={bookId}
              onChange={(e) => {
                const nextId = e.target.value;
                setBookId(nextId);
                const readyHold = activeHolds.find(
                  (h) => String(h.bookId) === nextId && h.status === 'READY_FOR_PICKUP',
                );
                if (readyHold) {
                  setMemberId(String(readyHold.memberId));
                }
              }}
              aria-describedby="borrow-book-hint"
              data-error="borrow-book-error"
            >
              {availableBooks.length === 0 ? (
                <option value="">No available books</option>
              ) : (
                availableBooks.map((b) => {
                  const total = b.totalCopies ?? 1;
                  const avail = b.availableCopies ?? (b.available ? 1 : 0);
                  return (
                    <option key={b.id} value={b.id}>
                      #{b.id} · {avail}/{total} available{b.reservedForPickup ? ' · Hold ready' : ''} — {b.title}
                    </option>
                  );
                })
              )}
            </select>
            <div id="borrow-book-error" className="field-error">
              Select an available book.
            </div>
          </div>

          {availableCopies.length > 1 ? (
            <div className="field">
              <label className="field-label" htmlFor="borrow-copy-select">
                Physical Copy (optional)
              </label>
              <select
                id="borrow-copy-select"
                name="copyId"
                className="select-control mono"
                value={copyId}
                onChange={(e) => setCopyId(e.target.value)}
              >
                <option value="">Auto-assign first available copy</option>
                {availableCopies.map((copy) => (
                  <option key={copy.id} value={copy.id}>
                    {copy.barcode}
                    {copy.shelfLocation ? ` · ${copy.shelfLocation}` : ''}
                    {copy.conditionNotes ? ` · ${copy.conditionNotes}` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="field">
            <label className="field-label" htmlFor="borrow-member-select">
              Borrower
            </label>
            <span id="borrow-member-hint" className="field-hint">
              Check the member ID before confirming.
            </span>
            <select
              id="borrow-member-select"
              name="memberId"
              className="select-control"
              required
              disabled={members.length === 0}
              value={memberId}
              onChange={(e) => setMemberId(e.target.value)}
              aria-describedby="borrow-member-hint"
              data-error="borrow-member-error"
            >
              {members.length === 0 ? (
                <option value="">No registered members</option>
              ) : (
                members.map((m) => (
                  <option key={m.id} value={m.id}>
                    #{m.id} — {m.fullName} ({m.activeLoanCount ?? 0} active {m.activeLoanCount === 1 ? 'loan' : 'loans'}
                    {(m.unpaidFinesTotal ?? 0) > 0
                      ? `, ${formatCurrency(m.unpaidFinesTotal)} fines`
                      : ''}
                    {m.active === false ? ', Inactive' : ''})
                  </option>
                ))
              )}
            </select>
            <div id="borrow-member-error" className="field-error">
              Select a registered member.
            </div>
          </div>

          {selectedMember?.borrowingBlocked ? (
            <div className="alert alert-warning" role="alert">
              <AlertTriangle size={17} aria-hidden="true" className="alert-icon" />
              <span>
                <strong>Borrowing restricted:</strong>{' '}
                {selectedMember.borrowingBlockReason || 'Member is currently blocked from borrowing.'}
              </span>
            </div>
          ) : null}

          <div className="alert alert-info">
            <CalendarClock size={18} aria-hidden="true" className="alert-icon" />
            <span>
              14-day term: <strong>{checkoutToday}</strong> → Due <strong>{calculatedDue}</strong>.
            </span>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting || !canBorrow}>
            {submitting ? 'Issuing Loan…' : 'Confirm Borrow'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
