// Reminder status of 5-year monitoring records. Based only on the dates recorded in the system
// (a reminder, not a legal judgement). Computed by the server; see DeadlineStatus.java.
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
  if (completed) return 'DONE';
  if (!due) return 'NONE';
  const days = daysBetween(today, due);
  return days < 0 ? 'OVERDUE' : days <= SOON_DAYS ? 'SOON' : 'SCHEDULED';
}

export function yearDaysLeft(due: string | null, today: string): number | null {
  return due ? daysBetween(today, due) : null;
}

/** Today's date in the business calendar (Japan time), as YYYY-MM-DD for date inputs. */
export function businessToday(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
}

export const YEAR_DATE_HINT =
  '完了日を入力すると、その年度の期限通知は止まります（未来の日付は入力できません。予定は予定日へ）。';
