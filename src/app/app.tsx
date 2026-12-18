import { useEffect, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../components/icon';
import { LogoMark } from '../components/logo-mark';
import { Squiggle } from '../components/squiggle';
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
import { preloadCanvasSettings } from '../features/settings/canvas-settings';
import { SettingsPage } from '../features/settings/settings-page';
import { ShortcutSetupPage } from '../features/settings/shortcut-setup-page';
import { Link, matchPath, usePath } from '../lib/router';
import { useProfile } from '../lib/use-profile';
import { useMediaQuery, WIDE } from '../lib/use-media-query';
import { PhoneKeyboard } from './phone-keyboard';
import { useLiveRefresh, usePendingReviewCount, useSyncOnOpen } from './use-app-sync';
import { usePageFocus } from './use-page-focus';
import { InboxNotice } from './inbox-notice';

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
  ['/settings/shortcut', () => <ShortcutSetupPage />],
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

/** Loads the profile on every signed-in page, so the saved light/dark choice applies (use-profile.ts sets it). */
function ProfileTheme() {
  useProfile();
  return null;
}

export function App() {
  const session = useSession();
  const path = usePath();
  useSyncOnOpen(!!session);
  useLiveRefresh(!!session);
  usePageFocus();
  const { count: pending, news, clearNews } = usePendingReviewCount(!!session);
  const onInbox = path.startsWith('/review');
  // Already looking at the Inbox: nothing to announce.
  useEffect(() => void (onInbox && clearNews()), [onInbox, news, clearNews]);
  useEffect(() => void (session && preloadCanvasSettings()), [session]);
  // The sidebar is hidden on phones; not mounting its add sheet keeps a second N shortcut and toast out of the way.
  const wide = useMediaQuery(WIDE);
  // Changing tab: the pencil underline erases off the old tab while it draws under the new one.
  const active = tabs.findIndex((t) => t.match.test(path));
  const [tabWas, setTabWas] = useState({ now: active, prev: -1 });
  if (tabWas.now !== active) setTabWas({ now: active, prev: tabWas.now });
  if (session === undefined) return <Squiggle />;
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
  // A count that just went up rolls in with a pop and a ring; key replays it on each change.
  const badge = (n: number) => n > 0 && <span key={n} className={`badge${news?.isNew ? ' bump' : ''}`} aria-hidden><span>{n}</span></span>;
  const underline = (i: number) => (i === active ? 'pencil-line' : i === tabWas.prev ? 'pencil-line leaving' : undefined);
  const label = (t: (typeof tabs)[number]) => (t.to === '/review' && pending > 0 ? `${t.label}, ${pending} waiting` : undefined);

  return (
    <div className={`app${focus ? ' focus' : ''}${showFab ? ' has-fab' : ''}`}>
      <ProfileTheme />
      <a className="skip-link" href="#main">Skip to content</a>
      <aside className="sidebar">
        <div className="brand"><LogoMark size={36} /><span className="wordmark display">penciled</span></div>
        {wide && <QuickAdd variant="sidebar" />}
        <nav aria-label="Main">
          {tabs.map((t, i) => {
            const on = i === active;
            return (
              <Link key={t.to} to={t.to} className="side-link" aria-current={on ? 'page' : undefined} aria-label={label(t)}>
                <Icon name={t.icon} /><span className={underline(i)}>{t.label}</span>{t.to === '/review' && badge(pending)}
              </Link>
            );
          })}
        </nav>
        {wide && <DueSoon variant="side" />}
        <div className="side-foot"><ScratchPad variant="side" /></div>
      </aside>
      <main className="main" id="main" tabIndex={-1}>{page}</main>
      {!focus && (
        <nav className="tabbar" aria-label="Main">
          {tabs.map((t, i) => {
            const on = i === active;
            return (
              <Link key={t.to} to={t.to} className="tab" aria-current={on ? 'page' : undefined} aria-label={label(t)}>
                <span className="icon-wrap"><Icon name={t.icon} size={22} />{t.to === '/review' && badge(pending)}</span>
                <span className={underline(i)}>{t.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
      <QuickAdd variant="fab" hidden={!showFab} />
      <PhoneKeyboard />
      {news && !onInbox && <InboxNotice key={news.id} count={news.count} isNew={news.isNew} onClose={clearNews} />}
    </div>
  );
}
