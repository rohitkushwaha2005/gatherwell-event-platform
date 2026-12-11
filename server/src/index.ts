import dotenv from 'dotenv';
import express, { type NextFunction, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from './db';
import type { AuthRequest } from './types';

const app = express();
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();
const port = Number(process.env.PORT || 4000);
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 24) console.warn('Set JWT_SECRET to a random value of at least 24 characters.');

app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser() as any);
const uploadDirectory = path.resolve(process.cwd(), '../uploads');
fs.mkdirSync(uploadDirectory, { recursive: true });
app.use('/uploads', express.static(uploadDirectory, { dotfiles: 'deny', maxAge: '1d', immutable: true }));
const imageUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, done) => done(null, uploadDirectory),
    filename: (_req, file, done) => done(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
  }),
  fileFilter: (_req, file, done) => done(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)),
  limits: { fileSize: 5 * 1024 * 1024, files: 2 }
});
app.use('/api/auth', rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false }) as any);
app.use('/api/public', rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false }) as any);

const fail = (res: Response, status: number, message: string) => res.status(status).json({ error: message });
const auth = (req: AuthRequest, res: Response, next: NextFunction) => {
  const token = req.cookies?.event_session;
  if (!token) return fail(res, 401, 'Please sign in to continue.');
  try {
    const payload = jwt.verify(token, secret || 'development-secret-change-me') as { sub: string };
    req.organizationId = payload.sub;
    next();
  } catch { return fail(res, 401, 'Your session has expired. Please sign in again.'); }
};

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100), email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(7).max(30), password: z.string().min(8).max(100), description: z.string().max(1000).optional().default('')
});
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const eventSchema = z.object({
  name: z.string().trim().min(2).max(140), description: z.string().max(5000).optional().default(''),
  category: z.string().max(80).optional().default('Other'), eventDate: z.string().datetime(),
  startTime: z.string().max(20).optional().default(''), endTime: z.string().max(20).optional().default(''),
  venue: z.string().max(300).optional().default(''), mode: z.enum(['ONLINE', 'OFFLINE']).optional().default('OFFLINE'),
  organizerName: z.string().max(120).optional().default(''), contactEmail: z.string().email().or(z.literal('')).optional().default(''),
  capacity: z.number().int().min(1).max(100000).default(100), registrationStart: z.string().datetime().nullable().optional(),
  registrationEnd: z.string().datetime().nullable().optional(),
  bannerUrl: z.string().max(500).nullable().optional(), logoUrl: z.string().max(500).nullable().optional(),
  ticketCategories: z.array(z.object({ name: z.string().trim().min(1).max(80), quantity: z.number().int().min(1).max(100000) })).min(1).max(12).optional(),
  pageConfig: z.record(z.string(), z.unknown()).optional(), formConfig: z.array(z.object({ id: z.string(), label: z.string().min(1).max(80),
    type: z.enum(['text','textarea','email','phone','number','select','radio','checkbox','date']), required: z.boolean(), options: z.array(z.string()).optional() })).optional()
});

