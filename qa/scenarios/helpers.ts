import type { Page } from 'playwright';
import type { Actor } from '../lib/kit';

export const tab = (a: Actor, name: string) => a.page.getByTestId(`tab-${name}`).click();

export async function placeMark(a: Actor, kind: 'point' | 'line' | 'area', category: string, label: string, coords: string[]) {
  await tab(a, 'mark');
  await a.page.getByTestId(`mark-kind-${kind}`).click();
  await a.page.getByTestId('mark-category').selectOption(category);
  await a.page.getByTestId('mark-label').fill(label);
  for (const c of coords) { await a.page.getByTestId('mark-coords').fill(c); await a.page.getByTestId('mark-add-coords').click(); }
  await a.page.getByTestId('mark-submit').click();
}
export async function sendChat(a: Actor, text: string, opts: { to?: string; urgent?: boolean } = {}) {
  await tab(a, 'chat');
  if (opts.to) { await a.page.getByTestId('chat-to-all').click(); await a.page.locator(`[data-testid^="chat-to-p_"][data-name="${opts.to}"]`).click(); }
  else await a.page.getByTestId('chat-to-all').click();
  await a.page.getByTestId('chat-input').fill(text);
  if (opts.urgent) await a.page.getByTestId('chat-urgent').check();
  await a.page.getByTestId('chat-send').click();
}
/** What this person's screen shows in the chat. */
export const chatSeen = (p: Page) => p.getByTestId('chat-msg').evaluateAll((els) => els.map((e) => ({ from: e.getAttribute('data-from')!, scope: e.getAttribute('data-scope')!, text: e.getAttribute('data-text')! })));
/** What the map actually drew (the read-back registry), for markers. */
export const mapMarkers = (p: Page) => p.getByTestId('map-objects').locator('li[data-kind="marker"]').evaluateAll((els) => els.map((e) => ({
  label: (e.textContent || '').trim(), shape: e.getAttribute('data-shape')!, category: e.getAttribute('data-category')!,
  lat: Number(e.getAttribute('data-lat')), lon: Number(e.getAttribute('data-lon')), points: e.getAttribute('data-points') || '',
})));
export const mapDrones = (p: Page) => p.getByTestId('map-objects').locator('li[data-kind="drone"]').evaluateAll((els) => els.map((e) => ({
  id: e.getAttribute('data-id')!, lat: Number(e.getAttribute('data-lat')), lon: Number(e.getAttribute('data-lon')), state: e.getAttribute('data-state')!,
})));
export const mapPeople = (p: Page) => p.getByTestId('map-objects').locator('li[data-kind="participant"]').evaluateAll((els) => els.map((e) => ({
  name: (e.textContent || '').trim(), lat: Number(e.getAttribute('data-lat')), lon: Number(e.getAttribute('data-lon')), state: e.getAttribute('data-state')!,
})));
export const roster = (p: Page) => p.getByTestId('roster-row').evaluateAll((els) => els.map((e) => ({ name: e.getAttribute('data-name')!, state: e.getAttribute('data-state')! })));
/** The drone card as the user reads it: row state + displayed values. */
export const droneCard = (p: Page) => p.getByTestId('drone-card').evaluate((card) => ({
  id: card.getAttribute('data-drone-id')!,
  link: (card.querySelector('[data-testid="drone-link"]') as HTMLElement | null)?.getAttribute('data-state') ?? (card.querySelector('[data-testid="drone-link"]') as HTMLElement | null)?.innerText ?? '',
  rows: Object.fromEntries([...card.querySelectorAll('[data-testid="drone-row"]')].map((r) => [r.getAttribute('data-attr')!, {
    state: r.getAttribute('data-state')!,
    fields: Object.fromEntries([...r.querySelectorAll('[data-field]')].map((f) => [f.getAttribute('data-field')!, f.getAttribute('data-value')!])),
  }])),
}));
