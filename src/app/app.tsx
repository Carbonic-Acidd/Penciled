import { LoginPage } from '../features/auth/login-page';
import { useSession } from '../features/auth/use-session';
import { Link, usePath } from '../lib/router';
import { supabase } from '../lib/supabase';

export function App() {
  const session = useSession();
  const path = usePath();
  if (session === undefined) return null;
  if (!session) return <LoginPage />;

  return (
    <div className="shell">
      <nav className="nav">
        <Link to="/">Calendar</Link>
        <button type="button" className="link" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </nav>
      <main>{route(path)}</main>
    </div>
  );
}

function route(path: string) {
  return <p>Signed in. Page: {path}</p>;
}
