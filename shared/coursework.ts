export const COURSEWORK_KINDS = ['assignment', 'quiz', 'exam', 'project'] as const;
export type CourseworkKind = (typeof COURSEWORK_KINDS)[number];
export const COURSEWORK_LABELS: Record<string, string> = { assignment: 'Assignment', quiz: 'Quiz', exam: 'Exam', project: 'Project' } satisfies Record<CourseworkKind, string>;
export const isTest = (kind: string) => kind === 'exam' || kind === 'quiz';

export function doneOnApprove(p: { is_completed?: unknown; due_at?: unknown }, now = new Date()): boolean {
  return typeof p.is_completed === 'boolean' ? p.is_completed : Date.parse(String(p.due_at)) < now.getTime();
}
