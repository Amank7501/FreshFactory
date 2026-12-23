import { staffRoleLabels, type StaffRole } from '@freshfactory/contracts';
import type { Email } from './email-sender.js';

export const loginCodeEmail = (to: string, code: string, minutes: number): Email => ({
  to,
  subject: `${code} is your FreshFactory code`,
  text: `Your FreshFactory sign-in code is ${code}.\n\nIt works for ${minutes} minutes. If you did not ask for it, you can ignore this email.`,
});

export const invitationEmail = (
  to: string,
  role: StaffRole,
  link: string,
  hours: number,
): Email => ({
  to,
  subject: 'You are invited to FreshFactory Operations',
  text: `You have been invited to join FreshFactory Operations as ${staffRoleLabels[role]}.\n\nSet up your account:\n${link}\n\nThe link works once and expires in ${hours} hours.`,
});

export const passwordResetEmail = (to: string, link: string): Email => ({
  to,
  subject: 'Reset your FreshFactory Operations password',
  text: `Choose a new password:\n${link}\n\nThe link expires in 1 hour. If you did not ask for it, you can ignore this email.`,
});

export const orderEmail = (to: string, title: string, text: string, link: string): Email => ({
  to,
  subject: title,
  text: `${text}\n\nSee your order:\n${link}`,
});

export const twoFactorResetEmail = (to: string): Email => ({
  to,
  subject: 'Your two-step verification was reset',
  text: 'An administrator reset two-step verification on your FreshFactory Operations account. You will set it up again when you next sign in.\n\nIf you did not expect this, contact your administrator straight away.',
});
