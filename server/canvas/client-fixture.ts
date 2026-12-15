import type { CanvasAssignment, CanvasClient } from './client.js';

// Local-dev Canvas: three courses whose names match the seeded classes, with due dates relative to today.
const COURSES = [
  { id: 9101, name: 'CS 3500 Object-Oriented Design (Fall)', course_code: 'CS 3500' },
  { id: 9102, name: 'MATH 2331 Linear Algebra SEC 04', course_code: 'MATH 2331' },
  { id: 9103, name: 'ENGW 1111 First-Year Writing', course_code: 'ENGW 1111' },
  { id: 9104, name: 'Northeastern Student Orientation', course_code: 'ORIENT' },
];

function dueIn(days: number, hourUtc = 4, minute = 59): string {
  const d = new Date();
  d.setUTCHours(hourUtc, minute, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

function assignment(id: number, course_id: number, name: string, due_at: string | null, extra: Partial<CanvasAssignment> = {}): CanvasAssignment {
  return {
    id, course_id, name, due_at, html_url: `https://northeastern.instructure.com/courses/${course_id}/assignments/${id}`,
    submission_types: ['online_upload'], submission: { workflow_state: 'unsubmitted', submitted_at: null }, ...extra,
  };
}

const submitted = { submission: { workflow_state: 'submitted', submitted_at: new Date().toISOString() } };

export function fixtureClient(): CanvasClient {
  const assignments: CanvasAssignment[] = [
    assignment(70001, 9101, 'Homework 7: Model-View-Controller', dueIn(2)),
    assignment(70002, 9101, 'Lab 9', dueIn(4)),
    assignment(70003, 9101, 'Quiz 5', dueIn(6), { submission_types: ['online_quiz'], is_quiz_assignment: true }),
    assignment(70004, 9101, 'Final Exam', dueIn(18, 17, 0)),
    assignment(70005, 9101, 'Homework 6', dueIn(-3), submitted),
    assignment(70006, 9101, 'Participation', null),
    assignment(70101, 9102, 'Problem Set 11', dueIn(3)),
    assignment(70102, 9102, 'Problem Set 12', dueIn(10)),
    assignment(70201, 9103, 'Portfolio draft', dueIn(5)),
    assignment(70301, 9104, 'Orientation survey', dueIn(1)),
  ];
  return {
    listCourses: async () => COURSES,
    listAssignments: async (courseId) => assignments.filter((a) => a.course_id === courseId),
  };
}
