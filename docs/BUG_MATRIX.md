# Bug matrix (final)

Blind runs: the tester was never told which bug was on. The healthy build was run first and reported healthy (no false alarms). **All 23 injected bugs caught (23 of 23).** Final healthy run: 33/33 scenarios (the 3-minute soak runs on the healthy build only). The last 15 bugs were run against the final build in one bench (15 of 15); the other 8 (join-double, end-noop, stale-join-token, event-order, wrong-actor, no-backlog, drone-swap, position-freeze) in an earlier run on the same scenarios.

| Injected bug (what a user would notice) | Level | Caught by |
|---|---|---|
| join-double: repeated join adds the same person twice | L2 API | l2-join-idempotent |
| join-button-enabled: double tap on Join makes two people | L1 | l1-start-join |
| end-noop: "End incident" does nothing | L1 | l1-end-incident, l3-record-integrity |
| closed-writable: an ended incident can still change | L1 | l1-end-incident |
| stale-join-token: old invite link still works after the end | L1 | l1-end-incident |
| phone-overflow: header spills sideways, tiny buttons on a phone | L1 | l1-phone-layout |
| drone-swap: drone-2's battery shown on drone-1 | L2 | l2-drone-truth |
| position-freeze: drone stops moving on the map | L2 | l2-drone-truth, l2-position-moves |
| video-live-when-frozen: a frozen video stream is still labelled Live | L2 | l2-video-frozen |
| known-fields-only: unfamiliar telemetry fields hidden | L2 | l2-unknown-field |
| lenient-freshness: 6 s old data still labelled Live | L2 | l2-freshness |
| marker-remove-local: removing a mark only removes it for you | L3 | l3-shared-picture |
| chat-leak: private message visible to bystanders | L3 | l3-chat-privacy |
| wrong-actor: message attributed to the wrong person | L3 | l3-chat-privacy, l3-record-integrity |
| outbox-drop: offline message lost on reconnect | L3 | l3-network-recovery |
| retry-duplicates: a retry stores the message twice | L3 | l3-retry-protocol |
| no-backlog: late joiner / reconnect misses earlier events | L3 | six scenarios |
| event-order: record events out of order | L3 | l3-record-integrity |
| record-drops-events: review record silently omits disconnects | L3 | l3-record-integrity |
| record-open: anyone can read the record | L3 | l3-access-control |
| a11y-unlabeled: chat and coordinate inputs lose accessible names | L3 | l3-accessibility |
| slow-fanout: live updates arrive ~5 s late | L3 | l1-end-incident, l3-record-integrity, l3-performance |
| reconnect-storm: browsers reconnect in a loop | L3 | always-on websocket check, flagged in every scenario |

## What the bench taught me (good interview material)
- The first bench run caught 20 of 22, but many "catches" cited an unrelated first check. Re-running on the healthy build showed it failing too. Cause: bench runs left hundreds of active incidents, each recording drone events, so the data file grew to 110 MB and the server slowed down. That was a real product problem (abandoned incidents grew forever), now fixed, and the matrix was rejected and re-run.
- `join-double` was missed first: the client already guards double clicks, so a UI test never reached the server. Added an API-level test.
- `drone-swap` was missed first: both drones had the same battery, so a swap was invisible. Fixed by flying only one drone.
- `record-drops-events` was missed first: nobody disconnected, so there was nothing to drop. Fixed by having someone drop off before the incident ends.
- `reconnect-storm` was missed first: the bug had no trigger because the server already sent the snapshot first. Made the flag reintroduce the server half.
- A racy "owner's own map" check caused four spurious catches. Fixed by polling.
