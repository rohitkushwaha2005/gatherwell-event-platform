import type { Request } from 'express';

export interface AuthRequest extends Request {
  organizationId?: string;
}

export type FormField = {
  id: string; label: string; type: 'text' | 'textarea' | 'email' | 'phone' | 'number' | 'select' | 'radio' | 'checkbox' | 'date';
  required: boolean; options?: string[];
};

export type PageSection = { id: string; title: string; body: string; visible: boolean };
