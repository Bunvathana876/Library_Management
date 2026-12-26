-- Targeted partial and functional indexes for active circulation, unread notifications,
-- token/limit cleanup, category filtering, and case-insensitive book suggestion lookups.

CREATE INDEX IF NOT EXISTS idx_loans_active_due
    ON loans (due_on)
    WHERE returned_on IS NULL;

CREATE INDEX IF NOT EXISTS idx_loans_member_active
    ON loans (member_id, due_on)
    WHERE returned_on IS NULL;

CREATE INDEX IF NOT EXISTS idx_holds_ready_expiry
    ON holds (expires_on, book_id)
    WHERE status = 'READY_FOR_PICKUP';

CREATE INDEX IF NOT EXISTS idx_notifications_member_unread
    ON notifications (recipient_member_id)
    WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_registration_limits_until
    ON registration_limits (until_at);

CREATE INDEX IF NOT EXISTS idx_registration_tokens_expires
    ON registration_tokens (expires_at);

CREATE INDEX IF NOT EXISTS idx_membership_claims_expires
    ON membership_claims (expires_at);

CREATE INDEX IF NOT EXISTS idx_book_suggestions_title_author
    ON book_suggestions (lower(title), lower(author));

CREATE INDEX IF NOT EXISTS idx_books_lower_category
    ON books (lower(btrim(category)))
    WHERE category IS NOT NULL;
