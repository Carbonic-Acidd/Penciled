import { useCallback, useEffect, useState } from 'react';
import type { TokenStatus } from '../../../shared/tokens';
import { api } from '../../lib/api';
import { timeAgo } from '../../lib/format';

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

/** "Not set up", "Key made · waiting for your shortcut" or "Connected · last used 5 min ago". */
export function quickAddStatusText(q: TokenStatus['quickAdd']): string {
  if (!q.exists) return 'Not set up';
  if (q.lastUsedAt) return `Connected · last used ${timeAgo(q.lastUsedAt)}`;
  return 'Key made · waiting for your shortcut';
}
