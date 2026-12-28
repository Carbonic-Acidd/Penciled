import { useEffect, useReducer } from 'react';

export function useNow(): Date {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const waitForMinute = () => {
      timer = setTimeout(() => {
        tick();
        waitForMinute();
      }, 60_000 - (Date.now() % 60_000));
    };
    const onShow = () => document.visibilityState === 'visible' && tick();
    waitForMinute();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
  return new Date();
}
