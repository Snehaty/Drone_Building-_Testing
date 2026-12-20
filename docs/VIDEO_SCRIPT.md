# Video script, beat by beat (about 4:30 including pauses, 5:00 limit)

**DO** = what you do on screen. **SAY** = what you say. Say it in your own voice, not word for word. About 540 spoken words; the rest is pauses while you click and the demo runs.

**Before you press record:** Docker stack up, app open at http://localhost:4010 with an incident started (two tabs so two people show), bugs off. Open in advance: `docs/ARCHITECTURE.md`, `docs/BUG_MATRIX.md`, `docs/REQUIREMENTS_CHECKLIST.md`, the `.claude/skills/` folder, the `qa/` folder. Terminal already in `qa/` with a large font. Run the demo once beforehand and close the report.

---

## 1. Intro (0:00 – 0:15)
**DO:** Show the app. Move the mouse over the map and drones, then the people list.
**SAY:** "Hi, I'm [your name]. This is Live Incident Response, a shared live map for emergencies, like Google Meet but the call is a map. It has to be right when it matters, so most of my work went into how I test it."

## 2. Demo (0:15 – 1:15)
**DO:** Switch to the terminal. Paste `QA_APP=http://localhost:4010 npx tsx demo.ts chat-leak` and press Enter.
**SAY:** "I'm switching on a bug, and the tester isn't told which one. It opens real browsers, three people at once, and uses the product like a user."

**DO:** Leave the terminal on screen while the PASS lines appear. (Say nothing for a few seconds, or cut this wait when you edit.)

**DO:** The report opens. Point at the red FAIL for `l3-chat-privacy` and its two red lines.
**SAY:** "Chat privacy failed: a private message reached a bystander."

**DO:** Open `qa/reports/demo-…/l3-chat-privacy-try1/`. Show `Meena.png` (the bystander's screen), then `repro.txt`.
**SAY:** "Here's the evidence: the bystander's screen, the step log, the server record and a command to reproduce it. It found the bug from the user's side."

## 3. How I built it: five slices (1:15 – 1:40)
**DO:** Open `docs/REQUIREMENTS_CHECKLIST.md` for a second. Back in the app, click the tabs: Drones & people, Mark, Chat, Activity (3 seconds each).
**SAY:** "First I wrote a checklist of what correct means. Then I built in five slices, each checked in a real browser before the next: joining an incident, the live room, the drone panel, marks and chat, and history and review."

## 4. Architecture (1:40 – 2:10)
**DO:** Open `docs/ARCHITECTURE.md`. Point at the event-log section.
**SAY:** "One ordered event log per incident is the source of truth, with a gap-free sequence number, a server time and who did it. Late join, reconnect and replay are one mechanism. Every write has a client id, so retries never duplicate. One freshness rule everywhere: Live, Delayed, Stale. I simplified on purpose: name-only join and a JSON file."

## 5. Testing system (2:10 – 3:10)
**DO:** Open `qa/`. Click `run.ts`, `bench.ts`, `lib/oracle.ts` (a few seconds each). Don't read the code.
**SAY:** "The tester is blind by construction. `run.ts` never reads the bug flags. `bench.ts` is the only part that knows which bug is on. It switches one on and runs the tester as a separate process."

**DO:** Stay on `lib/oracle.ts`, then show the `qa/scenarios/` file list.
**SAY:** "The truth doesn't come from the product: the simulator's API, the server record, and freshness rules retyped from the requirements. Multi-user scenarios use up to three browsers, including a phone. Always-on checks catch errors and reconnect storms nobody wrote a test for. There are 33 scenarios across three levels."

## 6. Agents and skills (3:10 – 3:45)
**DO:** Open `.claude/skills/`. Click `qa-explore/SKILL.md`, then `qa-triage/SKILL.md`.
**SAY:** "I used Claude Code with Claude Sonnet 5.5 and kept the decisions myself. I gave it two skills. `qa-explore` judges screens, and found two real bugs scripts couldn't: a stale banner hiding the Ended state on a phone, and a lost drone feed nobody could see. `qa-triage` groups failures by cause and separates flaky runs from real defects. I rejected its first benchmark because the data file had grown to 110 megabytes. I fixed the product and reran it."

## 7. Bugs and close (3:45 – 4:30)
**DO:** Open `docs/BUG_MATRIX.md`. Scroll the table slowly, then point at the `join-double` row.
**SAY:** "I injected 23 bugs that look fine in a quick demo but hurt real users. The tester caught all 23, and the healthy build passed 33 of 33, natively and on Docker. The best lesson was a bug it missed first, `join-double`: the client blocked double clicks, so only an API-level test reached the server. I fixed it with a better test, never a hint. With two more weeks: a model-judged screen check, generated bugs to measure the tester, and low-bandwidth handling. Thanks for watching."

**DO:** Stop the recording.

---

## Tips
- If you stumble, pause one second and repeat the sentence. Cut it later, or carry on.
- You don't need every word. Hit the key point of each beat, in order.
- The demo takes about 83 seconds to run. Either talk through it, or cut the wait when you edit. Cutting is fine.
- If the demo hangs: Ctrl+C, then `curl -XPOST localhost:4000/api/control/bugs -H 'content-type: application/json' -d '{"active":[]}'` and try again.
- Watch the finished video once. Audio clear, terminal text readable, **under 5:00**. Upload as unlisted, test the link in a private window, then submit it with the design doc PDF.
