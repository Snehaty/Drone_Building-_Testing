# 5-minute video: script and shot list (DRAFT)

Written as talking points, not lines to read. Say it in your own words; the assignment wants your voice and your understanding. Timings add up to 5:00. Record the screen with your face or voice over it.

**Before recording:** `npm run dev`, Docker running, bugs off (`{"active":[]}`), two bugs chosen for the demo (suggest `chat-leak` and `video-live-when-frozen`; both caught cleanly by one or two scenarios). Have the report HTML and one evidence folder ready to open.

| Time | Show | Say (key points) |
|---|---|---|
| 0:00–0:25 | Product room with 3 people, drones on the map | What it is: a live map for emergencies, one shared picture. The hard part is that it must be right when it matters, so the real project is how I test it. |
| 0:25–1:20 | **Demo.** Run the blind tester against a build with a bug on (you flip it with the bench, the tester is not told). Show the report: scenario fails, open evidence (screenshot, step log, repro line) | "I turned a bug on without telling the tester. It found it from the user's side: [what a user saw]." Then a second bug, shorter. Then the healthy run: all green, no false alarm. |
| 1:20–2:10 | Architecture sketch (use `docs/ARCHITECTURE.md` diagram) | One ordered event log is the source of truth, so late join, reconnect and replay are one mechanism. Idempotent writes with client message ids. Separate socket and secret links for access. One freshness rule everywhere. |
| 2:10–3:10 | Testing architecture sketch | Blind by construction: bench flips the bug, runner cannot read flags. Oracle is independent: simulator truth, server record, freshness rules re-typed from the requirements. Three real browsers at once (desktop, phone, second desktop). Always-on checks: errors, 5xx, reconnect storms. |
| 3:10–3:50 | Bug matrix table | Which bugs, why those (they look fine in a quick demo but fail a moment that matters), which were caught, and the one it **missed** and what I did about it (a better test, not a hint). |
| 3:50–4:30 | Terminal: `.claude/skills/`, the agent workflow | How I directed agents: wrote the requirements checklist first, built in slices verified in a browser, skills `qa-triage` and `qa-explore` for grouping failures and exploratory judgement. One time the agent was wrong and I corrected it (use the 4 test mistakes vs 1 real defect on the first healthy run). |
| 4:30–5:00 | Design doc / next steps | Flakiness: polling not sleeps, one retry, flaky is not a defect. Cost: deterministic checks first. Honest limits and what I'd do next (video checks, deeper accessibility, LLM judge for fuzzy usability). |

## Easiest demo: one command
`cd qa && npx tsx demo.ts chat-leak` turns the bug on, runs a 7-scenario quick panel, opens the report and clears the bug. Then `npx tsx demo.ts` with no bug shows the healthy run all green. Final numbers to quote: 33 scenarios, healthy 33/33, 23 of 23 bugs caught.

## Demo run order, manual alternative (about 60 s on screen, speed up waiting)
1. `curl -XPOST localhost:4000/api/control/bugs ... '{"active":["<bug>"]}'` (off camera, or say "someone else turns on a bug").
2. `cd qa && npx tsx run.ts --only <scenario>` .
3. Open `reports/<run>/report.html`, then `<scenario>-try1/` evidence.
4. Repeat for the second bug.
5. Clear bugs, run the full suite once (cut to the green result).

## Things to say honestly
- Where the tester missed something and how I improved it.
- That four of five first-run failures were my own test mistakes.
- What is simplified in the product (JSON file, name-only join).
