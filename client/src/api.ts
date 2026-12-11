import { z } from 'zod';

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, { ...init, credentials: 'include', headers: { ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...init.headers } });
  if (!response.ok) {
    let message = 'Something went wrong.';
    try { message = (await response.json()).error || message; } catch { /* response may be plain text */ }
    throw new Error(message);
  }
  const type = response.headers.get('content-type') || '';
  return (type.includes('application/json') ? response.json() : response.text()) as Promise<T>;
}

export const formatDate = (date: string) => new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(date));
export const shortDate = (date: string) => new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(date));
export const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

export function validateRegistrationAnswers(fields: Array<{ id: string; label: string; type: string; required: boolean; options?: string[] }>, answers: Record<string, unknown>) {
  const shape: Record<string, any> = {};
  for (const field of fields) {
    if (field.type === 'checkbox') {
      let schema = z.array(z.string());
      if (field.required) schema = schema.min(1, `${field.label} is required.`);
      if (field.options?.length) schema = schema.refine((values) => values.every((value) => field.options!.includes(value)), `Choose valid options for ${field.label.toLowerCase()}.`);
      shape[field.id] = field.required ? schema : schema.optional().default([]);
      continue;
    }
    let schema: any = z.string();
    if (field.required) schema = schema.trim().min(1, `${field.label} is required.`);
    else schema = schema.optional().or(z.literal('')).transform((value: string | undefined) => value ?? '');
    if (field.type === 'email') schema = schema.refine((value: string) => !value || z.string().email().safeParse(value).success, `Enter a valid ${field.label.toLowerCase()}.`);
    if (field.type === 'phone') schema = schema.refine((value: string) => !value || /^\+?[0-9() .-]{7,30}$/.test(value), `Enter a valid ${field.label.toLowerCase()}.`);
    if (field.type === 'number') schema = schema.refine((value: string) => value === '' || Number.isFinite(Number(value)), `${field.label} must be a number.`);
    if (field.type === 'date') schema = schema.refine((value: string) => value === '' || z.iso.date().safeParse(value).success, `Enter a valid ${field.label.toLowerCase()}.`);
    if ((field.type === 'select' || field.type === 'radio') && field.options?.length) schema = schema.refine((value: string) => value === '' || field.options!.includes(value), `Choose a valid ${field.label.toLowerCase()}.`);
    shape[field.id] = schema;
  }
  return z.object(shape).safeParse(answers);
}
