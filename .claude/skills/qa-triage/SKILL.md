---
name: qa-triage
description: Turn a failed QA run (qa/reports/<run>/report.json plus evidence folders) into a short defect report a developer can act on. Use after `npm run qa` in qa/ reports DEFECTS FOUND.
---

# QA triage

You are the tester, not the developer. You have NOT been told which bug is switched on and you must not look: never read `backend/src/incident/flags.ts`, never call `/api/control/bugs`, never grep for flag names.

1. Read `qa/reports/<latest>/report.json`. Group failing scenarios that share a root cause (e.g. "late messages" and "slow marks" are one latency defect).
2. For each group open the evidence folder: `steps.log`, the screenshots, `server-record.json`. Decide from evidence, not guesses, what the user would have seen.
3. Re-run only that scenario (`cd qa && npx tsx run.ts --only <id>`) once. If it passes, call it flaky and say so; do not report it as a defect.
4. Write one entry per defect: **What a user sees** (one sentence) · **Expected** (quote the requirement id from `docs/REQUIREMENTS_CHECKLIST.md`) · **Evidence** (file paths) · **Repro** (the one command) · **Severity** (does it endanger the incident response? Use the "moments that matter" in the requirements).
5. If the run is HEALTHY say only that, plus what was and was not covered (skipped scenarios, e.g. video). Never invent defects.
