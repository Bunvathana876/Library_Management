import { describe, expect, it } from 'vitest';
import { ApiError, defaultStatusMessage, formatApiErrorMessage, parseProblemDetail } from '@/utils/errors';

describe('errors utilities', () => {
  it('parses RFC 7807 ProblemDetail with validation field errors', () => {
    const err = parseProblemDetail(400, {
      title: 'Bad Request',
      status: 400,
      detail: 'Request validation failed',
      errors: {
        title: 'Title is required',
        publicationYear: 'Publication year must be positive',
      },
    });

    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
    expect(err.detail).toBe('Request validation failed');
    expect(err.fieldErrors.title).toBe('Title is required');
    expect(err.fieldErrors.publicationYear).toBe('Publication year must be positive');
  });

  it('falls back to status messages for non-object or plain-string bodies', () => {
    expect(parseProblemDetail(503, 'upstream unavailable').detail).toBe(
      'The library service is temporarily unavailable. Please wait a moment and try again.',
    );
    expect(parseProblemDetail(500, null, 'Something went wrong').detail).toBe('Something went wrong');
  });

  it('returns user-friendly status messages without internal tech stack leaks', () => {
    expect(defaultStatusMessage(400)).toContain('Invalid request');
    expect(defaultStatusMessage(401)).toContain('Authentication is required');
    expect(defaultStatusMessage(403)).toContain('do not have permission');
    expect(defaultStatusMessage(404)).toContain('could not be found');
    expect(defaultStatusMessage(409)).toContain('conflicts with existing data');

    for (const status of [502, 503, 504]) {
      const message = defaultStatusMessage(status);
      expect(message).toBe('The library service is temporarily unavailable. Please wait a moment and try again.');
      expect(message).not.toContain('Spring Boot');
      expect(message).not.toContain('8080');
    }

    expect(defaultStatusMessage(418, 'Custom fallback')).toBe('Custom fallback');
  });

  it('explains book deletion FK constraint 409 conflicts clearly', () => {
    const err = new ApiError(409, 'This operation violates a database constraint');
    expect(formatApiErrorMessage(err, 'deleteBook')).toContain('existing loan history');
    expect(formatApiErrorMessage(err)).toBe('This operation violates a database constraint');
  });

  it('provides user-friendly message without stack details when network fetch fails', () => {
    const err = new TypeError('Failed to fetch');
    const message = formatApiErrorMessage(err);
    expect(message).toContain('Unable to reach the library server');
    expect(message).not.toContain('Spring Boot');
    expect(message).not.toContain('8080');
  });
});
