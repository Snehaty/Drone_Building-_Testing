import { flatten } from '../../incident/drones';

const num = (n: number, d: number) => (Number.isInteger(n) ? String(n) : n.toFixed(d));

function fmt(key: string, raw: string): string {
  const n = Number(raw);
  if (raw === '' || Number.isNaN(n) || /^(true|false)$/.test(raw)) return raw;
  return /latitude|longitude/.test(key) ? n.toFixed(6) : num(n, 2);
}

export function Fields({ attr, payload }: { attr: string; payload: unknown }) {
  return (
    <dl className="fields">
      {flatten(payload).map((f) => (
        <div key={f.key} className="field">
          <dt>{f.key}</dt>
          <dd data-field={`${attr}.${f.key}`} data-value={f.value}>
            {fmt(f.key, f.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

