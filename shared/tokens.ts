/** What GET /api/tokens tells the app: whether each token exists, and when the quick-add key was made and last used. Never a token or hash. */
export type TokenStatus = {
  quickAdd: { exists: boolean; createdAt: string | null; lastUsedAt: string | null };
  ics: { exists: boolean };
};
