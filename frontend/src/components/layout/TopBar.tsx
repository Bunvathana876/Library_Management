import {
  Camera,
  ChevronDown,
  LogIn,
  Menu,
  Moon,
  Plus,
  Repeat,
  Search,
  Sun,
  UserPlus,
} from 'lucide-react';
import { NotificationBell } from '@/components/ui/NotificationBell';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import type { NavTab } from '@/components/layout/Sidebar';
import type { NotificationItem } from '@/types/api';

interface TopBarProps {
  activeTab: NavTab;
  mobileMenuOpen: boolean;
  onOpenMobileMenu: () => void;
  onQuickSearch: () => void;
  onOpenAddBook: () => void;
  onOpenBorrowBook: () => void;
  onOpenRegisterMember: () => void;
  onOpenScanner?: () => void;
  notifications?: NotificationItem[];
  unreadNotificationCount?: number;
  loadingNotifications?: boolean;
  onRefreshNotifications?: () => void;
  onMarkNotificationRead?: (id: number) => Promise<void>;
  onMarkAllNotificationsRead?: () => Promise<void>;
  onNavigateBookshelf?: () => void;
}

const PAGE_TITLES: Record<NavTab, { title: string; subtitle: string }> = {
  overview: {
    title: 'Discover',
    subtitle: 'Collection inventory, circulation status, and quick actions',
  },
  books: {
    title: 'Books Catalog',
    subtitle: 'Browse, filter, and manage titles in the collection',
  },
  bookshelf: {
    title: 'My Bookshelf',
    subtitle: 'Active checkouts with due-date countdowns, 14-day renewals, holds, and history',
  },
  loans: {
    title: 'Loans & Returns',
    subtitle: 'Active checkouts, overdue alerts, holds queue, and barcode scanning',
  },
  members: {
    title: 'Member Directory',
    subtitle: 'Registered borrowers, member QR passes, and active loan standing',
  },
  admin: {
    title: 'Staff & Accounts',
    subtitle: 'Create staff or member accounts and review role permissions',
  },
};

function displayUserLabel(email: string): string {
  const local = email.split('@')[0] ?? email;
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function TopBar({
  activeTab,
  mobileMenuOpen,
  onOpenMobileMenu,
  onQuickSearch,
  onOpenAddBook,
  onOpenBorrowBook,
  onOpenRegisterMember,
  onOpenScanner,
  notifications = [],
  unreadNotificationCount = 0,
  loadingNotifications = false,
  onRefreshNotifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNavigateBookshelf,
}: TopBarProps) {
  const { user, isAuthenticated, isStaff, openSignInModal, openRegisterModal } = useAuth();
  const { renderedScheme, toggleTheme } = useTheme();
  const meta = PAGE_TITLES[activeTab];
  const headingText = activeTab === 'overview' && isStaff ? 'Library Overview' : meta.title;

  const themeToggleLabel =
    renderedScheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  const friendlyName = user?.email ? displayUserLabel(user.email) : '';
  const avatarInitial = friendlyName.charAt(0).toUpperCase() || 'A';

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="btn btn-secondary btn-icon mobile-nav-trigger"
          onClick={onOpenMobileMenu}
          aria-expanded={mobileMenuOpen}
          aria-label="Open navigation menu"
          aria-controls="app-sidebar"
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <div>
          <h1 className="topbar-title">{headingText}</h1>
        </div>
      </div>

      <div className="topbar-actions">
        {activeTab !== 'books' && activeTab !== 'overview' ? (
          <button
            type="button"
            className="quick-search-trigger"
            onClick={onQuickSearch}
            aria-label="Jump to catalog search (press slash)"
            title="Jump to catalog search (/)"
          >
            <Search size={15} aria-hidden="true" />
            <span className="quick-search-label">Search catalog</span>
            <kbd className="kbd-hint">/</kbd>
          </button>
        ) : null}

        {isStaff && activeTab === 'books' ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenAddBook}>
            <Plus size={16} aria-hidden="true" />
            <span>Add Book</span>
          </button>
        ) : null}

        {isStaff && activeTab === 'loans' ? (
          <>
            {onOpenScanner ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm topbar-scan"
                aria-label="Scan checkout"
                onClick={onOpenScanner}
              >
                <Camera size={16} aria-hidden="true" />
                <span>Scan</span>
              </button>
            ) : null}
            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenBorrowBook}>
              <Repeat size={16} aria-hidden="true" />
              <span>Borrow Book</span>
            </button>
          </>
        ) : null}

        {isStaff && activeTab === 'members' ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenRegisterMember}>
            <UserPlus size={16} aria-hidden="true" />
            <span>Register Member</span>
          </button>
        ) : null}

        {!isAuthenticated ? (
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={openRegisterModal}>
              <UserPlus size={16} aria-hidden="true" />
              <span>Create Account</span>
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={openSignInModal}>
              <LogIn size={16} aria-hidden="true" />
              <span>Sign In</span>
            </button>
          </>
        ) : (
          <>
            {user && onNavigateBookshelf ? (
              <button
                type="button"
                className="topbar-user-chip"
                onClick={onNavigateBookshelf}
                title={user.email}
              >
                <span className="topbar-avatar" aria-hidden="true">
                  {avatarInitial}
                </span>
                <span className="topbar-user-name">{friendlyName}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
            ) : null}
            {onRefreshNotifications &&
            onMarkNotificationRead &&
            onMarkAllNotificationsRead &&
            onNavigateBookshelf ? (
              <NotificationBell
                unreadCount={unreadNotificationCount}
                items={notifications}
                loading={loadingNotifications}
                onRefresh={onRefreshNotifications}
                onMarkRead={onMarkNotificationRead}
                onMarkAllRead={onMarkAllNotificationsRead}
                onNavigateToShelf={onNavigateBookshelf}
              />
            ) : null}
          </>
        )}

        <button
          type="button"
          className="btn btn-secondary btn-icon"
          onClick={toggleTheme}
          aria-label={themeToggleLabel}
          title={themeToggleLabel}
        >
          {renderedScheme === 'dark' ? (
            <Sun size={17} aria-hidden="true" />
          ) : (
            <Moon size={17} aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
}
