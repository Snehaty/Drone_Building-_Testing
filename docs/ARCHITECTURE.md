# Live Incident Response: Architecture (v0)

Built inside the starter kit. Same backend, simulator and Cesium map; new incident module, new pages.

## Product

```
 Browser (participant)                Backend :4000                      Simulator :4100
 ┌───────────────────┐   REST   ┌──────────────────────────┐  socket  ┌───────────────┐
 │ /            start │ ───────► │ /api/incidents (create,   │          │ drones, docks │
 │ /i/:id?t=…   join  │          │  join, end, history)      │ ◄─────── │ telemetry     │
 │ /i/:id       room  │ ◄─WS───► │ /incident namespace (WS)  │  publish └───────────────┘
 │ /review/:id  review│          │  IncidentStore (memory +  │
 └───────────────────┘          │  JSON file) + EventLog    │  existing org socket "/" and
                                 │  Freshness service        │  control API stay untouched
                                 │  Bug flags                │
                                 └──────────────────────────┘
```

**Why a separate `/incident` socket namespace.** Outsiders must never touch the org-level
socket (FR-1.6, §8.4). The incident namespace requires `{incidentId, joinToken, participantKey}`
and relays only the drone topics for that incident. Ending the incident disconnects the room and
invalidates the token.

**One ordered event log is the source of truth.** Every change (join, leave, connect, disconnect,
location, marker, chat, drone state change, alert, freshness transition) is appended with
`seq` (monotonic), `ts` (server time) and `actor`. Live clients, late joiners and reviewers all
read this same log:
- live: events are pushed as they are appended
- late join (FR-5.1): snapshot + backlog replay
- reconnect (§8.3): client sends `lastSeq`, server replays the gap, so nothing is lost or duplicated
- review (FR-5.2/5.3): the closed log is served read-only; writes after close are rejected

**Idempotency.** Every client write carries a `clientMsgId`; the server dedupes on it, so retries
after a flaky network and double-clicks cannot create duplicates.

**Identity.** Name-only join. Join returns a `participantKey` (secret) so a refreshed or
reconnected browser resumes the same participant rather than creating a new one.

**Telemetry is schema-free (FR-3.3).** The backend relays `{deviceId, attribute, payload, receivedAt}`
for any attribute; the drone panel renders unknown attributes as generic key/value rows.

**Freshness (§8.1).** One rule for every live source, computed on the server and shown by the client:

| State | Rule (I = expected update interval of that source) |
|---|---|
| Live | age < 3·I |
| Delayed | 3·I ≤ age < 10·I |
| Stale | age ≥ 10·I (last value kept, marked old) |
| Disconnected | source or viewer connection is down |
| Unavailable | never reported, removed, or not provided |

I: telemetry 1 s, participant location 5 s, video frame advance 1 s.

**Bug flags.** `BUGS=a,b` env var, also togglable at runtime from the control panel
(`POST /api/control/bugs`). The product reads flags; the test system never does.

## Testing system (`qa/`)

```
 scenarios (tagged with FR ids + level)
        │
 Runner ─┬─ Actors: N Playwright contexts (owner, field/phone, remote/desktop), mocked geolocation
         ├─ Oracle: independent socket client + REST (ground truth: server log, telemetry, fault state)
         ├─ Fault driver: starter-kit control API (drop, delay, freeze, kick, offline)
         ├─ Evidence: trace.zip, screenshots, video, event timeline, repro command
         └─ Judge (optional, LLM): only for fuzzy checks, only on failure/ambiguity
        │
 report.json + report.html (finding → requirement id → level → evidence)
```

Principles: (1) assert on meaning against ground truth, not text/pixels/selectors; (2) the oracle
re-implements the freshness table from the requirements, it does not import product code;
(3) deterministic checks first, model only where meaning is fuzzy; (4) repeat-on-failure to separate
flaky from real before reporting.
