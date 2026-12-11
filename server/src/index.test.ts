import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

const mocks = vi.hoisted(() => ({
  organizationFindUnique: vi.fn(),
  eventFindMany: vi.fn(), eventFindFirst: vi.fn(), eventFindUnique: vi.fn(),
  eventUpdateMany: vi.fn(), ticketUpdateMany: vi.fn(), registrationCreate: vi.fn(), transaction: vi.fn()
}));

vi.mock('./db', () => ({ prisma: {
  organization: { create: vi.fn(), findUnique: mocks.organizationFindUnique },
  event: { findMany: mocks.eventFindMany, findFirst: mocks.eventFindFirst, findUnique: mocks.eventFindUnique, updateMany: mocks.eventUpdateMany },
  ticketCategory: { updateMany: mocks.ticketUpdateMany },
  registration: { create: mocks.registrationCreate, findMany: vi.fn() },
  $transaction: mocks.transaction
} }));

let app: any;
const token = (organizationId: string) => jwt.sign({}, 'test-secret-that-is-long-enough-to-use', { subject: organizationId, expiresIn: '1h' });
const cookie = (organizationId: string) => `event_session=${token(organizationId)}`;
const eventFixture: any = {
  id: 'evt_1', name: 'A good gathering', slug: 'a-good-gathering', description: 'Meet and learn', category: 'Community',
  eventDate: new Date(Date.now() + 86400000), startTime: '10:00', endTime: '11:00', venue: 'The Hall', mode: 'OFFLINE',
  status: 'PUBLISHED', registrationStart: null, registrationEnd: null, capacity: 2, remainingCapacity: 2,
  pageConfig: { title: 'A good gathering', sections: [] }, formConfig: [
    { id: 'name', label: 'Full name', type: 'text', required: true },
    { id: 'email', label: 'Email', type: 'email', required: true }
  ], ticketCategories: [{ id: 'ticket_1', name: 'General', quantity: 2, remainingQuantity: 2 }]
};

beforeAll(async () => {
  process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-use';
  const module = await import('./index');
  app = module.app;
});
beforeEach(() => vi.clearAllMocks());

describe('server access control', () => {
  it('rejects event queries without an authenticated session', async () => {
    const response = await request(app).get('/api/events');
    expect(response.status).toBe(401);
    expect(mocks.eventFindMany).not.toHaveBeenCalled();
  });

  it('scopes event queries to the organization in the verified token', async () => {
    mocks.eventFindMany.mockResolvedValue([{ id: 'evt_a' }]);
    const response = await request(app).get('/api/events').set('Cookie', cookie('org_a'));
    expect(response.status).toBe(200);
    expect(mocks.eventFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { organizationId: 'org_a' } }));
  });

  it('does not return another organization’s event by ID', async () => {
    mocks.eventFindFirst.mockResolvedValue(null);
    const response = await request(app).get('/api/events/evt_b').set('Cookie', cookie('org_a'));
    expect(response.status).toBe(404);
    expect(mocks.eventFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'evt_b', organizationId: 'org_a' } }));
  });

  it('never returns a password hash in the sign-in response', async () => {
    const passwordHash = await bcrypt.hash('a-safe-password', 4);
    mocks.organizationFindUnique.mockResolvedValue({ id: 'org_a', name: 'Studio A', email: 'a@example.com', phone: '5551234567', description: '', logoUrl: null, passwordHash });
    const response = await request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'a-safe-password' });
    expect(response.status).toBe(200);
    expect(response.body.organization.passwordHash).toBeUndefined();
    expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
  });
});

describe('public registration', () => {
  it('rejects missing required dynamic fields before opening a transaction', async () => {
    mocks.eventFindUnique.mockResolvedValue(eventFixture);
    const response = await request(app).post('/api/public/events/a-good-gathering/register').send({ ticketCategoryId: 'ticket_1', answers: { name: 'Morgan' } });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/Email is required/);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('saves valid participant answers and returns a registration reference', async () => {
    mocks.eventFindUnique.mockResolvedValue(eventFixture);
    mocks.transaction.mockImplementation(async (callback: any) => callback({
      event: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      ticketCategory: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      registration: { create: vi.fn().mockResolvedValue({ publicId: 'reg_123', name: 'Morgan Lee', email: 'morgan@example.com', createdAt: new Date() }) }
    }));
    const response = await request(app).post('/api/public/events/a-good-gathering/register').send({ ticketCategoryId: 'ticket_1', answers: { name: 'Morgan Lee', email: 'morgan@example.com' } });
    expect(response.status).toBe(201);
    expect(response.body.registration.id).toBe('reg_123');
    expect(response.body.emailSent).toBe(false);
  });

  it('stops registration when the atomic event capacity check reports full', async () => {
    mocks.eventFindUnique.mockResolvedValue(eventFixture);
    mocks.transaction.mockImplementation(async (callback: any) => callback({
      event: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
      ticketCategory: { updateMany: vi.fn() },
      registration: { create: vi.fn() }
    }));
    const response = await request(app).post('/api/public/events/a-good-gathering/register').send({ ticketCategoryId: 'ticket_1', answers: { name: 'Morgan Lee', email: 'morgan@example.com' } });
    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/closed|full/i);
  });

  it('does not expose unpublished event pages', async () => {
    mocks.eventFindUnique.mockResolvedValue({ ...eventFixture, status: 'DRAFT' });
    const response = await request(app).get('/api/public/events/a-good-gathering');
    expect(response.status).toBe(404);
  });
});
