# Live Incident Response and its blind tester — design document
<!-- Write each answer yourself, 3-5 plain sentences. Delete the grey prompts as you go.
     Limit: 2 pages total (about 900-1000 words). Repo: github.com/Snehaty/Drone_Building-_Testing -->

## 1. How I built it and directed the agent
<!-- What did you decide BEFORE any code? (checklist of "correct" from the requirements)
     How did you split the work? (5 slices, each checked in a browser)
     One time the agent was wrong and you corrected it. What was the evidence? -->

## 2. Product architecture and what I simplified
<!-- Why one ordered event log per incident? What does it give you for free (late join, reconnect, replay)?
     How are duplicates and drops handled? (clientMsgId, outbox, gap -> resync)
     One freshness rule for everything: Live / Delayed / Stale. Why video freshness uses real frames.
     What you left out on purpose: name-only join, JSON file, bandwidth prioritisation. -->

## 3. The testing system: how it decides what is correct
<!-- Why the tester can't see which bug is on (run.ts vs bench.ts).
     Where does "the truth" come from, if not from the product? (simulator, server record, freshness table retyped from requirements)
     Always-on checks (errors, 5xx, reconnect storms). Failures from the kit (kick, refuse, freeze). -->

## 4. Levels and what each covers (33 scenarios)
<!-- L1 / L2 / L3: one line each, with one example. -->

## 5. The bugs I injected (23) and results
<!-- Why these bugs? Result: healthy 33/33 (native and Docker), 23/23 caught.
     One bug the tester MISSED at first, why, and what you changed (better test, not a hint). -->

## 6. Cost and flakiness
<!-- Checks are deterministic, no model needed to decide pass/fail. Polling not sleeps, one retry, "fail then pass = flaky, not a defect".
     The 110 MB data-file problem: what it was and what you did. -->

## 7. Tools and models
<!-- Claude Code with Claude Sonnet 5.5; Playwright; Vitest; the kit's simulator and video; Docker/OrbStack. -->

## 8. With two more weeks
<!-- 3 things in order of value, and why. -->
