# Exploratory run: findings (agent-judged, by meaning)

Method: `qa/explore.ts` walks six "moments that matter" as a stressed responder on a phone and a commander on a desktop, saving a screenshot and the visible text at each. An agent (Claude, following the `qa-explore` skill) then reads each screen and decides what it means. Nothing in the harness judges; scripted scenarios check facts, this checks whether a person in a crisis would understand the screen. Run on a healthy build; the agent was not told about any bug flag.

| # | Moment | Verdict | What the agent saw |
|---|---|---|---|
| 1 | Open an invite link cold | fine | Incident name, "Enter your name. That is all you need.", one clear button. Minor: it does not say who invited you. |
| 2 | Late joiner enters mid-incident | confusing | The urgent order and the Situation summary are there, but on a phone the map labels pile up (names, incident, hazard overlap) and the Situation card is below the fold. |
| 3 | Drone feed goes quiet | **bug** | With the Chat tab open, nothing says the drone feed died. The dots on the map turn grey with no explanation. Only the Drones tab shows it. |
| 4 | Private message next to a broadcast | fine | "to everyone" vs "to you" is clear; urgent is marked and coloured; "Delivered to N of M" is shown. |
| 5 | Connection drops while typing | fine | "Reconnecting..." appears, the message sits as "Sending... will go out when connected", then shows "Delivered to 2 of 2" once, with no duplicate. |
| 6 | The incident ends | **bug** | On the phone, the old urgent order ("ALL CREWS PULL BACK") stays pinned over the header, hiding the "Ended" marker. A person could keep following an order from an incident that is over. |

## What I did with them
- Fixed 3 and 6 in the product (always-visible "Drone data" warning in the header; the urgent banner is not shown once the incident has ended).
- Turned each into a deterministic scenario so it can never come back: `l2-drone-loss-visible` and `l1-ended-state-visible`. Both were checked to FAIL on the old behaviour and PASS on the fix.
- Left 2 as a known limitation (map label clutter, Situation card below the fold on phones).

Screens: `docs/exploration/`.
