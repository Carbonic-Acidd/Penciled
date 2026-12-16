import type { ReactNode } from 'react';
import { LoginPage } from '../features/auth/login-page';
import { useSession } from '../features/auth/use-session';
import { CalendarPage } from '../features/calendar/calendar-page';
import { ArchivePage } from '../features/classes/archive-page';
import { ClassFormPage } from '../features/classes/class-form-page';
import { ClassPage } from '../features/classes/class-page';
import { ClassesPage } from '../features/classes/classes-page';
import { SemesterPage } from '../features/classes/semester-page';
import { CourseworkFormPage } from '../features/coursework/coursework-form-page';
import { EventFormPage } from '../features/events/event-form-page';
import { QuickAddBar } from '../features/quick-add/quick-add-bar';
import { ReviewPage } from '../features/review/review-page';
import { ScratchPad } from '../features/scratch-pad/scratch-pad';
import { SettingsPage } from '../features/settings/settings-page';
import { Link, matchPath, usePath } from '../lib/router';
import { supabase } from '../lib/supabase';
import { usePendingReviewCount, useSyncOnOpen } from './use-app-sync';

type Route = [pattern: string, render: (params: Record<string, string>) => ReactNode];

// First match wins, so fixed paths come before :params.
const routes: Route[] = [
  ['/', () => <CalendarPage />],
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
  ['/review', () => <ReviewPage />],
];

export function App() {
  const session = useSession();
  const path = usePath();
  useSyncOnOpen(!!session);
  const pending = usePendingReviewCount(!!session);
  if (session === undefined) return null;
  if (!session) return <LoginPage />;

  let page: ReactNode = <p>Not found. <Link to="/">Back to calendar</Link></p>;
  for (const [pattern, render] of routes) {
    const params = matchPath(pattern, path);
    if (params) {
      page = render(params);
      break;
    }
  }

  return (
    <div className="shell">
      <nav className="nav">
        <Link to="/">Calendar</Link>
        <Link to="/classes">Classes</Link>
        <Link to="/review">Review{pending > 0 && <span className="badge">{pending}</span>}</Link>
        <Link to="/settings">Settings</Link>
        <span className="spacer" />
        <button type="button" className="link" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </nav>
      <QuickAddBar />
      <main>{page}</main>
      <ScratchPad />
    </div>
  );
}
