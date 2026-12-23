import { useEffect, useRef } from 'react';
import {
  BookmarkCheck,
  BookOpen,
  Compass,
  KeyRound,
  LogIn,
  LogOut,
  Repeat,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { formatRoleLabel, getPrimaryRole } from '@/utils/roles';

export type NavTab = 'overview' | 'books' | 'bookshelf' | 'loans' | 'members' | 'admin';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  counts: {
    books: number;
    myLoans?: number | null;
    activeLoans: number | null;
    overdueLoans: number | null;
    members: number | null;
  };
  onOpenChangePassword?: () => void;
}

interface NavEntry {
  id: NavTab;
  label: string;
  icon: typeof Compass;
  count?: number | null;
  badgeTone?: 'danger';
}

export function Sidebar({
  activeTab,
  onSelectTab,
  mobileOpen,
  onCloseMobile,
  counts,
  onOpenChangePassword,
}: SidebarProps) {
  const { user, isAuthenticated, isStaff, isAdmin, openSignInModal, logout } =
    useAuth();

  const sidebarRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onCloseMobile);
  closeRef.current = onCloseMobile;
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const main = document.querySelector<HTMLElement>('.main-column');
    const bottom = document.querySelector<HTMLElement>('.bottom-nav');
    const previousOverflow = document.body.style.overflow;
    if (main) main.inert = true;
    if (bottom) bottom.inert = true;
    document.body.style.overflow = 'hidden';
    sidebarRef.current?.querySelector<HTMLButtonElement>('.drawer-close-btn')?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); }
      if (e.key !== 'Tab') return;
      const buttons = Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]') ?? [])
        .filter(el => el.getClientRects().length > 0);
      const first = buttons[0], last = buttons.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    const onResize = () => { if (window.innerWidth >= 1024) closeRef.current(); };
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      if (main) main.inert = false;
      if (bottom) bottom.inert = false;
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      previous?.focus();
    };
  }, [mobileOpen]);

  const primaryRole = getPrimaryRole(user?.roles);

  const navSections: Array<{ title: string; key: 'menu' | 'circulation' | 'admin'; items: NavEntry[] }> = [
    {
      title: 'Menu',
      key: 'menu',
      items: [
        { id: 'overview', label: isStaff ? 'Overview' : 'Discover', icon: Compass },
        { id: 'books', label: 'Books Catalog', icon: BookOpen, count: counts.books },
        {
          id: 'bookshelf',
          label: 'My Bookshelf',
          icon: BookmarkCheck,
          count: isAuthenticated ? counts.myLoans : null,
        },
      ],
    },
    {
      title: 'Circulation',
      key: 'circulation',
      items: [
        {
          id: 'loans',
          label: 'Loans & Returns',
          icon: Repeat,
          count: isStaff ? counts.activeLoans : null,
          badgeTone: isStaff && counts.overdueLoans && counts.overdueLoans > 0 ? 'danger' : undefined,
        },
        {
          id: 'members',
          label: 'Members',
          icon: Users,
          count: isStaff ? counts.members : null,
        },
      ],
    },
    {
      title: 'Admin',
      key: 'admin',
      items: [
        {
          id: 'admin',
          label: 'Staff & Accounts',
          icon: ShieldCheck,
        },
      ],
    },
  ];

  const handleSelect = (tab: NavTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  return (
    <>
      <div
        className="sidebar-backdrop"
        data-open={mobileOpen ? 'true' : 'false'}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        ref={sidebarRef}
        role={mobileOpen ? 'dialog' : undefined}
        aria-modal={mobileOpen ? true : undefined}
        id="app-sidebar"
        className="sidebar"
        data-open={mobileOpen ? 'true' : 'false'}
        aria-label="Workspace sidebar"
      >
        <div className="sidebar-top">
          <div className="brand-block">
            <div className="brand-identity">
              <div>
                <div className="brand-name">Athenaeum</div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon drawer-close-btn"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <nav aria-label="Workspace sections">
            {navSections
              .filter(
                (section) =>
                  section.key === 'menu' ||
                  (section.key === 'circulation' && isStaff) ||
                  (section.key === 'admin' && isAdmin),
              )
              .map((section) => (
                <div key={section.key}>
                  <div className="nav-section-label">{section.title}</div>
                  <ul className="nav-list">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const isCurrent = activeTab === item.id;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            className="nav-item-btn"
                            aria-current={isCurrent ? 'page' : undefined}
                            onClick={() => handleSelect(item.id)}
                          >
                            <span className="nav-item-left">
                              <span className="nav-icon-circle" aria-hidden="true">
                                <Icon size={15} />
                              </span>
                              <span>{item.label}</span>
                            </span>
                            {item.count !== undefined && item.count !== null ? (
                              <span className="nav-count" data-tone={item.badgeTone}>
                                {item.count}
                              </span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
          </nav>

          <div className="sidebar-divider" aria-hidden="true" />

          <div className="sidebar-utility-list">
            {isAuthenticated && user ? (
              <>
                {onOpenChangePassword ? (
                  <button
                    type="button"
                    className="sidebar-utility-btn"
                    onClick={() => {
                      onOpenChangePassword();
                      onCloseMobile();
                    }}
                    title="Change password"
                  >
                    <span className="nav-icon-circle" aria-hidden="true">
                      <KeyRound size={14} />
                    </span>
                    <span>Password</span>
                  </button>
                ) : null}
                <button type="button" className="sidebar-utility-btn" onClick={logout}>
                  <span className="nav-icon-circle" aria-hidden="true">
                    <LogOut size={14} />
                  </span>
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <button type="button" className="sidebar-utility-btn" onClick={openSignInModal}>
                <span className="nav-icon-circle" aria-hidden="true">
                  <LogIn size={14} />
                </span>
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>

        <div className="sidebar-spacer" aria-hidden="true" />

        <div className="sidebar-footer">
          {isAuthenticated && user ? (
            <div className="sidebar-user-compact">
              <div className="user-panel-email" title={user.email}>
                {user.email}
              </div>
              <span className="sidebar-user-meta">{formatRoleLabel(primaryRole)}</span>
            </div>
          ) : null}

          <div className="sidebar-art-card" aria-hidden="true">
            <div className="sidebar-art-tile">
              <svg viewBox="0 0 112 112" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path
                  d="M28 -6C34 28 60 58 26 118"
                  stroke="#18191C"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                />
                <path
                  d="M92 -4C62 24 54 62 96 116"
                  stroke="#18191C"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                />
                <circle cx="42" cy="40" r="8" fill="#15181C" stroke="#FFFFFF" strokeWidth="3" />
                <circle cx="76" cy="84" r="14" fill="#15181C" stroke="#FFFFFF" strokeWidth="2.5" />
              </svg>
            </div>
            <span className="sidebar-art-caption">Book Library</span>
          </div>
        </div>
      </aside>
    </>
  );
}
