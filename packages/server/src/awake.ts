/**
 * Has this machine been asleep?
 *
 * A laptop with its lid shut wakes for a few seconds at a time to check mail
 * and renew its network lease. Timers that came due while it slept all fire in
 * that window, so a job set for seven in the morning starts at 07:06 inside a
 * twenty-five second wake, gets as far as its first request, and is cut off.
 * Nothing in Node says this is happening. What does show it is the clock: a
 * timer that should tick every fifteen seconds and finds a minute has passed
 * was not running, and neither was anything else.
 *
 * So this keeps a heartbeat and remembers when it last skipped. Callers ask
 * two things: how long the machine has been awake without a break, to avoid
 * starting work in a wake that is about to end, and whether it slept since a
 * given moment, to tell a run that failed from a run that was put to sleep.
 */
export interface WakeWatch {
  /** Note that the process is running now. Call on a short interval. */
  beat(): void;
  /** Milliseconds since the last gap in the heartbeat, or since the start. */
  awakeFor(): number;
  /** True if the heartbeat skipped at any point after `since` (a Date.now() value). */
  sleptSince(since: number): boolean;
}

export function wakeWatch(now: () => number = Date.now, gapMs = 45_000): WakeWatch {
  let last = now();
  let woke = last;
  const beat = () => {
    const t = now();
    if (t - last > gapMs) woke = t;
    last = t;
  };
  return {
    beat,
    awakeFor: () => {
      beat();
      return now() - woke;
    },
    sleptSince: (since) => {
      beat();
      return woke > since;
    },
  };
}
