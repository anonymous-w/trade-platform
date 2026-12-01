// Reminder status of 5-year monitoring records. Based only on the dates recorded in the system
// (a reminder, not a legal judgement). Computed by the server; see DeadlineStatus.java.
import type { DeadlineRow, DeadlineYearSummary } from './api/types';

export type DeadlineStatus = 'OVERDUE' | 'SOON' | 'SCHEDULED' | 'DONE' | 'NONE';

export const SOON_DAYS = 30;

export const deadlineLabels: Record<DeadlineStatus, string> = {
  OVERDUE: '期限超過',
  SOON: `${SOON_DAYS}日以内`,
  SCHEDULED: '予定あり',
  DONE: '完了',
  NONE: '期限なし'
};

export const deadlineTagTypes: Record<DeadlineStatus, 'danger' | 'warning' | 'info' | 'success'> = {
  OVERDUE: 'danger',
  SOON: 'warning',
  SCHEDULED: 'info',
  DONE: 'success',
  NONE: 'info'
};

export function deadlineLabel(status: unknown): string {
  return deadlineLabels[status as DeadlineStatus] || '—';
}

export function daysText(days: unknown): string {
  if (days === null || days === undefined || days === '') return '';
  const value = Number(days);
  if (!Number.isFinite(value)) return '';
  return value < 0 ? `${-value}日超過` : value === 0 ? '本日が期限' : `あと${value}日`;
}

export function nextDueText(row: { next_due_date?: string | null; next_due_year?: number | null }): string {
  return row.next_due_date ? `${row.next_due_date}（${row.next_due_year}年目）` : '—';
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
}

/** Status of one yearly record on the detail page, using the server's business date. */
export function yearStatus(due: string | null, completed: string | null, today: string): DeadlineStatus {
  // A completion date in the future (e.g. a plan in the wrong column) does not complete the year yet,
  // the same rule as the server's list and reminders. ISO dates compare as text.
  if (completed && completed <= today) return 'DONE';
  if (!due) return 'NONE';
  const days = daysBetween(today, due);
  return days < 0 ? 'OVERDUE' : days <= SOON_DAYS ? 'SOON' : 'SCHEDULED';
}

/** Imported year texts prefix each line with its spreadsheet row ("Excel 5行："); show only the content. */
export function cleanYearText(text: unknown): string {
  return typeof text === 'string'
    ? text.replace(/^\s*Excel\s*\d+(?:\s*[〜~-]\s*\d+)?\s*行\s*[：:]\s*/gm, '').trim()
    : '';
}

/** A completion date after today does not complete the year yet (see yearStatus). */
export function futureMark(completed: unknown, today: string = businessToday()): string {
  return typeof completed === 'string' && completed > today ? '（未来の日付・未完了）' : '';
}

/** One-line summary of a year for lists: recorded dates first, otherwise the record text. */
export function yearSummary(item: DeadlineYearSummary | undefined, today: string = businessToday()): string {
  if (!item) return '—';
  const completed = item.manualCompleted || item.completed;
  const planned = item.manualPlanned || item.planned;
  const parts = [
    item.due && `期限 ${item.due}`,
    completed ? `完了 ${completed}${futureMark(completed, today || businessToday())}` : planned && `予定 ${planned}`
  ];
  return parts.filter(Boolean).join(' ・ ') || cleanYearText(item.text).replace(/\s+/g, ' ') || '—';
}

/** The yearly records of a list row (years_json arrives as JSON text). */
export function deadlineYears(row: DeadlineRow): DeadlineYearSummary[] {
  const value = typeof row.years_json === 'string' ? JSON.parse(row.years_json || '[]') : row.years_json;
  return Array.isArray(value) ? value : [];
}

export function yearDaysLeft(due: string | null, today: string): number | null {
  return due ? daysBetween(today, due) : null;
}

/** Today's date in the business calendar (Japan time), as YYYY-MM-DD for date inputs. */
export function businessToday(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
}
