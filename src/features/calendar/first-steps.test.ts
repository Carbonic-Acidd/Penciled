import { describe, expect, it } from 'vitest';
import { firstSteps } from './first-steps';

const NEW = { semesters: 0, canvas: false, added: 0 };
const done = (steps: ReturnType<typeof firstSteps>) => steps.filter((s) => s.isDone).map((s) => s.id);

describe('first steps', () => {
  it('starts a new account at the semester, with nothing crossed off', () => {
    const steps = firstSteps(NEW);
    expect(steps[0]).toMatchObject({ id: 'classes', to: '/classes?add=semester' });
    expect(done(steps)).toEqual([]);
  });
  it('asks for a class once there is a semester', () => {
    expect(firstSteps({ ...NEW, semesters: 1 })[0]).toMatchObject({ title: 'Add your first class', to: '/classes' });
  });
  it('crosses off Canvas and the first add in any order', () => {
    expect(done(firstSteps({ ...NEW, added: 3 }))).toEqual(['add']);
    expect(done(firstSteps({ ...NEW, canvas: true }))).toEqual(['canvas']);
  });
});
