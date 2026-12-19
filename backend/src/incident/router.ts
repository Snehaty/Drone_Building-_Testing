import { Router, type Request, type Response } from 'express';
import { BUG_NAMES, type BugFlags } from './flags.js';
import { IncidentError, type IncidentService } from './service.js';

const keyOf = (req: Request): string | undefined => {
  const h = req.get('x-participant-key') ?? req.get('x-review-token');
  return h || undefined;
};

function handle(fn: (req: Request, res: Response) => unknown) {
  return (req: Request, res: Response) => {
    try {
      fn(req, res);
    } catch (e) {
      if (e instanceof IncidentError) return void res.status(e.status).json({ error: e.message });
      console.error('[incident]', e);
      res.status(500).json({ error: 'internal error' });
    }
  };
}

export function incidentRouter(svc: IncidentService): Router {
  const r = Router();

  r.post('/', handle((req, res) => {
    const { name, ownerName, location } = req.body ?? {};
    res.status(201).json(svc.create({ name, ownerName, location }));
  }));

  r.get('/:id/preview', handle((req, res) => {
    res.json(svc.preview(req.params.id, req.query.t as string | undefined));
  }));

  r.post('/:id/join', handle((req, res) => {
    const { token, name, requestId } = req.body ?? {};
    res.status(201).json(svc.join(req.params.id, { token, name, requestId }));
  }));

  r.post('/:id/leave', handle((req, res) => {
    const me = svc.authenticate(req.params.id, keyOf(req));
    if (!me) throw new IncidentError(401, 'not a participant');
    svc.leave(req.params.id, me.id);
    res.json({ ok: true });
  }));

  r.post('/:id/end', handle((req, res) => {
    const me = svc.authenticate(req.params.id, keyOf(req));
    if (!me) throw new IncidentError(401, 'not a participant');
    res.json({ incident: svc.end(req.params.id, me.id) });
  }));

  /** History: participants (live or after the incident ended) and anyone holding the review link. */
  r.get('/:id/record', handle((req, res) => {
    const key = keyOf(req);
    if (!svc.reviewAllowed(req.params.id, key)) throw new IncidentError(401, 'not allowed to read this record');
    const me = svc.authenticate(req.params.id, key);
    const all = svc.isReviewToken(req.params.id, key);
    res.json(svc.snapshot(req.params.id, me?.id ?? null, Number(req.query.since ?? 0), { all }));
  }));

  return r;
}

export function bugRouter(flags: BugFlags): Router {
  const r = Router();
  r.get('/', (_req, res) => res.json({ active: flags.list(), available: BUG_NAMES }));
  r.post('/', (req, res) => {
    const list = Array.isArray(req.body?.active) ? (req.body.active as string[]) : [];
    flags.set(list);
    res.json({ active: flags.list(), available: BUG_NAMES });
  });
  return r;
}
