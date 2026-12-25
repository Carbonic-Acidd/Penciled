export const COURSEWORK_KINDS = ['assignment', 'quiz', 'exam', 'project'] as const;
export type CourseworkKind = (typeof COURSEWORK_KINDS)[number];
export const COURSEWORK_LABELS: Record<string, string> = { assignment: 'Assignment', quiz: 'Quiz', exam: 'Exam', project: 'Project' } satisfies Record<CourseworkKind, string>;
export const isTest = (kind: string) => kind === 'exam' || kind === 'quiz';
