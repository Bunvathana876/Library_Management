import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  Camera,
  ChevronRight,
  LayoutGrid,
  Plus,
  Repeat,
  Search,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { BookCoverImage } from '@/components/ui/BookCoverImage';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import type { NavTab } from '@/components/layout/Sidebar';
import type { Book, HoldResponse, LoanResponse, Member, MemberBookshelfResponse } from '@/types/api';
import { describeLoanSchedule, formatCalendarDate } from '@/utils/dates';
import { formatCurrency } from '@/utils/formatting';
import { getInventorySummary } from '@/utils/inventory';

interface OverviewPageProps {
  books: Book[];
  activeLoans: LoanResponse[];
  overdueLoans: LoanResponse[];
  members: Member[];
  activeHolds?: HoldResponse[];
  bookshelf?: MemberBookshelfResponse | null;
  loadingBooks: boolean;
  loadingStaff?: boolean;
  staffError?: string | null;
  booksError?: string | null;
  onRetryBooks?: () => void;
  onNavigate: (tab: NavTab) => void;
  onSearchCatalog?: (query: string, category?: string) => void;
  onInspectBook: (bookId: number) => void;
  onOpenAddBook: () => void;
  onOpenBorrowBook: () => void;
  onOpenScanner?: () => void;
  onOpenRegisterMember: () => void;
  onRequestReturnLoan: (loan: LoanResponse) => void;
}