const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 60 * 60 * 1000, path: '/' };
function setSession(res: Response, organizationId: string) {
  const token = jwt.sign({}, secret || 'development-secret-change-me', { subject: organizationId, expiresIn: '7d' });
  res.cookie('event_session', token, cookieOptions);
}
const organizationView = (org: { id: string; name: string; email: string; phone: string; description: string; logoUrl: string | null }) => ({
  id: org.id, name: org.name, email: org.email, phone: org.phone, description: org.description, logoUrl: org.logoUrl
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

app.post('/api/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, parsed.error.issues[0]?.message || 'Please check the form.');
  try {
    const data = parsed.data;
    const { password, ...organizationData } = data;
    const organization = await prisma.organization.create({ data: { ...organizationData, passwordHash: await bcrypt.hash(password, 12) }, select: { id: true, name: true, email: true, phone: true, description: true, logoUrl: true } });
    setSession(res, organization.id);
    return res.status(201).json({ organization: organizationView(organization) });
  } catch (e: any) { if (e.code === 'P2002') return fail(res, 409, 'An account with that email already exists.'); throw e; }
});
app.post('/api/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, 'Enter a valid email and password.');
  const org = await prisma.organization.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
  if (!org || !(await bcrypt.compare(parsed.data.password, org.passwordHash))) return fail(res, 401, 'Email or password is incorrect.');
  setSession(res, org.id);
  return res.json({ organization: organizationView(org) });
});
app.post('/api/auth/logout', (_req, res) => res.clearCookie('event_session', { ...cookieOptions, maxAge: undefined }).json({ ok: true }));
app.get('/api/auth/me', auth, async (req: AuthRequest, res) => {
  const org = await prisma.organization.findUnique({ where: { id: req.organizationId }, select: { id: true, name: true, email: true, phone: true, description: true, logoUrl: true } });
  return org ? res.json({ organization: organizationView(org) }) : fail(res, 401, 'Account not found.');
});
app.get('/api/organizations/me', auth, async (req: AuthRequest, res) => {
  const org = await prisma.organization.findUnique({ where: { id: req.organizationId }, select: { id: true, name: true, email: true, phone: true, description: true, logoUrl: true } });
  return org ? res.json(org) : fail(res, 404, 'Organization not found.');
});
app.put('/api/organizations/me/logo', auth, imageUpload.single('logo') as any, async (req: AuthRequest, res) => {
  if (!req.file) return fail(res, 400, 'Choose a JPG, PNG, or WebP logo under 5 MB.');
  const organization = await prisma.organization.update({ where: { id: req.organizationId }, data: { logoUrl: `/uploads/${req.file.filename}` }, select: { id: true, name: true, email: true, phone: true, description: true, logoUrl: true } });
  return res.json({ organization });
});

