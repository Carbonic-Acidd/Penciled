import type { ReactNode } from 'react';
import { LoginPage } from '../features/auth/login-page';
import { useSession } from '../features/auth/use-session';
import { CalendarPage } from '../features/calendar/calendar-page';
import { Link, matchPath, usePath } from '../lib/router';
import { supabase } from '../lib/supabase';

type Route = [pattern: string, render: (params: Record<string, string>) => ReactNode];

const routes: Route[] = [['/', () => <CalendarPage />]];

export function App() {
  const session = useSession();
  const path = usePath();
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
        <span className="spacer" />
        <button type="button" className="link" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </nav>
      <main>{page}</main>
    </div>
  );
}
