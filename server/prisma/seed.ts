import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();
const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash('Gatherwell123', 12);
  const org = await prisma.organization.upsert({
    where: { email: 'demo@gatherwell.local' },
    update: { passwordHash },
    create: { name: 'Gatherwell Studio', email: 'demo@gatherwell.local', phone: '+1 555 010 2026', description: 'A small team making thoughtful gatherings.', passwordHash }
  });
  const name = 'Field Notes: a creative gathering';
  const event = await prisma.event.upsert({
    where: { slug: 'field-notes-creative-gathering' },
    update: {},
    create: {
      organizationId: org.id, name, slug: 'field-notes-creative-gathering', category: 'Arts & culture',
      description: 'A day to learn, meet good people, and leave with a fresh perspective.',
      eventDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), startTime: '10:00', endTime: '16:00',
      venue: 'The Foundry, Brooklyn', mode: 'OFFLINE', organizerName: org.name, contactEmail: org.email,
      status: 'PUBLISHED', capacity: 60, remainingCapacity: 60,
      pageConfig: { title: 'Make space for a fresh perspective.', accent: '#4f46e5', sections: [
        { id: 'about', title: 'A day for good ideas', body: 'Field Notes brings independent designers, artists, and curious minds together for a day of conversation and creative practice.', visible: true },
        { id: 'schedule', title: 'A day well spent', body: '10:00 · Coffee & introductions\n11:00 · Making a little room\n13:00 · Lunch and conversations\n14:30 · Open studio and closing notes', visible: true },
        { id: 'venue', title: 'Find us at The Foundry', body: 'A light-filled gathering space in Brooklyn. Step-free access is available; contact the organizers with any access questions.', visible: true },
        { id: 'faq', title: 'A few useful things', body: 'Your registration is free. Coffee and lunch are included. Bring a notebook and a question you have been turning over.', visible: true }
      ] },
      formConfig: [
        { id: 'name', label: 'Full name', type: 'text', required: true },
        { id: 'email', label: 'Email address', type: 'email', required: true },
        { id: 'phone', label: 'Phone number', type: 'phone', required: false },
        { id: 'practice', label: 'What kind of work do you do?', type: 'select', required: true, options: ['Design', 'Arts', 'Education', 'Something else'] }
      ],
      ticketCategories: { create: [{ name: 'General Pass', quantity: 50, remainingQuantity: 50 }, { name: 'Student Pass', quantity: 10, remainingQuantity: 10 }] }
    }
  });
  console.log(`Seeded ${org.email} and /event/${event.slug}`);
}

main().finally(async () => prisma.$disconnect());