app.get('/api/dashboard/stats', auth, async (req: AuthRequest, res) => {
  const organizationId = req.organizationId!;
  const [totalEvents, activeEvents, registrationCount, events, recentRegistrations] = await Promise.all([
    prisma.event.count({ where: { organizationId } }), prisma.event.count({ where: { organizationId, status: 'PUBLISHED' } }),
    prisma.registration.count({ where: { event: { organizationId } } }),
    prisma.event.findMany({ where: { organizationId }, include: { _count: { select: { registrations: true } } }, orderBy: { eventDate: 'asc' } }),
    prisma.registration.findMany({ where: { event: { organizationId } }, include: { event: { select: { id: true, name: true } }, ticketCategory: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 6 })
  ]);
  return res.json({ totalEvents, activeEvents, registrationCount, events, recentRegistrations });
});

function slugify(input: string) { return input.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'event'; }
function defaultPage(name: string, description: string) {
  return { accent: '#4f46e5', font: 'Inter', sections: [
    { id: 'about', title: 'About the event', body: description, visible: true },
    { id: 'schedule', title: 'Schedule', body: 'Doors open · Welcome · Main programme · Closing', visible: true },
    { id: 'venue', title: 'Venue', body: 'Add venue details in your event settings.', visible: true },
    { id: 'faq', title: 'Frequently asked questions', body: 'Registration is free. Your confirmation includes your registration ID.', visible: true }
  ], title: name };
}
const defaultForm = [
  { id: 'name', label: 'Full name', type: 'text', required: true },
  { id: 'email', label: 'Email address', type: 'email', required: true },
  { id: 'phone', label: 'Phone number', type: 'phone', required: false }
];

app.get('/api/events', auth, async (req: AuthRequest, res) => {
  const events = await prisma.event.findMany({ where: { organizationId: req.organizationId }, include: { ticketCategories: true, _count: { select: { registrations: true } } }, orderBy: { createdAt: 'desc' } });
  return res.json({ events });
});
app.post('/api/events', auth, async (req: AuthRequest, res) => {
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, parsed.error.issues[0]?.message || 'Check the event details.');
  const input = parsed.data;
  const categories = input.ticketCategories || [{ name: 'General Pass', quantity: input.capacity }];
  if (categories.reduce((n, t) => n + t.quantity, 0) < input.capacity) return fail(res, 400, 'Ticket quantities must add up to at least the event capacity.');
  let slug = slugify(input.name), suffix = 1;
  while (await prisma.event.findUnique({ where: { slug } })) slug = `${slugify(input.name)}-${++suffix}`;
  const event = await prisma.event.create({ data: {
    organizationId: req.organizationId!, name: input.name, slug, description: input.description, category: input.category,
    eventDate: new Date(input.eventDate), startTime: input.startTime, endTime: input.endTime, venue: input.venue,
    mode: input.mode, organizerName: input.organizerName, contactEmail: input.contactEmail, capacity: input.capacity,
    remainingCapacity: input.capacity, registrationStart: input.registrationStart ? new Date(input.registrationStart) : null,
    registrationEnd: input.registrationEnd ? new Date(input.registrationEnd) : null,
    pageConfig: (input.pageConfig || defaultPage(input.name, input.description)) as Prisma.InputJsonValue,
    formConfig: (input.formConfig || defaultForm) as Prisma.InputJsonValue,
    ticketCategories: { create: categories.map((c) => ({ name: c.name, quantity: c.quantity, remainingQuantity: c.quantity })) }
  }, include: { ticketCategories: true } });
  return res.status(201).json({ event });
});
app.get('/api/events/:id', auth, async (req: AuthRequest, res) => {
  const event = await prisma.event.findFirst({ where: { id: String(req.params.id), organizationId: req.organizationId }, include: { ticketCategories: true, _count: { select: { registrations: true } } } });
  return event ? res.json({ event }) : fail(res, 404, 'Event not found.');
});
app.post('/api/events/:id/media', auth, imageUpload.fields([{ name: 'banner', maxCount: 1 }, { name: 'logo', maxCount: 1 }]) as any, async (req: AuthRequest, res) => {
  const event = await prisma.event.findFirst({ where: { id: String(req.params.id), organizationId: req.organizationId }, select: { id: true } });
  if (!event) return fail(res, 404, 'Event not found.');
  const files = req.files as { banner?: Express.Multer.File[]; logo?: Express.Multer.File[] } | undefined;
  const data: { bannerUrl?: string; logoUrl?: string } = {};
  if (files?.banner?.[0]) data.bannerUrl = `/uploads/${files.banner[0].filename}`;
  if (files?.logo?.[0]) data.logoUrl = `/uploads/${files.logo[0].filename}`;
  if (!Object.keys(data).length) return fail(res, 400, 'Choose a banner or logo image (JPG, PNG, or WebP, up to 5 MB each).');
  const updated = await prisma.event.update({ where: { id: event.id }, data, include: { ticketCategories: true } });
  return res.json({ event: updated });
});
app.put('/api/events/:id', auth, async (req: AuthRequest, res) => {
  const parsed = eventSchema.partial().safeParse(req.body);
  if (!parsed.success) return fail(res, 400, parsed.error.issues[0]?.message || 'Check the event details.');
  const existing = await prisma.event.findFirst({ where: { id: String(req.params.id), organizationId: req.organizationId } });
  if (!existing) return fail(res, 404, 'Event not found.');
  const input = parsed.data;
  const update: any = { ...input };
  if (input.eventDate) update.eventDate = new Date(input.eventDate);
  if (input.registrationStart) update.registrationStart = new Date(input.registrationStart);
  if (input.registrationEnd) update.registrationEnd = new Date(input.registrationEnd);
  if (input.pageConfig) update.pageConfig = input.pageConfig;
  if (input.formConfig) update.formConfig = input.formConfig;
  delete update.ticketCategories;
  if (input.capacity !== undefined && input.capacity < existing.capacity - existing.remainingCapacity) return fail(res, 400, 'Capacity cannot be lower than confirmed registrations.');
  if (input.ticketCategories && input.capacity !== undefined && input.ticketCategories.reduce((n, t) => n + t.quantity, 0) < input.capacity) return fail(res, 400, 'Ticket quantities must add up to at least the event capacity.');
  if (input.capacity !== undefined) update.remainingCapacity = input.capacity - (existing.capacity - existing.remainingCapacity);
  const event = await prisma.event.update({ where: { id: existing.id }, data: update, include: { ticketCategories: true } });
  if (input.ticketCategories) {
    const sold = await prisma.ticketCategory.findMany({ where: { eventId: event.id, registrations: { some: {} } }, include: { _count: { select: { registrations: true } } } });
    const soldByName = new Map(sold.map((t) => [t.name, t._count.registrations]));
    await prisma.$transaction(async (tx) => {
      await tx.ticketCategory.deleteMany({ where: { eventId: event.id, registrations: { none: {} } } });
      for (const c of input.ticketCategories!) {
        const used = soldByName.get(c.name) || 0;
        if (c.quantity < used) throw new Error(`Ticket quantity for ${c.name} is below registrations already sold.`);
        const found = await tx.ticketCategory.findFirst({ where: { eventId: event.id, name: c.name } });
        if (found) await tx.ticketCategory.update({ where: { id: found.id }, data: { quantity: c.quantity, remainingQuantity: c.quantity - used } });
        else await tx.ticketCategory.create({ data: { eventId: event.id, name: c.name, quantity: c.quantity, remainingQuantity: c.quantity } });
      }
    });
  }
  return res.json({ event: await prisma.event.findUnique({ where: { id: event.id }, include: { ticketCategories: true } }) });
});
app.delete('/api/events/:id', auth, async (req: AuthRequest, res) => {
  const result = await prisma.event.deleteMany({ where: { id: String(req.params.id), organizationId: req.organizationId } });
  return result.count ? res.json({ ok: true }) : fail(res, 404, 'Event not found.');
});
app.post('/api/events/:id/publish', auth, async (req: AuthRequest, res) => {
  const result = await prisma.event.updateMany({ where: { id: String(req.params.id), organizationId: req.organizationId, status: { not: 'CANCELLED' } }, data: { status: 'PUBLISHED' } });
  return result.count ? res.json({ ok: true }) : fail(res, 404, 'Event not found or cancelled.');
});
app.post('/api/events/:id/unpublish', auth, async (req: AuthRequest, res) => {
  const result = await prisma.event.updateMany({ where: { id: String(req.params.id), organizationId: req.organizationId }, data: { status: 'DRAFT' } });
  return result.count ? res.json({ ok: true }) : fail(res, 404, 'Event not found.');
});
app.post('/api/events/:id/close', auth, async (req: AuthRequest, res) => {
  const result = await prisma.event.updateMany({ where: { id: String(req.params.id), organizationId: req.organizationId, status: 'PUBLISHED' }, data: { status: 'CLOSED' } });
  return result.count ? res.json({ ok: true }) : fail(res, 404, 'Event not found or not published.');
});

