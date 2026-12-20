# qa: the blind tester and the bench

Tests the **running** product through real browsers, from the user's side, and reports with evidence.

## Run it
```
npm run dev                       # in the repo root (also: docker compose up -d video)
cd qa
npx tsx run.ts                    # whole suite; ends HEALTHY or DEFECTS FOUND
npx tsx run.ts --only l3-chat-privacy,l1-leave
npx tsx run.ts --level L2 --retries 1
open reports/<newest>/report.html
```
A failing scenario keeps its evidence in `reports/<run>/<scenario>-try<N>/`: screenshots, a Playwright trace, `steps.log`, the server's record, and `repro.txt`.

## The one rule: the tester is blind
`run.ts` never reads or sets bug flags. Only `bench.ts` does, from outside:
```
npx tsx bench.ts                  # healthy baseline + every bug, writes reports/bench-*/matrix.md
npx tsx bench.ts --bugs chat-leak,video-live-when-frozen --no-healthy
npx tsx demo.ts chat-leak         # the video demo: turns a bug on, runs the tester, opens the report
```

## What is where
- `lib/oracle.ts`: what is true. Freshness table retyped from the requirements; simulator, server record, faults.
- `lib/kit.ts`: actors (desktop / phone), polling, checks, ambient checks (browser errors, 5xx, reconnect storm), evidence.
- `scenarios/`: `l1.ts`, `l2.ts`, `video.ts`, `l3.ts`, `coverage.ts`. Each scenario names the requirement ids it checks.
- `explore.ts`: exploration harness; the `qa-explore` skill (`.claude/skills/`) is the agent that judges the screens by meaning. `qa-triage` groups failures by root cause.
- `smoke-*.ts`: early ad-hoc checks that set bug flags themselves; they are not part of the blind suite.

## Running against the Docker stack
`docker compose up --build -d` (or `docker compose watch`), then point the tester at the cockpit on 4010: `QA_APP=http://localhost:4010 npx tsx run.ts`. Checked: a 10-scenario panel passes on a healthy Docker build, and with `chat-leak` switched on the tester reports the defect. The API stays on port 4000 in both modes.
