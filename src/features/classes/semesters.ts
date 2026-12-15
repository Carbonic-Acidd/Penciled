import type { Tables } from '../../../shared/database.types';

/** Archived = manually archived, or past its end date. Archived classes still show on the calendar. */
export function isArchived(s: Pick<Tables<'semesters'>, 'is_archived' | 'end_date'>, today: string): boolean {
  return s.is_archived || s.end_date < today;
}
