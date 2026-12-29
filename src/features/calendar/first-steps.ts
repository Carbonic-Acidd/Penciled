export type Started = { semesters: number; canvas: boolean; added: number };
export type Step = { id: 'classes' | 'canvas' | 'add'; title: string; hint: string; isDone: boolean; to?: string };

export function firstSteps({ semesters, canvas, added }: Started): Step[] {
  return [
    semesters
      ? { id: 'classes', title: 'Add your first class', hint: 'Drop in the syllabus and it fills in the times and due dates.', isDone: false, to: '/classes' }
      : { id: 'classes', title: 'Add your semester', hint: 'Then each class, straight from its syllabus.', isDone: false, to: '/classes?add=semester' },
    { id: 'canvas', title: 'Connect Canvas', hint: 'Assignments and due dates arrive in your Inbox.', isDone: canvas, to: '/settings#canvas' },
    { id: 'add', title: 'Add something in a sentence', hint: 'Type or say it, like you’d text it.', isDone: added > 0 },
  ];
}
