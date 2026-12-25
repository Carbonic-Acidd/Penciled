import type { ReactNode } from 'react';
import { ArchivePage } from '../features/classes/archive-page';
import { ClassFormPage } from '../features/classes/class-form-page';
import { ClassPage } from '../features/classes/class-page';
import { ClassesPage } from '../features/classes/classes-page';
import { SemesterPage } from '../features/classes/semester-page';
import { CourseworkFormPage } from '../features/coursework/coursework-form-page';
import { EventFormPage } from '../features/events/event-form-page';
import { ReviewPage } from '../features/review/review-page';
import { SettingsPage } from '../features/settings/settings-page';
import { ShortcutSetupPage } from '../features/settings/shortcut-setup-page';
import { Link, matchPath } from '../lib/router';

export { preloadCanvasSettings } from '../features/settings/canvas-settings';

type Route = [pattern: string, render: (params: Record<string, string>) => ReactNode];

const routes: Route[] = [
  ['/classes', () => <ClassesPage />],
  ['/classes/new', () => <ClassFormPage />],
  ['/classes/:id', (p) => <ClassPage key={p.id} id={p.id} />],
  ['/classes/:id/edit', (p) => <ClassFormPage key={p.id} id={p.id} />],
  ['/archive', () => <ArchivePage />],
  ['/semesters/:id', (p) => <SemesterPage key={p.id} id={p.id} />],
  ['/events/new', () => <EventFormPage />],
  ['/events/:id', (p) => <EventFormPage key={p.id} id={p.id} />],
  ['/coursework/new', () => <CourseworkFormPage />],
  ['/coursework/:id', (p) => <CourseworkFormPage key={p.id} id={p.id} />],
  ['/settings', () => <SettingsPage />],
  ['/settings/shortcut', () => <ShortcutSetupPage />],
  ['/review', () => <ReviewPage />],
];

export function pageAt(path: string): ReactNode {
  for (const [pattern, render] of routes) {
    const params = matchPath(pattern, path);
    if (params) return render(params);
  }
  return <div className="empty"><strong>This page doesn’t exist.</strong><Link to="/">Back to the calendar</Link></div>;
}
