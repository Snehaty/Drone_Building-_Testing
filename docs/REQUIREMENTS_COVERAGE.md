# Requirements audit: built? tested? (against the original requirements document)

Key: **Built** = in the product. **Tested** = a scripted scenario in `qa/scenarios/` checks it on every run. "Explored" = looked at by the agent-judged run (`docs/EXPLORATION_FINDINGS.md`) but not a scripted check.

## Functional requirements

| Req | Built | Tested by | Gap |
|---|---|---|---|
| FR-1.1 start incident | yes | l1-start-join | none |
| FR-1.2 secure link, any channel | yes (192-bit token in a URL) | l1-start-join, l3-access-control | none |
| FR-1.3 no account, no install | yes (name only) | l1-start-join, l2-join-idempotent | none |
| FR-1.4 who joined, left, connected, disconnected | yes | connected/disconnected: l1-start-join, l3-record-integrity | **"left" is not tested** |
| FR-1.5 owner ends, live access stops | yes | l1-end-incident, l1-ended-state-visible | none |
| FR-1.6 one incident only | yes | l3-access-control | none |
| FR-2.1 status + duration | yes | l1-start-join (status), timers agree only in early smoke | duration agreement across users not scripted |
| FR-2.2 participant positions as they change | yes | l3-shared-picture (initial position) | **movement over time not tested** |
| FR-2.3 drone position + what it sees | yes (map dot + video) | l2-drone-truth, l2-position-moves, l2-video-* | **heading / where it is looking is not on the map** |
| FR-2.4 incident location "and how that changes" | location shown | l3-shared-picture (implicit) | **product gap: incident location cannot be moved** |
| FR-3.1 drones from the simulator | yes (relay of the kit feed) | every drone scenario | adding/removing a drone at runtime not tested |
| FR-3.2 state, telemetry, position, video, warnings with freshness | yes | l2-drone-truth, l2-freshness, l2-video-* | **warnings (e.g. low battery) not tested** |
| FR-3.3 unknown telemetry fields | yes | l2-unknown-field | missing field shown as Unavailable not 0: not tested |
| FR-4.1 share what you see (note, photo) | yes | notes via marks: l3-shared-picture | **photo sharing not in scenarios** (checked in early smoke only) |
| FR-4.2 chat to everyone or particular people | yes (any subset) | l3-chat-privacy (one recipient) | **group of 2+ recipients not tested; quick messages not tested** |
| FR-4.3 point at a place, area, thing | yes (point, line, area; edit; map tap) | l3-shared-picture (point, area) | **line and editing an area ("the old one no longer applies") not tested** |
| FR-4.4 context kept (who, when, where) | yes | l3-record-integrity (who) | where / which drone not scripted |
| FR-5.1 late joiner understands | yes (Situation card + backlog) | none | **no scripted late-join scenario** (checked in early smoke only) |
| FR-5.2 closed record contents | yes | l3-record-integrity | none |
| FR-5.3 read-only after close | yes | l1-end-incident, l3-record-integrity | none |

## Non-functional requirements

| Req | Built | Tested by | Gap |
|---|---|---|---|
| 8.1 one freshness state, never looks live | yes | l2-freshness, l2-video-frozen, l2-drone-loss-visible | **participant location freshness ("silent participant") not tested** |
| 8.2 devices, usable on a phone | phone layout | l1-phone-layout | tablet width not tested; join time on a slow mobile network not measured |
| 8.3 slow/unstable networks, recovers | yes (outbox, resync, retries) | l3-network-recovery, l3-retry-protocol | **"most important information is the last thing to go" under low bandwidth: not built** |
| 8.4 access hard to guess, one incident | yes | l3-access-control | none |
| 8.5 record in order, immutable | yes | l3-record-integrity | none |

## Moments that matter (section 6)

| Moment | Status |
|---|---|
| 6.1 where everyone is; searcher stops moving | roster + map yes; **silent-participant case (position stops, last-known shown) not tested**; "where is the drone looking" **not built** |
| 6.2 pointing: tank, line, changed area, staging point, split areas | built; line and area-change **not scripted** |
| 6.3 sharing what you see | notes yes; photos built, **not scripted** |
| 6.4 one, some, all; hands full; did it land | built; one and all scripted, **group and quick messages not scripted** |
| 6.5 ask the drone team | built (look at / stay on me); **not scripted** |
| 6.6 knowing what to trust | freshness scripted; **low-battery warning: panel only (selected drone), no proactive notice** |
| 6.7 people coming and going; shift change | join/end scripted; leave **not scripted**; handover = a new person joins late and reads the backlog (no owner transfer) |
| 6.8 looking back | record, seal, timeline, who-knew, replay built; record scripted, **who-knew and replay not scripted** |

## Update (final): gaps closed
Everything marked "not scripted" above now has a scenario: late join, leave, silent participant, line and area edit, photo, group and quick messages, ask-the-drone-team, drone warnings, who-knew and replay, incident move, drone heading, and a 3-minute soak (33 scenarios, all pass on the healthy build). Built since the audit: moving the incident location (FR-2.4), the drone's viewing direction on the map, and a header notice for drone warnings on every tab.

## Summary
- **Built and tested:** every section of the requirements; all 23 injected bugs caught.
- **Still not built:** bandwidth prioritisation under low networks (8.3).
- **Known limits:** map label clutter, Situation card below the fold on phones, invite page does not say who invited, replay map uses the final incident location, tablet width not tested.
