/**
 * Switchable defects used to prove the test system catches real bugs.
 * Read by the product only; the test system never looks at these.
 */
export const BUG_NAMES = [
  'join-double', // join is not idempotent: a repeated join request adds the same person again
  'end-noop', // "end incident" reports success but the incident stays active
  'closed-writable', // writes are still accepted after an incident has ended
  'stale-join-token', // an ended incident's join link keeps working
  'event-order', // events are stamped out of order
  'wrong-actor', // an event is attributed to the wrong participant
  'no-backlog', // late joiners / reconnecting clients get no history
  'drone-swap', // telemetry of drone-2 is shown under drone-1 and vice versa (battery)
  'position-freeze', // after ~20 s of flight the relay silently stops forwarding positions
  'lenient-freshness', // UI: drone panel uses much looser freshness thresholds than the rest of the product
  'retry-duplicates', // retried actions (after a reconnect) are applied again instead of recognised
  'chat-leak', // a message addressed to particular people is delivered to everyone
  'outbox-drop', // UI: things done while offline are thrown away on reconnect instead of sent
  'marker-remove-local', // UI: removing a mark only removes it on your own screen
  'record-drops-events', // the review record silently leaves out disconnect and link-state events
  'record-open', // anyone who knows an incident id can read its record
  'slow-fanout', // live updates reach other participants ~5 s late
  'known-fields-only', // UI: drone panel hides any telemetry field it was not coded for
  'phone-overflow', // UI: on a phone the header overflows sideways and buttons shrink to tiny targets
  'a11y-unlabeled', // UI: chat and coordinate inputs lose their accessible names
  'reconnect-storm', // UI: the client mistakes pre-snapshot events for a gap and reconnects in a loop
  'video-live-when-frozen', // UI: a frozen video stream is still labelled Live because the connection is up
  'join-button-enabled', // UI: Join button stays enabled while joining and every click is a new request
] as const;
export type BugName = (typeof BUG_NAMES)[number];

export class BugFlags {
  private active = new Set<string>();

  constructor(initial: string[] = []) {
    this.set(initial);
  }

  set(names: string[]): void {
    this.active = new Set(names.filter((n) => (BUG_NAMES as readonly string[]).includes(n)));
  }

  has(name: BugName): boolean {
    return this.active.has(name);
  }

  list(): string[] {
    return [...this.active];
  }

  static fromEnv(value: string | undefined): BugFlags {
    return new BugFlags((value ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  }
}