app.get('/api/events/:id/registrations', auth, async (req: AuthRequest, res) => {
  const event = await prisma.event.findFirst({ where: { id: String(req.params.id), organizationId: req.organizationId }, select: { id: true } });
  if (!event) return fail(res, 404, 'Event not found.');
  const search = String(req.query.search || '').trim();
  const category = String(req.query.category || '').trim();
  const from = String(req.query.from || ''), to = String(req.query.to || '');
  const createdAt = from || to ? { ...(from && !Number.isNaN(Date.parse(from)) ? { gte: new Date(`${from}T00:00:00`) } : {}), ...(to && !Number.isNaN(Date.parse(to)) ? { lte: new Date(`${to}T23:59:59.999`) } : {}) } : undefined;
  const where = { eventId: event.id, ...(category ? { ticketCategoryId: category } : {}), ...(createdAt ? { createdAt } : {}), ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' as const } }, { email: { contains: search, mode: 'insensitive' as const } }, { phone: { contains: search, mode: 'insensitive' as const } }] } : {}) };
  const rows = await prisma.registration.findMany({ where, include: { ticketCategory: true }, orderBy: { createdAt: 'desc' } });
  return res.json({ registrations: rows });
});
app.get('/api/events/:id/registrations/export', auth, async (req: AuthRequest, res) => {
  const event = await prisma.event.findFirst({ where: { id: String(req.params.id), organizationId: req.organizationId }, select: { id: true, slug: true } });
  if (!event) return fail(res, 404, 'Event not found.');
  const search = String(req.query.search || '').trim(), category = String(req.query.category || '').trim();
  const from = String(req.query.from || ''), to = String(req.query.to || '');
  const createdAt = from || to ? { ...(from && !Number.isNaN(Date.parse(from)) ? { gte: new Date(`${from}T00:00:00`) } : {}), ...(to && !Number.isNaN(Date.parse(to)) ? { lte: new Date(`${to}T23:59:59.999`) } : {}) } : undefined;
  const rows = await prisma.registration.findMany({ where: { eventId: event.id, ...(category ? { ticketCategoryId: category } : {}), ...(createdAt ? { createdAt } : {}), ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' as const } }, { email: { contains: search, mode: 'insensitive' as const } }, { phone: { contains: search, mode: 'insensitive' as const } }] } : {}) }, include: { ticketCategory: true }, orderBy: { createdAt: 'asc' } });
  const quote = (v: unknown) => {
    const value = String(v ?? '').replace(/[\r\n]+/g, ' ');
    const safe = /^[\t=+\-@]/.test(value) ? `'${value}` : value;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const lines = [['Registration ID','Name','Email','Phone','Ticket','Registered At'], ...rows.map((r) => [r.publicId, r.name, r.email, r.phone || '', r.ticketCategory.name, r.createdAt.toISOString()])];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${event.slug}-participants.csv"`);
  return res.send(lines.map((row) => row.map(quote).join(',')).join('\r\n'));
});
app.get('/api/events/:id/analytics', auth, async (req: AuthRequest, res) => {
  const event = await prisma.event.findFirst({ where: { id: String(req.params.id), organizationId: req.organizationId }, select: { id: true, capacity: true, remainingCapacity: true } });
  if (!event) return fail(res, 404, 'Event not found.');
  const [categories, registrations] = await Promise.all([
    prisma.ticketCategory.findMany({ where: { eventId: event.id }, select: { id: true, name: true, quantity: true, remainingQuantity: true, _count: { select: { registrations: true } } }, orderBy: { createdAt: 'asc' } }),
    prisma.registration.findMany({ where: { eventId: event.id }, select: { createdAt: true }, orderBy: { createdAt: 'asc' } })
  ]);
  const byDay = new Map<string, number>();
  for (const registration of registrations) { const day = registration.createdAt.toISOString().slice(0, 10); byDay.set(day, (byDay.get(day) || 0) + 1); }
  return res.json({ total: registrations.length, capacity: event.capacity, remaining: event.remainingCapacity, categories: categories.map((c) => ({ ...c, registered: c._count.registrations })), byDay: [...byDay].map(([date, count]) => ({ date, count })) });
});

function isOpen(event: { status: string; registrationStart: Date | null; registrationEnd: Date | null; eventDate: Date; remainingCapacity: number }) {
  const now = new Date();
  return event.status === 'PUBLISHED' && event.remainingCapacity > 0 && (!event.registrationStart || now >= event.registrationStart) && (!event.registrationEnd || now <= event.registrationEnd) && now <= event.eventDate;
}
app.get('/api/public/events/:slug', async (req, res) => {
  const event = await prisma.event.findUnique({ where: { slug: String(req.params.slug) }, include: { organization: { select: { name: true, email: true } }, ticketCategories: true } });
  if (!event || !['PUBLISHED', 'CLOSED'].includes(event.status)) return fail(res, 404, 'This event page is unavailable.');
  return res.json({ event: { ...event, registrationOpen: isOpen(event), ticketCategories: event.ticketCategories.filter((t) => t.remainingQuantity > 0) } });
});
app.post('/api/public/events/:slug/register', async (req, res) => {
  const event = await prisma.event.findUnique({ where: { slug: String(req.params.slug) }, include: { ticketCategories: true } });
  if (!event || !isOpen(event)) return fail(res, 409, 'Registration is closed or this event is full.');
  const fieldDefs = Array.isArray(event.formConfig) ? event.formConfig as Array<{ id: string; label: string; type: string; required: boolean; options?: string[] }> : [];
  const answers = req.body?.answers;
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return fail(res, 400, 'Please complete the registration form.');
  for (const f of fieldDefs) {
    const value = answers[f.id];
    if (f.required && (value === undefined || value === null || String(value).trim() === '')) return fail(res, 400, `${f.label} is required.`);
    if (f.type === 'email' && value && !z.string().email().safeParse(value).success) return fail(res, 400, `Enter a valid ${f.label.toLowerCase()}.`);
    if (f.type === 'phone' && value && !/^\+?[0-9() .-]{7,30}$/.test(String(value))) return fail(res, 400, `Enter a valid ${f.label.toLowerCase()}.`);
    if (f.type === 'number' && value !== undefined && value !== '' && !Number.isFinite(Number(value))) return fail(res, 400, `${f.label} must be a number.`);
    if (f.type === 'date' && value && !z.string().date().safeParse(value).success) return fail(res, 400, `Enter a valid ${f.label.toLowerCase()}.`);
    if ((f.type === 'select' || f.type === 'radio') && value && !(f.options || []).includes(String(value))) return fail(res, 400, `Choose a valid ${f.label.toLowerCase()}.`);
    if (f.type === 'checkbox' && value !== undefined) {
      const options = f.options || [];
      if (!Array.isArray(value) || value.some((option) => !options.includes(String(option)))) return fail(res, 400, `Choose valid options for ${f.label.toLowerCase()}.`);
    }
  }
  const ticket = event.ticketCategories.find((t) => t.id === req.body.ticketCategoryId);
  if (!ticket) return fail(res, 400, 'Choose an available ticket category.');
  const name = String(answers.name || '').trim().slice(0, 160), email = String(answers.email || '').trim().toLowerCase().slice(0, 254), phone = String(answers.phone || '').trim().slice(0, 40) || null;
  if (!name || !z.string().email().safeParse(email).success) return fail(res, 400, 'A valid name and email are required.');
  try {
    const created = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const eventUpdate = await tx.event.updateMany({ where: { id: event.id, status: 'PUBLISHED', eventDate: { gte: now }, remainingCapacity: { gt: 0 }, OR: [{ registrationStart: null }, { registrationStart: { lte: now } }], AND: [{ OR: [{ registrationEnd: null }, { registrationEnd: { gte: now } }] }] }, data: { remainingCapacity: { decrement: 1 } } });
      if (!eventUpdate.count) throw new Error('CLOSED');
      const ticketUpdate = await tx.ticketCategory.updateMany({ where: { id: ticket.id, eventId: event.id, remainingQuantity: { gt: 0 } }, data: { remainingQuantity: { decrement: 1 } } });
      if (!ticketUpdate.count) throw new Error('SOLD_OUT');
      return tx.registration.create({ data: { eventId: event.id, ticketCategoryId: ticket.id, name, email, phone, answers } });
    }, { isolationLevel: 'Serializable' });
    let emailSent = false, emailConfigured = false;
    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.SMTP_FROM) {
      emailConfigured = true;
      try {
        const mailer = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: Number(process.env.SMTP_PORT) === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
        await mailer.sendMail({ from: process.env.SMTP_FROM, to: email, subject: `You're registered for ${event.name}`, text: `Hi ${name}, your registration is confirmed. Reference: ${created.publicId}` }); emailSent = true;
      } catch (e) { console.error('Confirmation email could not be sent:', e); }
    }
    return res.status(201).json({ registration: { id: created.publicId, name: created.name, email: created.email, ticket: ticket.name, createdAt: created.createdAt }, emailSent, emailConfigured });
  } catch (e: any) {
    if (e.code === 'P2002') return fail(res, 409, 'This email is already registered for the event.');
    if (e.message === 'SOLD_OUT') return fail(res, 409, 'That ticket category has sold out.');
    if (e.message === 'CLOSED') return fail(res, 409, 'Registration is closed or the event is full.');
    throw e;
  }
});

if (process.env.NODE_ENV === 'production') {
  const clientBuild = path.resolve(process.cwd(), '../client/dist');
  app.use(express.static(clientBuild));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(clientBuild, 'index.html'));
  });
}

app.use((err: unknown, _req: express.Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) return fail(res, 400, err.code === 'LIMIT_FILE_SIZE' ? 'Images must be 5 MB or smaller.' : 'Choose one banner and one logo at most.');
  console.error(`Unhandled request error (${err instanceof Error ? err.name : 'unknown'}).`);
  return fail(res, 500, 'Something went wrong. Please try again.');
});

if (require.main === module) app.listen(port, () => console.log(`API ready at http://localhost:${port}`));
export { app };
