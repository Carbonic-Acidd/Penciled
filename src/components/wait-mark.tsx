import { useWaitState } from '../lib/use-wait-state';
import './wait-mark.css';

export function WaitMark({ waiting = false, done }: { waiting?: boolean; done: boolean }) {
  const state = useWaitState(waiting, done);
  if (!state) return null;
  return (
    <svg className={`wait-mark ${state}`} viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="8.5" />
      <path d={done ? 'M6 10.4l2.8 2.8L14.2 7.4' : 'M6.5 10h7'} />
    </svg>
  );
}
