# Requirements checklist (the test oracle)

L = level (1 single user UI, 2 UI vs live data, 3 multi-user / time / failure).
Each row is what "correct" means; scenarios in `qa/` reference these IDs.

| ID | Correct behaviour | L | Category |
|---|---|---|---|
| FR-1.1 | Owner starts an incident with a name and location; it becomes active and shows a running timer | 1 | Functional UI |
| FR-1.2 | Start yields a long unguessable join link; the link works from any channel | 1 | Security |
| FR-1.3 | Opening the link and entering a name is enough to be inside; no account/install; Join is single-shot (one click = one participant) | 1 | E2E |
| FR-1.4 | Every participant sees the same roster with joined/left and connected/disconnected status, updated live | 3 | Real-time |
| FR-1.5 | Owner ends the incident; all live access stops, participants are told, status shows ended | 3 | E2E |
| FR-1.6 | Token for incident A gives no access to incident B or to org data (devices API, control API stays out of reach of the incident namespace) | 3 | Security |
| FR-2.1 | Incident status and elapsed time are shown and agree across users | 1/3 | Functional |
| FR-2.2 | Each participant's position on the map matches their reported location and moves as it changes | 2 | Map |
| FR-2.3 | Each drone on the map is at its telemetry position; its video is the video of that drone | 2 | Map / Video |
| FR-2.4 | Incident location marker is shown at the location given at start | 2 | Map |
| FR-3.2 | Drone panel shows state, telemetry, position, video, warnings together, each with its freshness | 2 | Telemetry |
| FR-3.3 | New/unknown telemetry fields appear without code change; missing fields show Unavailable, not 0 | 2 | Telemetry |
| FR-4.1 | A shared note/photo reaches everyone | 3 | Real-time |
| FR-4.2 | Chat to everyone or to chosen people; only recipients receive it; sender sees delivered/failed honestly | 3 | Real-time |
| FR-4.3 | A marker/area/line placed by one user appears for all at the same place, exactly once, removing it removes it for all | 3 | Real-time / Map |
| FR-4.4 | Items keep their context (who, when, where, which drone) | 3 | Audit |
| FR-5.1 | A late joiner sees the same current state and the history so far | 3 | State |
| FR-5.2 | The closed record contains start/end, participants and times, drone activity, location and connection changes, shared items, simulator events | 3 | Audit |
| FR-5.3 | Closed record is read-only: no write succeeds after end | 3 | Security |
| NFR-8.1 | Every live item shows exactly one freshness state per the table in ARCHITECTURE.md; stale/disconnected never looks live (frozen video, stopped telemetry, dropped viewer socket) | 2/3 | Telemetry / Video |
| NFR-8.2 | Usable at phone width (no horizontal scroll, controls reachable, tap targets >= 40px) | 1 | Responsive |
| NFR-8.3 | Survives socket kick, refuse, delay, drop: recovers automatically, no lost or duplicate items | 3 | Network |
| NFR-8.4 | Token unguessable (>=128 bits), wrong/expired token rejected, ended incident link dead | 3 | Security |
| NFR-8.5 | Log is in true order with timestamps; no event attributed to the wrong person; closed log immutable | 3 | Audit |

Moments from §6 map to scenarios as: 6.1 roster/positions/silent participant, 6.2 shared markers and
areas, 6.3 sharing, 6.4 chat, 6.5 ask-drone, 6.6 freshness, 6.7 join/leave/end, 6.8 review.
