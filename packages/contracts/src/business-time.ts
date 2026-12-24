import { z } from 'zod';

/** The business runs on India time, which is always UTC+5:30 with no seasonal change. */
export const BUSINESS_TIME_ZONE = 'Asia/Kolkata';
const OFFSET_MINUTES = 330;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** A calendar date in India, written as YYYY-MM-DD. */
export const dateSchema = z.iso.date('Choose a date.');

export function businessDate(instant: Date): string {
  return new Date(instant.getTime() + OFFSET_MINUTES * MINUTE_MS).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 is Sunday, 6 is Saturday. */
export function weekdayOf(date: string): number {
  return new Date(date).getUTCDay();
}

/** The exact moment of a time on a date in India. Minutes are counted from midnight. */
export function businessInstant(date: string, minutes: number): Date {
  return new Date(Date.parse(date) + (minutes - OFFSET_MINUTES) * MINUTE_MS);
}

export function formatDate(date: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(date));
}

/** With the year, for records that are read long afterwards. */
export function formatFullDate(date: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(date));
}

export function formatInstant(instant: string | Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: BUSINESS_TIME_ZONE,
  }).format(new Date(instant));
}

/** Writes minutes from midnight as a time such as 6:00 am. */
export function formatMinutes(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const suffix = hour % 24 < 12 ? 'am' : 'pm';
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${suffix}`;
}

/** Converts between minutes from midnight and the HH:MM used by time inputs. */
export function minutesToTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function timeToMinutes(time: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : Number.NaN;
}
