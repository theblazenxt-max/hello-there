export interface ViewerPresence {
  ch?: string | null;
}

export interface LiveViewersState {
  /** Viewers per channel id */
  counts: Record<string, number>;
  /** Everyone who has the app open right now */
  online: number;
  /** Everyone who is playing a channel right now */
  watching: number;
}

export const EMPTY_LIVE_VIEWERS: LiveViewersState = { counts: {}, online: 0, watching: 0 };

/** Each presence key is one open tab; its newest entry says which channel it plays. */
export function tallyViewers(
  presence: Record<string, ViewerPresence[] | undefined>,
): LiveViewersState {
  const counts: Record<string, number> = {};
  let online = 0;
  let watching = 0;
  for (const metas of Object.values(presence)) {
    if (!metas || metas.length === 0) continue;
    online++;
    const ch = metas[metas.length - 1]?.ch;
    if (ch) {
      counts[ch] = (counts[ch] ?? 0) + 1;
      watching++;
    }
  }
  return { counts, online, watching };
}

/** Channel ids ordered by most viewers first. */
export function topWatched(counts: Record<string, number>, limit: number): [string, number][] {
  return Object.entries(counts)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);
}
