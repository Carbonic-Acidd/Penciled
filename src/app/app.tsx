import type { ReactNode } from 'react';
import { Icon, type IconName } from '../components/icon';
import { LoginPage } from '../features/auth/login-page';
import { useSession } from '../features/auth/use-session';
import { CalendarPage } from '../features/calendar/calendar-page';
import { DueSoon } from '../features/calendar/due-soon';
import { ArchivePage } from '../features/classes/archive-page';
import { ClassFormPage } from '../features/classes/class-form-page';
import { ClassPage } from '../features/classes/class-page';
import { ClassesPage } from '../features/classes/classes-page';
import { SemesterPage } from '../features/classes/semester-page';
import { CourseworkFormPage } from '../features/coursework/coursework-form-page';
import { EventFormPage } from '../features/events/event-form-page';
import { QuickAdd } from '../features/quick-add/quick-add';
import { ReviewPage } from '../features/review/review-page';
import { ScratchPad } from '../features/scratch-pad/scratch-pad';
import { SettingsPage } from '../features/settings/settings-page';
import { Link, matchPath, usePath } from '../lib/router';
import { usePendingReviewCount, useSyncOnOpen } from './use-app-sync';

type Route = [pattern: string, render: (params: Record<string, string>) => ReactNode];

// First match wins, so fixed paths come before :params.
const routes: Route[] = [
  ['/', () => <CalendarPage tools={<ScratchPad variant="icon" />} />],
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

const tabs: { to: string; label: string; icon: IconName; match: RegExp }[] = [
  { to: '/', label: 'Calendar', icon: 'calendar', match: /^\/$/ },
  { to: '/classes', label: 'Classes', icon: 'book', match: /^\/(classes|archive|semesters)/ },
  { to: '/review', label: 'Inbox', icon: 'inbox', match: /^\/review/ },
  { to: '/settings', label: 'Settings', icon: 'settings', match: /^\/settings/ },
];

// Forms are a focused task with their own Cancel/Save: no tab bar, no add button.
const FOCUS = /^\/(events|coursework)\/|^\/classes\/(new|[^/]+\/edit)$/;

export function App() {
  const session = useSession();
  const path = usePath();
  useSyncOnOpen(!!session);
  const pending = usePendingReviewCount(!!session);
  if (session === undefined) return null;
  if (!session) return <LoginPage />;

  let page: ReactNode = (
    <div className="empty"><strong>This page doesn’t exist.</strong><Link to="/">Back to the calendar</Link></div>
  );
  for (const [pattern, render] of routes) {
    const params = matchPath(pattern, path);
    if (params) {
      page = render(params);
      break;
    }
  }
  const focus = FOCUS.test(path);
  // The add sheet makes events and coursework, so it lives on the calendar; Classes has its own "+ Class".
  const showFab = path === '/';
  const badge = (n: number) => n > 0 && <span className="badge" aria-hidden>{n}</span>;
  const label = (t: (typeof tabs)[number]) => (t.to === '/review' && pending > 0 ? `${t.label}, ${pending} waiting` : undefined);

  return (
    <div className={`app${focus ? ' focus' : ''}${showFab ? ' has-fab' : ''}`}>
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">StayAhead</span></div>
        <QuickAdd variant="sidebar" />
        <nav aria-label="Main">
          {tabs.map((t) => (
            <Link key={t.to} to={t.to} className="side-link" aria-current={t.match.test(path) ? 'page' : undefined} aria-label={label(t)}>
              <Icon name={t.icon} />{t.label}{t.to === '/review' && badge(pending)}
            </Link>
          ))}
        </nav>
        <DueSoon variant="side" />
        <div className="side-foot"><ScratchPad variant="side" /></div>
      </aside>
      <main className="main">{page}</main>
      {!focus && (
        <nav className="tabbar" aria-label="Main">
          {tabs.map((t) => (
            <Link key={t.to} to={t.to} className="tab" aria-current={t.match.test(path) ? 'page' : undefined} aria-label={label(t)}>
              <span className="icon-wrap"><Icon name={t.icon} size={22} />{t.to === '/review' && badge(pending)}</span>
              {t.label}
            </Link>
          ))}
        </nav>
      )}
      <QuickAdd variant="fab" hidden={!showFab} />
    </div>
  );
}
