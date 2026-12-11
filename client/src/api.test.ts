import { describe, expect, it } from 'vitest';
import { initials, shortDate } from './api';

describe('display helpers', () => {
  it('creates readable initials from an organization name', () => {
    expect(initials('Gatherwell Studio')).toBe('GS');
  });

  it('formats an event date without changing the underlying value', () => {
    expect(shortDate('2027-01-14T12:00:00.000Z')).toMatch(/Jan/);
  });
});
