// DIVE-11048: reconnect pacing for the opencode /event SSE subscription.
//
// The relay used to reset its backoff the moment /event answered, and a stream
// that ended cleanly (reader done, no throw) looped straight back to fetch with
// no wait at all. A server that answers /event and closes at once therefore
// spun the relay: thousands of 'subscribed to /event' lines a second, the
// pane's scrollback flooded, and the smoke's 'polling as @<bot>' scrape found
// nothing (v0.168.0 nightly, 2026-12-20). Every end of the stream now waits,
// and the backoff only resets once a stream has stayed open long enough to
// count as healthy.

/** A stream open at least this long counts as healthy: the next drop starts the backoff over. */
export const EVENT_STABLE_MS = 30_000
/** Longest wait between reconnects. */
export const EVENT_MAX_WAIT_MS = 30_000

/** Wait before reconnect number `attempt` (0-based): 1s, 2s, 4s … capped. */
export function eventReconnectWait(attempt: number): number {
  return Math.min(EVENT_MAX_WAIT_MS, 1000 * 2 ** Math.min(Math.max(attempt, 0), 5))
}

/** The attempt counter to use after a stream that stayed open `livedMs` (0 when it never opened). */
export function eventAttemptAfter(attempt: number, livedMs: number): number {
  return livedMs >= EVENT_STABLE_MS ? 0 : attempt
}
