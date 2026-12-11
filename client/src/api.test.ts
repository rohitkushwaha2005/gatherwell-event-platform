import { describe, expect, it } from 'vitest';
import { initials, shortDate, validateRegistrationAnswers } from './api';

describe('display helpers', () => {
  it('creates readable initials from an organization name', () => {
    expect(initials('Gatherwell Studio')).toBe('GS');
  });

  it('formats an event date without changing the underlying value', () => {
    expect(shortDate('2027-01-14T12:00:00.000Z')).toMatch(/Jan/);
  });

  it('validates required and typed fields in a dynamic registration form', () => {
    const fields = [
      { id: 'name', label: 'Full name', type: 'text', required: true },
      { id: 'email', label: 'Email address', type: 'email', required: true }
    ];
    expect(validateRegistrationAnswers(fields, { name: 'Morgan', email: 'invalid' }).success).toBe(false);
    expect(validateRegistrationAnswers(fields, { name: 'Morgan', email: 'morgan@example.com' }).success).toBe(true);
  });
});
