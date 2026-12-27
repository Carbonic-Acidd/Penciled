import { useEffect, useRef, useState } from 'react';
import { CanvasLinkForm, CanvasSteps, FeedPrivacy } from '../../components/canvas-link';
import { announce } from '../../components/toast';
import { cachedCanvas, connectCanvas, fetchCanvasStatus, type CanvasStatus } from '../../lib/canvas';
import { Link } from '../../lib/router';
import { afterConnect, afterStatus, needClass, type ConnectState } from './connect-state';
import { wait } from './leave';

const STATUS_WAIT_MS = 5000;

export function useConnectCanvas() {
  const [state, setState] = useState<ConnectState>(() => {
    const status = cachedCanvas()?.status;
    return status ? afterStatus({ step: 'loading' }, status) : { step: 'loading' };
  });
  const busy = useRef(false);
  useEffect(() => {
    const show = (status: CanvasStatus | null) => setState((prev) => afterStatus(prev, status));
    void fetchCanvasStatus().then(show);
    void wait(STATUS_WAIT_MS).then(() => show(null));
  }, []);

  async function connect(url: string) {
    if (busy.current) return;
    busy.current = true;
    setState({ step: 'connecting' });
    try {
      const next = afterConnect(await connectCanvas(url));
      setState(next);
      if (next.step === 'connected') announce([next.note || 'Canvas connected.', needClass(next.unmatched)].filter(Boolean).join(' '));
    } catch (e) {
      setState({ step: 'offer', error: (e as Error).message });
    } finally {
      busy.current = false;
    }
  }
  const notConnected = () => {
    setState({ step: 'offer', error: '' });
    announce('Canvas is not connected. Paste your Calendar Feed link to connect it.');
    void fetchCanvasStatus(true);
  };
  const dismissNote = () => setState((prev) => (prev.step === 'connected' ? { step: 'ready' } : prev));
  return { state, offering: state.step === 'offer' || state.step === 'connecting', connect, notConnected, dismissNote };
}

export function ConnectCanvas({ state, onConnect }: { state: ConnectState; onConnect: (url: string) => void }) {
  const [url, setUrl] = useState('');
  const connecting = state.step === 'connecting';
  return (
    <div className="inbox-connect">
      <p>Connect Canvas to see your assignments here.</p>
      <CanvasLinkForm value={url} onChange={setUrl} onSubmit={onConnect} busy={connecting} error={state.step === 'offer' ? state.error : ''} action={connecting ? 'Connecting…' : 'Connect'} placeholder="Paste the link" />
      <details className="how-to">
        <summary>Where do I find it?</summary>
        <CanvasSteps />
        <FeedPrivacy />
      </details>
    </div>
  );
}

export function ConnectNote({ state }: { state: ConnectState }) {
  if (state.step !== 'connected' || !(state.note || state.unmatched)) return null;
  return (
    <p className="inbox-note">
      {state.note}
      {state.unmatched > 0 && <> {needClass(state.unmatched)} <Link to="/settings">Choose in Settings</Link></>}
    </p>
  );
}
