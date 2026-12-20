# Video script, beat by beat (about 4:40 spoken, 5:00 limit)

**DO** = what you do on screen. **SAY** = what you say while doing it. Say it in your own voice, not word for word. About 140 words a minute.

The assignment asks for about 1 minute of demo (switch on one or two bugs, show the tester catching them), and the rest explaining your architecture, how you used and orchestrated agents, and what you built for testing (methods, skills, harness changes). Your own voice, no generated voice-over.

## Before you press record
Docker stack up (`docker compose up -d`), app open at http://localhost:4010 with an incident started (two tabs so two people show), bugs off. Open: `docs/ARCHITECTURE.md`, `docs/BUG_MATRIX.md`, `docs/REQUIREMENTS_CHECKLIST.md`, the `.claude/skills/` folder, and the `qa/` folder. Terminal in `qa/` with a large font. Run the demo command once beforehand to warm up, and close the report.

---

## 1. Intro (0:00 – 0:20)
**DO:** Show the app. Move the mouse slowly over the map and drones, then to the people list.
**SAY:** "Hi, I'm [your name]. This is Live Incident Response, a shared live map for emergencies. Think Google Meet, but the call is a map. Everyone sees the same drones, telemetry, video and marks. It has to be right when it matters, so most of my work went into how I test it."

## 2. Demo (0:20 – 1:20)
**DO:** Switch to the terminal. Paste `QA_APP=http://localhost:4010 npx tsx demo.ts chat-leak` and press Enter.
**SAY:** "Here's the demo. I'm switching on a bug, and the tester is not told which one."

**DO:** Leave the terminal on screen while the PASS lines appear one by one.
**SAY:** "It opens real browsers, three people at once, and uses the product like a user. It runs a short panel: join, end, freshness, frozen video, shared map, chat, recovery."

**DO:** When it finishes, the report opens in the browser. Point at the red FAIL line for `l3-chat-privacy` and the two red lines under it.
**SAY:** "One failed: chat privacy. A private message reached a bystander. Here it says it expected the message not to be there, and it was."

**DO:** Open the folder `qa/reports/demo-…/l3-chat-privacy-try1/` (Finder or editor). Open `Meena.png` (the bystander's screen), then `repro.txt`.
**SAY:** "Here's the evidence: the bystander's screen showing the private message, the step log, the server record, and a command to reproduce it. The tester found it from the user's side, and the bug switches off again after the run."

## 3. How I built the product: five slices (1:20 – 1:45)
**DO:** Open `docs/REQUIREMENTS_CHECKLIST.md` for a second, then go back to the app and click through the room tabs: Drones & people, Mark, Chat, Activity, about 3 seconds each. (History and review is a separate page; just mention it.)
**SAY:** "I didn't build everything at once. First I wrote a checklist of what correct means from the requirements. Then I built the product in five slices and checked each one in a real browser before the next. One: starting and joining an incident. Two: the live room, one shared picture. Three: the drone panel, with telemetry and video. Four: marks and chat. Five: history and review, with the sealed record. When a slice had gaps, I closed them before moving on."

## 4. Architecture (1:45 – 2:20)
**DO:** Open `docs/ARCHITECTURE.md`. Scroll slowly to the diagram or the event-log section. Point at "event log" with the cursor.
**SAY:** "Now how it works. One ordered event log per incident is the source of truth. Every event has a gap-free sequence number, a server time and who did it. Live screens, late joiners, phones that reconnect and the review page all read the same log, so late join, reconnect and replay are one mechanism, not three."

**DO:** Scroll to the part on writes and freshness.
**SAY:** "Every write carries a client id, so a retry never duplicates. There's one freshness rule for everything: Live, Delayed, Stale, and video freshness comes from frames actually arriving. I simplified on purpose: name-only join, a JSON file, one backend."

## 5. Testing system (2:20 – 3:25)
**DO:** Open the `qa/` folder in the editor. Click `run.ts`, then `bench.ts`, then `lib/oracle.ts`, a few seconds each. Don't read the code.
**SAY:** "The testing system is blind by construction. `run.ts` is the tester, and it never reads the bug flags. `bench.ts` is the only part that knows which bug is on. It switches one on, runs the tester as a separate process, and records what failed."

**DO:** Stay on `lib/oracle.ts`.
**SAY:** "The truth doesn't come from the product. Drone truth comes from the simulator's control API. Incident truth comes from the server record. The freshness rules are retyped from the requirements, not imported from my code. The map is checked against what it actually drew."

**DO:** Open the `qa/scenarios/` folder and show the file list.
**SAY:** "The hard areas get special handling. Multi-user scenarios use up to three browsers: an owner, a 390 pixel phone and a second desktop. Always-on checks catch browser errors, server errors and reconnect storms nobody wrote a test for. I also use the kit's faults: kick the socket, refuse it, freeze the video. There are 33 scenarios across three levels, plus a three-minute soak."

## 6. Agents and skills (3:25 – 4:10)
**DO:** Open the `.claude/skills/` folder and click `qa-explore`.
**SAY:** "I used Claude Code with Claude Sonnet 5.5, and I kept the decisions myself: what to build, in what order, and what counts as correct."

**DO:** Open `qa-explore/SKILL.md`, then `qa-triage/SKILL.md`.
**SAY:** "I gave the agent two skills. `qa-explore` walks the key moments and judges the screens. It found two real bugs scripts couldn't judge: a stale urgent banner hid the Ended state on a phone, and a lost drone feed wasn't visible outside one tab. `qa-triage` groups failures by root cause and tells flaky runs from real defects."

**SAY:** "I rejected the agent's work when the evidence didn't hold up. My first benchmark was wrong, because abandoned incidents grew the data file to 110 megabytes and slowed everything. I fixed the product and reran it."

## 7. Bugs and close (4:10 – 4:50)
**DO:** Open `docs/BUG_MATRIX.md`. Scroll slowly down the table.
**SAY:** "I injected 23 bugs. Each looks fine in a quick demo but hurts a real user: leaks, duplicate joins, lost messages after a reconnect, Live on stale data, a frozen video labelled Live, wrong drone data, a record that drops events. The tester caught all 23, and the healthy build passed 33 of 33, natively and on Docker."

**DO:** Point at the `join-double` row.
**SAY:** "The most useful ones were the bugs it missed first. For `join-double`, the client blocked double clicks, so only an API-level test reached the server. I fixed it with a better test, never a hint to the tester."

**DO:** Stop scrolling. Stay still.
**SAY:** "With two more weeks: a model-judged screen check, generated bugs to measure the tester, and low-bandwidth handling. Thanks for watching."

**DO:** Stop the recording. Don't add anything after this.

---

## Tips
- If you stumble, pause for a second and repeat the sentence. Cut it later or carry on.
- You don't need every word. Hit the key point of each beat in your own words, in the same order.
- If the demo runs long (it takes about 83 s), say "this takes about a minute" and keep talking, or cut the wait when you edit.
- If the demo hangs: Ctrl+C, then `curl -XPOST localhost:4000/api/control/bugs -H 'content-type: application/json' -d '{"active":[]}'` and try again.
- Watch the finished video once: audio clear, terminal text readable, **under 5:00**. Upload as unlisted (YouTube, Loom or Drive), test the link in a private window, then submit it with the design doc PDF on the portal.
