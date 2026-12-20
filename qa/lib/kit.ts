import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { APP, API, faults, inject, json, post, record, sim } from './oracle';

export type Level = 'L1' | 'L2' | 'L3';
export interface Finding { check: string; expected: string; actual: string }
export interface Scenario {
  id: string;
  title: string;
  level: Level;
  category: string;
  /** Requirement ids from docs/REQUIREMENTS_CHECKLIST.md */
  reqs: string[];
  /** Needs a live video server (Docker). Skipped, and reported as skipped, when it is not there. */
  needs?: 'video';
  /** Longest this scenario may take (default 150 s). A soak is slow on purpose. */
  timeoutMs?: number;
  run: (t: T) => Promise<void>;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Never let a wedged browser hold the whole run hostage. */
const within = <V>(ms: number, p: Promise<V>) => Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);
export const geo = (lat: number, lon: number) => ({ geolocation: { latitude: lat, longitude: lon }, permissions: ['geolocation'] as string[] });

export interface Actor { name: string; page: Page; ctx: BrowserContext; id: string; key: string; kind: 'desktop' | 'phone' }

/** One scenario's toolbox: actors, polling, checks, notes, and ambient (always-on) observation. */
export class T {
  findings: Finding[] = [];
  steps: string[] = [];
  actors: Actor[] = [];
  incident?: { id: string; joinToken: string; reviewToken: string; link: string };
  ambient = { pageErrors: [] as string[], http5xx: [] as string[], sockets: new Map<string, number>() };
  private t0 = Date.now();
  constructor(public browser: Browser, public scenario: Scenario, public attempt: number, public outDir: string) {}

  step(msg: string) { this.steps.push(`+${((Date.now() - this.t0) / 1000).toFixed(1)}s ${msg}`); }
  /** A check that records a finding instead of throwing, so one scenario reports everything wrong in it. */
  check(name: string, ok: boolean, expected = '', actual = '') {
    this.steps.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (expected ${expected}; got ${actual})`}`);
    if (!ok) this.findings.push({ check: name, expected, actual });
    return ok;
  }
  eq<V>(name: string, actual: V, expected: V) { return this.check(name, JSON.stringify(actual) === JSON.stringify(expected), JSON.stringify(expected), JSON.stringify(actual)); }

  /** Poll until fn() is truthy (never a fixed sleep). Returns the value, or undefined on timeout. */
  async eventually<V>(fn: () => Promise<V> | V, timeoutMs = 8000, everyMs = 250): Promise<V | undefined> {
    const end = Date.now() + timeoutMs;
    let last: V | undefined;
    while (Date.now() < end) {
      try { last = await fn(); if (last) return last; } catch { /* retry */ }
      await sleep(everyMs);
    }
    return undefined;
  }

  watch(page: Page, label: string) {
    page.on('pageerror', (e) => this.ambient.pageErrors.push(`${label}: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 500) this.ambient.http5xx.push(`${label}: ${r.status()} ${r.url()}`); });
    page.on('websocket', () => this.ambient.sockets.set(label, (this.ambient.sockets.get(label) ?? 0) + 1));
  }

  async actor(name: string, kind: 'desktop' | 'phone', at: [number, number]): Promise<Actor> {
    const ctx = await this.browser.newContext(kind === 'phone'
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ...geo(...at) }
      : { viewport: { width: 1280, height: 900 }, ...geo(...at) });
    await ctx.tracing.start({ screenshots: true, snapshots: true });
    const page = await ctx.newPage();
    this.watch(page, name);
    const a: Actor = { name, page, ctx, id: '', key: '', kind };
    this.actors.push(a);
    return a;
  }

  /** The owner starts an incident through the real UI. */
  async startIncident(owner: Actor, name = 'QA incident') {
    await owner.page.goto(APP);
    await owner.page.getByLabel('Incident name').fill(name);
    await owner.page.getByLabel('Your name').fill(owner.name);
    await owner.page.getByTestId('start-submit').click();
    await owner.page.waitForURL(/\/room\//);
    const id = owner.page.url().split('/room/')[1];
    await this.adopt(owner, id);
    await owner.page.getByTestId('invite-btn').click();
    const link = await owner.page.getByTestId('invite-link').inputValue();
    this.incident = { id, joinToken: new URL(link).searchParams.get('t') ?? '', reviewToken: await this.sessionField(owner, id, 'reviewToken'), link };
    return this.incident;
  }
  async join(a: Actor) {
    await a.page.goto(this.incident!.link);
    await a.page.getByTestId('join-name').fill(a.name);
    await a.page.getByTestId('join-submit').click();
    await a.page.waitForURL(/\/room\//);
    await this.adopt(a, this.incident!.id);
  }
  /** Identity as the browser itself stored it, read only for REST calls (never to peek at product internals). */
  private async sessionField(a: Actor, id: string, field: string): Promise<string> {
    return a.page.evaluate(([i, f]) => {
      for (const k of Object.keys(localStorage)) {
        try { const v = JSON.parse(localStorage.getItem(k) || ''); if (v && (v.incidentId === i || k.includes(i))) return v[f] ?? ''; } catch { /* not json */ }
      }
      return '';
    }, [id, field]);
  }
  private async adopt(a: Actor, id: string) {
    a.key = await this.sessionField(a, id, 'key');
    a.id = await this.sessionField(a, id, 'participantId');
  }

  /** Server-side truth of the incident. */
  async truth() {
    const r = await record(this.incident!.id, this.incident!.reviewToken);
    return r.snapshot as { events: any[]; participants: any[]; incident: any; lastSeq: number } | null;
  }

  async finish(failed: boolean) {
    const a = this.ambient;
    if (a.pageErrors.length) this.findings.push({ check: 'no uncaught errors in the browser', expected: 'none', actual: a.pageErrors.slice(0, 3).join(' | ') });
    if (a.http5xx.length) this.findings.push({ check: 'no server errors (5xx) seen by users', expected: 'none', actual: a.http5xx.slice(0, 3).join(' | ') });
    for (const [who, n] of a.sockets) if (n > 12) this.findings.push({ check: 'no reconnect storm (websocket connections opened)', expected: '<= 12', actual: `${who} opened ${n}` });
    failed = failed || this.findings.length > 0;
    if (failed) await this.saveEvidence();
    for (const x of this.actors) await within(10000, x.ctx.close().catch(() => {}));
    return failed;
  }

  private async saveEvidence() {
    const dir = `${this.outDir}/${this.scenario.id}-try${this.attempt}`;
    mkdirSync(dir, { recursive: true });
    for (const x of this.actors) {
      await within(10000, x.page.screenshot({ path: `${dir}/${x.name}.png` }).catch(() => {}));
      await within(15000, x.ctx.tracing.stop({ path: `${dir}/${x.name}-trace.zip` }).catch(() => {}));
    }
    writeFileSync(`${dir}/steps.log`, this.steps.join('\n'));
    const snap = this.incident ? await within(10000, this.truth().catch(() => null)) : null;
    if (snap) writeFileSync(`${dir}/server-record.json`, JSON.stringify(snap, null, 2));
    writeFileSync(`${dir}/repro.txt`, `cd qa && npx tsx run.ts --only ${this.scenario.id}\n`);
  }
}

export async function launch() {
  return chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
}
export { APP, API, faults, inject, json, post, record, sim };
