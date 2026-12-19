       # Live Incident Response + Autonomous Tester: Design Doc (DRAFT, 2 pages)

> Draft written for the FlytBase hiring panel. Replace the **[BENCH]** placeholders with the final bug matrix. Cut to 2 pages when exporting.

## 1. What I built, in one paragraph
A "Google Meet for emergencies": an incident owner starts an incident, shares a secret link, and everyone who joins sees one live map with the same drones, people, marks and chat. When it ends, the whole thing becomes a sealed, read-only record that can be replayed. Around it I built a **blind tester**: it drives the running product through real browsers like a person would, checks what it sees against independent sources of truth, and produces evidence a developer can act on. A separate bench switches realistic bugs on from outside, so I can measure whether the tester finds them.

## 2. Product architecture (kept deliberately simple)
- **One ordered event log per incident is the single source of truth.** Join, leave, location, marks, chat, drone alerts and freshness changes are all events with a gap-free `seq`, a server timestamp and an actor. Live screens, late joiners, reconnecting phones and the review page all read the same log. This one decision makes late join, reconnect-without-loss and replay the same mechanism.
- **Snapshot, then live.** A joining client gets the current state, then events after it. Clients apply an event only if `seq` is newer; a gap triggers a (rate-limited) resync.
- **Idempotent writes.** Every client action carries a `clientMsgId`; retries after a bad network are stored once. A client outbox keeps unsent messages and shows them as waiting.
- **Separate `/incident` socket and secret tokens.** Outsiders never reach the org-level feed. Join link and review link are 192-bit random tokens; only the owner's review link sees private messages.
- **One freshness rule everywhere** (Live < 3×interval, Delayed < 10×, Stale after; Disconnected / Unavailable are separate). Telemetry is schema-free, so a field nobody planned for still shows up.
- **Simplifications I chose:** name-only identity, JSON-file persistence, one backend process, video via the kit's MediaMTX. Production would need real auth, a database and horizontal scaling.

## 3. Testing architecture
```
 bench.ts (only part that knows the bug) ──flips flag──► product
        │ spawns                                            ▲
        ▼                                                   │ real browsers + REST
 run.ts  (blind tester) ─► scenarios ─► actors (owner, phone, 2nd desktop)
                              │
                              ▼
                  oracle: simulator truth, server record, freshness table
                  re-typed from the requirements (NOT imported from the product)
```
- **Blind by construction.** The runner cannot read bug flags; the bench is a separate process. A healthy build must report healthy (verified: 15/15, no false alarms).
- **Independent oracle.** Drone truth comes from the simulator, incident truth from the server record, map truth from a read-back list of what the map actually drew. If the UI and oracle disagree, the UI is wrong until proven otherwise.
- **Multi-user.** Three browsers (desktop owner, 390px phone, second desktop) check they see identical marks, once, at the same place, within 3 s.
- **Ambient checks on every scenario:** uncaught browser errors, server 5xx, and reconnect storms (websocket count).
- **Flakiness control:** polling instead of sleeps, one retry; fail-then-pass is reported as *flaky*, not a defect. Evidence kept only for failures: screenshots, Playwright trace, step log, server record, one-line repro.
- **Cost control:** deterministic checks first; no model call is needed for pass/fail. Agent skills (`qa-triage`, `qa-explore`) handle the judgement work: grouping failures by root cause and exploratory "is this confusing in a crisis" passes.

## 4. What is covered
| Level | Scenarios |
|---|---|
| L1 | start and join (double tap), end incident honesty, phone layout |
| L2 | drone data vs simulator (every drone), position over 30 s, unknown telemetry field, freshness under delay/offline/recovery, video plays with advancing frames, a frozen video is never Live and recovers, switching drones switches the picture |
| L3 | multi-user consistency, chat privacy, network recovery (once, not twice), retry idempotency, sealed record integrity, access control, accessibility, performance/reconnect storm |

## 5. Bugs I injected and why these
23 flags across the stack, chosen because each one breaks a "moment that matters" while *looking fine* in a quick demo (e.g. a position that freezes, a mark that is removed only locally, a private message that leaks, a "Live" label on old data, duplicates after retry, a record that silently drops events).

**Result: 23 of 23 caught, healthy build clean (19/19). Full table in `docs/BUG_MATRIX.md`.** The first bench run was rejected because the evidence did not hold up (unrelated checks failing on a healthy build, traced to a real product problem: abandoned incidents recorded drone events forever and slowed the server). After fixing the product and four weak scenarios, I re-ran it.

## 6. How I directed the agents
- I wrote the requirements checklist first (`docs/REQUIREMENTS_CHECKLIST.md`) so the tester has an oracle that is not the code.
- Built the product in five slices, each verified in a real browser before moving on; closed gaps rather than moving on when a slice was incomplete.
- When the healthy run failed, I separated **test mistakes** (4) from a **real product defect** (unnamed invite-link input) and fixed each in the right place.
- When the bench missed a bug (`join-double`), the response is a better test, not a hint to the tester.

## 7. Honest limits and next steps
Map label clutter; catch-up payload grows with long incidents; video checks need Docker (the runner skips and reports them when it is not running); accessibility is checked by name only (not a full audit); an optional LLM judge for fuzzy usability is designed but not on the critical path.
