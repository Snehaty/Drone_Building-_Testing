---
name: qa-explore
description: Exploratory testing of the running Live Incident Response product through a real browser, for the things scripted scenarios cannot judge (is it confusing, is anything misleading in a crisis). Use when asked to explore, sanity-check, or usability-test the product.
---

# QA explore

Scripted scenarios in `qa/scenarios/` check facts. This skill checks judgement. Work through a browser (Playwright from `qa/`, headless Chromium) as a stressed responder on a phone (390×844) and as a commander on a desktop.

Rules
- Blind: do not read bug flags or product source to decide what to look for. Use `docs/REQUIREMENTS_CHECKLIST.md` and the "moments that matter" in the requirements.
- Every claim needs evidence: a screenshot path and the exact steps. No evidence, no finding.
- Compare what the screen says with the oracle: `GET /api/control/state` (drone truth) and the incident record (`/api/incidents/:id/record`, owner review token).

Walk these moments, one screenshot each, and answer the question in one line:
1. Someone opens the invite link cold: do they know what incident this is and what to do next?
2. A late joiner enters mid-incident: can they tell the current situation in 10 seconds without asking?
3. A drone feed goes quiet: does the screen ever look healthier than reality?
4. A private message arrives next to a broadcast: is it obvious who can see it?
5. The connection drops while typing: is it obvious the message is waiting, and is it never lost or doubled?
6. The incident ends: is it unmistakable that the room is now read-only?

Output: a short list of observations each tagged `bug`, `confusing`, or `fine`, plus any new deterministic check worth adding to `qa/scenarios/`.