export function OverviewPage({
  books,
  activeLoans,
  overdueLoans,
  members,
  activeHolds = [],
  bookshelf = null,
  loadingBooks,
  loadingStaff = false,
  staffError,
  booksError,
  onRetryBooks,
  onNavigate,
  onSearchCatalog,
  onInspectBook,
  onOpenAddBook,
  onOpenBorrowBook,
  onOpenScanner,
  onOpenRegisterMember,
  onRequestReturnLoan,
}: OverviewPageProps) {
  const { isAuthenticated, isStaff, openRegisterModal } = useAuth();
  const [heroQuery, setHeroQuery] = useState('');
  const [heroCategory, setHeroCategory] = useState('all');

  const inventory = getInventorySummary(books);
  const inventoryPending = loadingBooks || Boolean(booksError);
  const staffPending = loadingStaff || Boolean(staffError);
  const readyHolds = activeHolds.filter((hold) => hold.status === 'READY_FOR_PICKUP');
  const priorityLoans = [...activeLoans].sort((a, b) => a.dueOn.localeCompare(b.dueOn)).slice(0, 6);
  const recentLoans = [...activeLoans]
    .sort((a, b) => b.borrowedOn.localeCompare(a.borrowedOn) || b.id - a.id)
    .slice(0, 4);
  const fineTotal = members.reduce((total, member) => total + (member.unpaidFinesTotal ?? 0), 0);
  const displayStaff = (value: number | string) => (staffPending ? '—' : value);

  const categoryShelves = useMemo(() => {
    const map = new Map<string, Book>();
    for (const book of books) {
      const cat = book.category?.trim();
      if (cat && !map.has(cat)) {
        map.set(cat, book);
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, sample]) => ({ name, sample }));
  }, [books]);

  const handleHeroSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (onSearchCatalog) {
      onSearchCatalog(heroQuery.trim(), heroCategory);
    } else {
      onNavigate('books');
    }
  };

  const catalogError = booksError ? (
    <div className="alert alert-danger alert-row" role="alert">
      <span>{booksError}</span>
      {onRetryBooks ? (
        <button className="btn btn-secondary btn-sm" onClick={onRetryBooks}>
          Retry catalog
        </button>
      ) : null}
    </div>
  ) : null;

  if (!isStaff) {
    const featuredBooks = books.slice(0, 4);
    return (
      <>
        <section
          className={
            featuredBooks.length > 0
              ? 'discover-hero-band'
              : 'discover-hero-band discover-hero-band--compact'
          }
          aria-labelledby="collection-heading"
        >
          <div className="discover-hero-header">
            <div>
              <p className="discover-hero-sub">A place for your next chapter.</p>
            </div>
          </div>

          <form className="discover-search-bar" role="search" onSubmit={handleHeroSearch}>
            <div className="discover-search-cat-wrap">
              <label htmlFor="discover-hero-category" className="visually-hidden">
                Category
              </label>
              <select
                id="discover-hero-category"
                className="discover-search-cat"
                value={heroCategory}
                onChange={(e) => setHeroCategory(e.target.value)}
              >
                <option value="all">All Categories</option>
                {categoryShelves.map(({ name }) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div className="discover-search-input-wrap">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                className="discover-search-input"
                aria-label="Find a book by title, author, or ISBN"
                placeholder="Find the book you like..."
                value={heroQuery}
                onChange={(e) => setHeroQuery(e.target.value)}
              />
            </div>

            <button type="submit" className="discover-search-submit">
              Search
            </button>
          </form>

          <div className="discover-section-head">
            <h3 id="collection-heading">Book Recommendations</h3>
            <button
              type="button"
              className="discover-pill-btn"
              onClick={() => onNavigate('books')}
            >
              <span>Browse Catalog</span>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>

          {loadingBooks && !books.length ? (
            <TableSkeleton rows={3} label="Loading the collection" />
          ) : !books.length && !booksError ? (
            <EmptyState
              flat
              icon={<BookOpen size={22} />}
              title="The collection is being prepared"
              description="Books will appear here when they are added to the library."
            />
          ) : (
            <div className="discover-rec-grid">
              {featuredBooks.map((book) => (
                <article className="discover-rec-card" key={book.id}>
                  <button
                    type="button"
                    className="discover-rec-cover-btn"
                    onClick={() => onInspectBook(book.id)}
                    aria-label={`Inspect ${book.title}`}
                  >
                    <BookCoverImage
                      book={book}
                      width={220}
                      height={330}
                      loading="eager"
                      className="discover-rec-cover-img"
                    />
                  </button>
                  <div className="discover-rec-meta">
                    <h4 className="discover-rec-title" title={book.title}>
                      {book.title}
                    </h4>
                    <p className="discover-rec-author">{book.author}</p>
                    <div className="discover-rec-foot">
                      <span
                        className="queue-row-status"
                        data-available={book.available ? 'true' : undefined}
                      >
                        {book.available
                          ? 'Available'
                          : book.reservedForPickup
                            ? 'Held at desk'
                            : 'Unavailable'}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm recent-book-details"
                        aria-label={`Details: ${book.title}`}
                        onClick={() => onInspectBook(book.id)}
                      >
                        Details <ArrowRight size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {catalogError}

        {categoryShelves.length > 0 ? (
          <section className="discover-cat-section" aria-labelledby="discover-category-heading">
            <div className="discover-section-head">
              <h3 id="discover-category-heading">Book Category</h3>
              <button
                type="button"
                className="discover-grid-icon-btn"
                onClick={() => onNavigate('books')}
                aria-label="Browse all categories"
                title="Browse all categories"
              >
                <LayoutGrid size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="discover-cat-grid">
              {categoryShelves.slice(0, 4).map(({ name, sample }) => (
                <button
                  type="button"
                  key={name}
                  className="discover-cat-card"
                  onClick={() => {
                    if (onSearchCatalog) onSearchCatalog('', name);
                    else onNavigate('books');
                  }}
                >
                  <span className="discover-cat-stage" aria-hidden="true">
                    <span className="discover-cat-book">
                      <BookCoverImage
                        book={sample}
                        width={110}
                        height={165}
                        loading="lazy"
                        className="discover-cat-cover-img"
                      />
                    </span>
                  </span>
                  <span className="discover-cat-name">{name}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {isAuthenticated && bookshelf ? (
          <section className="reader-summary" aria-label="Your borrowing summary">
            <div>
              <strong>{bookshelf.fullName}</strong>
              <p>
                {bookshelf.activeLoans.length} books on loan · {bookshelf.activeHolds.length}{' '}
                reservations
              </p>
            </div>
            <button className="btn btn-secondary" onClick={() => onNavigate('bookshelf')}>
              My Bookshelf <ArrowRight size={16} aria-hidden="true" />
            </button>
          </section>
        ) : !isAuthenticated ? (
          <div className="reader-summary">
            <p>A library account lets you borrow books and reserve your next read.</p>
            <button className="btn btn-secondary" onClick={openRegisterModal}>
              Create Account
            </button>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <>
      <section className="discover-hero-band discover-hero-band--compact">
        <div className="discover-hero-header">
          <div>
            <div className="eyebrow">Circulation overview</div>
            <h2 className="discover-hero-title">At the library desk</h2>
            <p className="discover-hero-sub">Returns, reservations and the collection at a glance.</p>
          </div>
          <div className="row-actions">
            {onOpenScanner ? (
              <button className="btn btn-secondary" onClick={onOpenScanner}>
                <Camera size={16} aria-hidden="true" /> Scan a code
              </button>
            ) : null}
            <button className="btn btn-primary" onClick={onOpenBorrowBook}>
              <Repeat size={16} aria-hidden="true" /> Issue Loan
            </button>
          </div>
        </div>
      </section>
      {catalogError}
      <dl className="operational-summary" aria-label="Library metrics" aria-busy={loadingBooks || loadingStaff}>
        <div>
          <dt>Available copies</dt>
          <dd>{inventoryPending ? '—' : inventory.available ?? '—'}</dd>
          <small>
            {inventoryPending
              ? 'Inventory unavailable'
              : inventory.total === null
                ? 'Copy counts unavailable'
                : `of ${inventory.total} physical copies`}
          </small>
        </div>
        <div>
          <dt>Active loans</dt>
          <dd>{displayStaff(activeLoans.length)}</dd>
          <small>Currently checked out</small>
        </div>
        <div data-attention={!staffPending && overdueLoans.length > 0 ? 'true' : undefined}>
          <dt>Overdue loans</dt>
          <dd className={overdueLoans.length ? 'attention-number' : undefined}>
            {displayStaff(overdueLoans.length)}
          </dd>
          <small>Return follow-up needed</small>
        </div>
        <div>
          <dt>Ready for pickup</dt>
          <dd>{displayStaff(readyHolds.length)}</dd>
          <small>
            {staffPending ? 'Reservations unavailable' : `${activeHolds.length} total reservations`}
          </small>
        </div>
      </dl>
      <div className="two-col-grid">
        <section className="overview-section" aria-labelledby="priority-loans-heading">
          <div className="overview-section-header">
            <div>
              <h3 id="priority-loans-heading">Returns to follow up</h3>
              <p className="card-subtitle">Earliest due dates first</p>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => onNavigate('loans')}>
              Open Loans Desk <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
          {loadingStaff ? (
            <TableSkeleton rows={4} label="Loading circulation" />
          ) : staffError ? (
            <p className="field-hint">
              Circulation data could not be loaded. Retry using the message above.
            </p>
          ) : !priorityLoans.length ? (
            <EmptyState
              flat
              icon={<Repeat size={22} />}
              title="No active loans"
              description="New checkouts will appear here."
              action={
                <button className="btn btn-secondary" onClick={onOpenBorrowBook}>
                  Issue a loan
                </button>
              }
            />
          ) : (
            <div className="queue-list operational-queue">
              {priorityLoans.map((loan) => (
                <div className="queue-row" key={loan.id}>
                  <div className="queue-row-main">
                    <div className="queue-row-top">
                      <span className="queue-row-title">{loan.bookTitle}</span>
                      {loan.overdue ? <StatusBadge tone="danger">Overdue</StatusBadge> : null}
                    </div>
                    <p className="queue-row-sub">
                      {loan.memberName} · Due {formatCalendarDate(loan.dueOn)}
                    </p>
                    <p className="queue-row-sub">
                      {describeLoanSchedule(loan.dueOn, loan.returnedOn, loan.overdue)}
                    </p>
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    aria-label={`Return Book: ${loan.bookTitle}`}
                    onClick={() => onRequestReturnLoan(loan)}
                  >
                    Return Book
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
        <div className="overview-side-stack">
          <section className="overview-section" aria-labelledby="attention-heading">
            <div className="overview-section-header">
              <h3 id="attention-heading">Desk priorities</h3>
            </div>
            <button className="task-link" onClick={() => onNavigate('loans')}>
              <span>Reservations waiting</span>
              <strong>{displayStaff(activeHolds.filter((h) => h.status === 'WAITING').length)}</strong>
            </button>
            <button className="task-link" onClick={() => onNavigate('loans')}>
              <span>Outstanding fines</span>
              <strong>{displayStaff(formatCurrency(fineTotal))}</strong>
            </button>
            <button className="task-link" onClick={() => onNavigate('members')}>
              <span>Active members</span>
              <strong>{displayStaff(members.filter((m) => m.active !== false).length)}</strong>
            </button>
          </section>
          <section className="overview-section" aria-labelledby="collection-summary-heading">
            <div className="overview-section-header">
              <h3 id="collection-summary-heading">Collection inventory</h3>
            </div>
            {!inventoryPending && inventory.total !== null && inventory.total > 0 ? (
              <div className="inventory-meter" aria-hidden="true">
                {inventory.available ? (
                  <span
                    className="inventory-meter-seg inventory-meter-available"
                    style={{ flexGrow: inventory.available }}
                  />
                ) : null}
                {inventory.loaned ? (
                  <span
                    className="inventory-meter-seg inventory-meter-loaned"
                    style={{ flexGrow: inventory.loaned }}
                  />
                ) : null}
                {inventory.onHold ? (
                  <span
                    className="inventory-meter-seg inventory-meter-hold"
                    style={{ flexGrow: inventory.onHold }}
                  />
                ) : null}
              </div>
            ) : null}
            <dl className="detail-stats">
              <div>
                <dt>Catalog titles</dt>
                <dd>{inventoryPending ? '—' : books.length}</dd>
              </div>
              <div>
                <dt>Copies on loan</dt>
                <dd>{inventoryPending ? '—' : inventory.loaned ?? '—'}</dd>
              </div>
              <div>
                <dt>Copies reserved</dt>
                <dd>{inventoryPending ? '—' : inventory.onHold ?? '—'}</dd>
              </div>
            </dl>
            <div className="row-actions section-actions">
              <button className="btn btn-secondary btn-sm" onClick={onOpenAddBook}>
                <Plus size={14} aria-hidden="true" /> Add book
              </button>
              <button className="btn btn-ghost btn-sm" onClick={onOpenRegisterMember}>
                <UserPlus size={14} aria-hidden="true" /> Register member
              </button>
            </div>
          </section>
        </div>
      </div>
      <section className="overview-section" aria-labelledby="recent-checkouts-heading">
        <div className="overview-section-header">
          <h3 id="recent-checkouts-heading">Latest active checkouts</h3>
          <span className="field-hint">Current loans, newest first</span>
        </div>
        {staffPending ? (
          <p className="field-hint section-actions">
            Circulation data unavailable while loading or retrying.
          </p>
        ) : recentLoans.length ? (
          <div className="activity-list">
            {recentLoans.map((loan) => (
              <div key={loan.id} className="activity-row">
                <div>
                  <strong>{loan.bookTitle}</strong>
                  <p className="queue-row-sub">
                    {loan.memberName} · {loan.copyBarcode}
                  </p>
                </div>
                <span className="text-secondary">{formatCalendarDate(loan.borrowedOn)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="field-hint section-actions">No active checkout activity.</p>
        )}
      </section>
    </>
  );
}
