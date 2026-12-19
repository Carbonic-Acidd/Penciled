import { useCallback, useEffect, useState } from 'react';
import type { TokenStatus } from '../../../shared/tokens';
import { api } from '../../lib/api';

/** The quick-add and ICS token status from GET /api/tokens; `refresh` reloads it and returns the new value. */
export function useTokenStatus() {
  const [status, setStatus] = useState<TokenStatus | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try {
      const next = await api<TokenStatus>('/api/tokens');
      setStatus(next);
      setError('');
      return next;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);
  return { status, error, refresh };
}

