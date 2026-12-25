import { useEffect } from 'react';
import { Squiggle } from '../components/squiggle';
import { LoginPage } from '../features/auth/login-page';
import { useSession } from '../features/auth/use-session';
import { afterDelay, later, Later } from '../lib/later';
import { usePageFocus } from './use-page-focus';

const signedIn = later(() => import('./app'));

export function Root() {
  const session = useSession(signedIn.load);
  usePageFocus();
  const signedOut = session === null;
  useEffect(() => {
    if (signedOut) return afterDelay(0, () => void signedIn.load().then((m) => m.pages.load()).catch(() => {}));
  }, [signedOut]);
  if (session === undefined) return <Squiggle />;
  if (!session) return <LoginPage />;
  return <Later of={signedIn}>{({ App }) => <App userId={session.user.id} />}</Later>;
}
