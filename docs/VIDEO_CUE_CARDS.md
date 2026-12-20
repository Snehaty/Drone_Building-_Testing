# Video cue cards (5 min max)

Glance at these, don't read them. Say it in your own words. Total: aim for 4:45.

**Before you press record:** Docker stack up (`docker compose up -d`), app open at localhost:4010, bugs off, `ARCHITECTURE.md` and `BUG_MATRIX.md` open in tabs, terminal in `qa/`.

---

### 1. Intro — 0:00 to 0:25
- Live map for emergencies: one shared picture for everyone.
- It has to be right when it matters.
- So the real project is how I test it.
- *Show: the app with an incident open.*

### 2. Demo — 0:25 to 1:20
- "I'll turn a bug on. The tester isn't told which."
- Run: `QA_APP=http://localhost:4010 npx tsx demo.ts chat-leak`
- Tester = real browsers, three people at once, like a user.
- While it runs, don't stay silent: say what it's checking.
- Fail: open the report, `l3-chat-privacy`, show the evidence.
- "A private message reached someone it wasn't meant for."
- *(Optional, 15 s)* healthy run: all green, no false alarm.

### 3. Architecture — 1:20 to 2:10
- *Show: `docs/ARCHITECTURE.md`.*
- One ordered event log per incident = source of truth.
- So late join, reconnect and replay are one mechanism.
- Every write has an id, so retries don't duplicate.
- One freshness rule: Live / Delayed / Stale. Video uses real frames.
- Simplified on purpose: name-only join, JSON file.

### 4. How the tester decides — 2:10 to 3:10
- Blind by construction: `run.ts` can't see bug flags, `bench.ts` flips them.
- Truth comes from outside the product: simulator, server record, freshness table retyped from the requirements.
- Up to three browsers: owner, phone (390px), second desktop.
- Always-on checks: browser errors, 5xx, reconnect storms.
- Kit faults: kick / refuse / freeze.

### 5. Bugs — 3:10 to 3:50
- *Show: `docs/BUG_MATRIX.md`.*
- 23 bugs, each looks fine in a quick demo but hurts at a moment that matters.
- 23 of 23 caught. Healthy: 33 of 33, native and Docker.
- Missed first: `join-double`. The client blocked double clicks, so a UI test never reached the server.
- Fix: a better test, not a hint to the tester.

### 6. How I directed the agent — 3:50 to 4:30
- *Show: `.claude/skills/`.*
- Checklist of "correct" first, before any code.
- Five slices, each checked in a real browser.
- Skills: `qa-triage` (group failures by cause), `qa-explore` (judge screens).
- One time I rejected its work: first bench run, 110 MB data file, false alarms. Fixed product, reran.

### 7. Close — 4:30 to 4:45
- Cost: pass/fail is deterministic, no model needed.
- Flakiness: polling, one retry, fail-then-pass = flaky.
- Two more weeks: model-judged screen check, generated bugs to measure the tester, low-bandwidth handling.
- Stop. Don't add more.

---

**If you run long:** cut the optional healthy run in card 2 and shorten card 3.
**If the demo is slow:** say "this takes about a minute" and cut ahead.
**If something fails live:** keep going. The report from your dry run is at `qa/reports/` as a fallback.
