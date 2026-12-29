import { makeHandler, json, err, html, esc, now, readJson, v, currentUser, rateLimit, rid, HttpError, clientIp, slugify, sha256hex, log , emailEnabled, sendEmail } from './core.js';

const PLANS = {
  free: { name: 'Free', price: 0, limits: { lists: 1, signups: 500, csv: false, branding: true }, features: ['1 waitlist', '500 sign-ups', 'Referral links and live place in line', 'Hosted page and embed', 'Welcome email with place in line', 'Invite email when you let people in'] },
  pro: { name: 'Pro', price: 249, popular: true, limits: { lists: 5, signups: 10000, csv: true, branding: false }, features: ['5 waitlists', '10,000 sign-ups', 'CSV export', 'Remove Kataar branding', 'Set how far a referral moves people up'] },
  business: { name: 'Business', price: 699, limits: { lists: 25, signups: 100000, csv: true, branding: false }, features: ['25 waitlists', '100,000 sign-ups', 'Everything in Pro'] },
};
const lim = (plan) => PLANS[plan]?.limits || PLANS.free.limits;
const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';

async function auth(env, req) {
  const u = await currentUser(env, req);
  if (!u) throw new HttpError(401, 'Please log in');
  return u;
}
async function ownList(env, u, id) {
  const l = await env.DB.prepare('SELECT * FROM waitlists WHERE id = ? AND user_id = ?').bind(id, u.id).first();
  if (!l) throw new HttpError(404, 'Waitlist not found');
  return l;
}
async function ownerPlan(env, uid) {
  const u = await env.DB.prepare('SELECT plan, plan_expires FROM users WHERE id = ?').bind(uid).first();
  return u && u.plan !== 'free' && u.plan_expires > now() ? u.plan : 'free';
}
function code(n = 10) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => ALPHA[x % ALPHA.length]).join('');
}
async function freeSlug(env, want, selfId = 0) {
  let s = slugify(want);
  if (s.length < 3) s = `${s}-${rid(2)}`.replace(/^-/, '');
  for (let i = 0; i < 5; i++) {
    const x = await env.DB.prepare('SELECT id FROM waitlists WHERE slug = ?').bind(s).first();
    if (!x || x.id === selfId) return s;
    s = `${slugify(want).slice(0, 33)}-${rid(2)}`;
  }
  throw new HttpError(409, 'That page address is taken');
}
function cors(req) {
  const o = req.headers.get('origin');
  return o ? { 'access-control-allow-origin': o, vary: 'origin' } : {};
}

// Place in line: earlier sign-ups and more referrals go first; invited people leave the line.
const SCORE = '(s.seq - s.referrals * w.boost)';
async function status(env, list, s, origin) {
  const r = await env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM signups s2 WHERE s2.list_id = ? AND s2.invited = 0 AND ((s2.seq - s2.referrals * ?) < ? OR ((s2.seq - s2.referrals * ?) = ? AND s2.seq < ?))) ahead,
      (SELECT COUNT(*) FROM signups WHERE list_id = ? AND invited = 0) total`)
    .bind(list.id, list.boost, s.seq - s.referrals * list.boost, list.boost, s.seq - s.referrals * list.boost, s.seq, list.id).first();
  return { position: s.invited ? null : r.ahead + 1, total: r.total, invited: !!s.invited, referrals: s.referrals, code: s.code,
    share_link: `${origin}/w/${list.slug}?ref=${s.code}`, status_link: `${origin}/w/${list.slug}/s/${s.code}` };
}

function listPage(list, branding, state) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(list.name)} · Join the waitlist</title><meta name="description" content="${esc(list.description || `Join the ${list.name} waitlist.`)}">
<meta property="og:title" content="${esc(list.name)} · Join the waitlist"><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/theme.css"><link rel="stylesheet" href="/app.css"></head>
<body style="min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--hero-bg)"><main class="card" style="max-width:480px;width:100%;padding:32px" id="app"></main>
${branding ? '<p class="small" style="position:fixed;bottom:10px;left:0;right:0;text-align:center;color:rgba(255,255,255,.75)">Waitlist by <a style="color:#fff" href="/">Kataar</a></p>' : ''}
<script id="data" type="application/json">${JSON.stringify({ list: { name: list.name, slug: list.slug, description: list.description, open: !!list.open }, state }).replace(/</g, '\\u003c')}</script><script src="/waitlist.js"></script></body></html>`;
}

function toCsv(rows) {
  const q = (s) => { s = String(s ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [['place', 'email', 'name', 'referrals', 'invited', 'joined_at'].join(','), ...rows.map((r) => [r.invited ? '' : r.place, r.email, r.name, r.referrals, r.invited ? 'yes' : 'no', new Date(r.created_at * 1000).toISOString()].map(q).join(','))].join('\n');
}
async function ranked(env, list, limit = 100000) {
  const rows = (await env.DB.prepare(`SELECT s.*, ${SCORE} score FROM signups s JOIN waitlists w ON w.id = s.list_id WHERE s.list_id = ? ORDER BY s.invited ASC, score ASC, s.seq ASC LIMIT ?`).bind(list.id, limit).all()).results;
  let n = 0;
  return rows.map((r) => ({ ...r, place: r.invited ? null : ++n }));
}

function inviteEmail(env, list, s, note) {
  return sendEmail(env, { fromName: list.name.replace(/[<>"\r\n]/g, '').slice(0, 60) || 'Kataar', to: s.email, subject: `You're in: ${list.name}`.slice(0, 150),
    text: `Hi${s.name ? ' ' + s.name : ''},\n\nGood news: your wait is over. You're in for ${list.name}.${note ? `\n\n${note}` : ''}\n\nThanks for waiting.` });
}

async function join(req, env, slug, ctx) {
  const h = cors(req);
  const list = await env.DB.prepare('SELECT * FROM waitlists WHERE slug = ?').bind(slug).first();
  if (!list) return json({ ok: false, error: 'Waitlist not found' }, 404, h);
  if (!list.open) return json({ ok: false, error: 'This waitlist is closed.' }, 403, h);
  const ip = clientIp(req);
  if (!(await rateLimit(env, `join:${list.id}:${ip}`, 20, 3600))) return json({ ok: false, error: 'Too many sign-ups from this network. Try again later.' }, 429, h);
  const b = await readJson(req);
  if (b._gotcha) return json({ ok: true, already: true }, 200, h);
  let email;
  try { email = v.email(b.email); } catch (e) { return json({ ok: false, error: e.message }, 400, h); }
  const name = v.optStr(b.name, 80) || null;
  const origin = new URL(req.url).origin;
  if (await env.DB.prepare('SELECT 1 FROM signups WHERE list_id = ? AND email = ?').bind(list.id, email).first()) {
    return json({ ok: true, already: true, message: "You're already on this list. Use the link you got when you joined to check your place." }, 200, h);
  }
  const plan = await ownerPlan(env, list.user_id);
  const used = await env.DB.prepare('SELECT COUNT(*) c FROM signups s JOIN waitlists w ON w.id = s.list_id WHERE w.user_id = ?').bind(list.user_id).first();
  if (used.c >= lim(plan).signups) return json({ ok: false, error: 'This waitlist is full right now.' }, 429, h);
  const ipHash = await sha256hex(`${list.id}:${ip}`);
  let ref = null;
  if (b.ref && /^[a-z0-9]{6,16}$/.test(String(b.ref))) {
    ref = await env.DB.prepare('SELECT id, ip_hash FROM signups WHERE code = ? AND list_id = ?').bind(String(b.ref), list.id).first();
    if (ref && ref.ip_hash === ipHash) ref = null; // no credit for signing yourself up again
  }
  const row = await env.DB.prepare(`INSERT INTO signups (list_id, seq, email, name, code, referred_by, ip_hash, created_at)
      VALUES (?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM signups WHERE list_id = ?), ?, ?, ?, ?, ?, ?) RETURNING *`)
    .bind(list.id, list.id, email, name, code(), ref?.id || null, ipHash, now()).first();
  if (ref) await env.DB.prepare('UPDATE signups SET referrals = referrals + 1 WHERE id = ?').bind(ref.id).run();
  const st = await status(env, list, row, origin);
  if (emailEnabled(env) && ctx) ctx.waitUntil(sendEmail(env, {
    fromName: list.name.replace(/[<>"\r\n]/g, '').slice(0, 60) || 'Kataar', to: email,
    subject: `You're #${st.position} on the ${list.name} waitlist`.slice(0, 150),
    text: `Hi${name ? ' ' + name : ''},\n\nYou're on the ${list.name} waitlist. Your place: #${st.position} of ${st.total}.\n\nMove up the line: share your personal link. Every friend who joins with it moves you closer to the front.\n${st.share_link}\n\nCheck your place any time:\n${st.status_link}\n\nYou got this email because you joined the ${list.name} waitlist.`,
  }));
  return json({ ok: true, ...st }, 201, h);
}

async function route(req, env, url, ctx) {
  // Free plan allows only 5 cron triggers per account, so housekeeping runs on about 1 in 100 requests.
  if (Math.random() < 0.01) ctx.waitUntil(product.cleanup(env).catch((e) => log({ level: 'warn', msg: 'cleanup failed', e: e.message })));
  const p = url.pathname, M = req.method;
  let m;
  if ((m = p.match(/^\/w\/([a-z0-9-]{3,40})(?:\/s\/([a-z0-9]{6,16}))?\/?$/)) && M === 'GET') {
    const list = await env.DB.prepare('SELECT * FROM waitlists WHERE slug = ?').bind(m[1]).first();
    if (!list) return notFound(env, req);
    let state = null;
    if (m[2]) {
      const s = await env.DB.prepare('SELECT * FROM signups WHERE code = ? AND list_id = ?').bind(m[2], list.id).first();
      if (!s) return notFound(env, req);
      state = await status(env, list, s, url.origin);
    }
    const plan = await ownerPlan(env, list.user_id);
    return html(listPage(list, lim(plan).branding, state), 200, { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  }
  if (!p.startsWith('/api/')) return null;

  // ---- Public API: works from the hosted page or the owner's own website ----
  if ((m = p.match(/^\/api\/public\/w\/([a-z0-9-]{3,40})\/join$/))) {
    if (M === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors(req), 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
    if (M === 'POST') return join(req, env, m[1], ctx);
  }
  if ((m = p.match(/^\/api\/public\/w\/([a-z0-9-]{3,40})\/s\/([a-z0-9]{6,16})$/)) && M === 'GET') {
    const list = await env.DB.prepare('SELECT * FROM waitlists WHERE slug = ?').bind(m[1]).first();
    const s = list && await env.DB.prepare('SELECT * FROM signups WHERE code = ? AND list_id = ?').bind(m[2], list.id).first();
    if (!s) return err(404, 'Not found');
    return json(await status(env, list, s, url.origin), 200, cors(req));
  }

  // ---- Owner dashboard API ----
  if (p === '/api/overview' && M === 'GET') {
    const u = await auth(env, req);
    const lists = (await env.DB.prepare(`SELECT w.id, w.name, w.slug, w.open, (SELECT COUNT(*) FROM signups WHERE list_id = w.id) signups,
      (SELECT COUNT(*) FROM signups WHERE list_id = w.id AND referred_by IS NOT NULL) referred, (SELECT COUNT(*) FROM signups WHERE list_id = w.id AND invited = 1) invited
      FROM waitlists w WHERE w.user_id = ? ORDER BY w.id`).bind(u.id).all()).results;
    const days = (await env.DB.prepare(`SELECT date(s.created_at, 'unixepoch') d, COUNT(*) c FROM signups s JOIN waitlists w ON w.id = s.list_id WHERE w.user_id = ? AND s.created_at > ? GROUP BY d ORDER BY d`).bind(u.id, now() - 14 * 86400).all()).results;
    return json({ lists, days, limits: lim(u.plan) });
  }
  if (p === '/api/lists' && M === 'GET') {
    const u = await auth(env, req);
    return json({ lists: (await env.DB.prepare('SELECT * FROM waitlists WHERE user_id = ? ORDER BY id').bind(u.id).all()).results, limits: lim(u.plan) });
  }
  if (p === '/api/lists' && M === 'POST') {
    const u = await auth(env, req);
    const c = await env.DB.prepare('SELECT COUNT(*) c FROM waitlists WHERE user_id = ?').bind(u.id).first();
    if (c.c >= lim(u.plan).lists) return err(402, `Your plan allows ${lim(u.plan).lists} waitlist${lim(u.plan).lists > 1 ? 's' : ''}. Upgrade to add more.`);
    const b = await readJson(req);
    const name = v.str(b.name, 'Waitlist name', 1, 80), description = v.optStr(b.description, 300) || null;
    if (b.boost !== undefined && Number(b.boost) !== 5 && u.plan === 'free') return err(402, 'Changing the referral boost is on the Pro plan');
    const boost = b.boost === undefined ? 5 : v.int(b.boost, 'Places moved up per referral', 0, 100);
    const row = await env.DB.prepare('INSERT INTO waitlists (user_id, slug, name, description, boost, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *')
      .bind(u.id, await freeSlug(env, b.slug || name), name, description, boost, now()).first();
    return json({ list: row }, 201);
  }
  if ((m = p.match(/^\/api\/lists\/(\d+)$/))) {
    const u = await auth(env, req);
    const l = await ownList(env, u, Number(m[1]));
    if (M === 'GET') return json({ list: l });
    if (M === 'PATCH') {
      const b = await readJson(req);
      const name = b.name === undefined ? l.name : v.str(b.name, 'Waitlist name', 1, 80);
      const description = b.description === undefined ? l.description : v.optStr(b.description, 300) || null;
      const boost = b.boost === undefined ? l.boost : v.int(b.boost, 'Places moved up per referral', 0, 100);
      if (boost !== l.boost && u.plan === 'free') return err(402, 'Changing the referral boost is on the Pro plan');
      const open = b.open === undefined ? l.open : b.open ? 1 : 0;
      const slug = b.slug && b.slug !== l.slug ? await freeSlug(env, b.slug, l.id) : l.slug;
      await env.DB.prepare('UPDATE waitlists SET name = ?, description = ?, boost = ?, open = ?, slug = ? WHERE id = ?').bind(name, description, boost, open, slug, l.id).run();
      return json({ list: await ownList(env, u, l.id) });
    }
    if (M === 'DELETE') {
      await env.DB.batch([env.DB.prepare('DELETE FROM signups WHERE list_id = ?').bind(l.id), env.DB.prepare('DELETE FROM waitlists WHERE id = ?').bind(l.id)]);
      return json({ ok: true });
    }
  }
  if ((m = p.match(/^\/api\/lists\/(\d+)\/signups$/)) && M === 'GET') {
    const u = await auth(env, req);
    const l = await ownList(env, u, Number(m[1]));
    const rows = await ranked(env, l, 1000);
    return json({ signups: rows.map(({ ip_hash, score, ...r }) => r) });
  }
  if ((m = p.match(/^\/api\/lists\/(\d+)\/export\.csv$/)) && M === 'GET') {
    const u = await auth(env, req);
    const l = await ownList(env, u, Number(m[1]));
    if (!lim(u.plan).csv) return err(402, 'CSV export is on the Pro plan');
    return new Response(toCsv(await ranked(env, l)), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${l.slug}-waitlist.csv"` } });
  }
  if ((m = p.match(/^\/api\/lists\/(\d+)\/invite-top$/)) && M === 'POST') {
    const u = await auth(env, req);
    const l = await ownList(env, u, Number(m[1]));
    const body = await readJson(req);
    const n = v.int(body.count, 'Number to let in', 1, 1000);
    const note = v.optStr(body.message, 1500) || '';
    const picked = (await ranked(env, l)).filter((r) => !r.invited).slice(0, n);
    const ids = picked.map((r) => r.id);
    if (ids.length) await env.DB.batch(ids.map((id) => env.DB.prepare('UPDATE signups SET invited = 1 WHERE id = ?').bind(id)));
    if (emailEnabled(env) && picked.length) ctx.waitUntil((async () => { for (const r of picked) await inviteEmail(env, l, r, note); })());
    return json({ ok: true, invited: ids.length });
  }
  if ((m = p.match(/^\/api\/signups\/(\d+)$/))) {
    const u = await auth(env, req);
    const s = await env.DB.prepare('SELECT s.* FROM signups s JOIN waitlists w ON w.id = s.list_id WHERE s.id = ? AND w.user_id = ?').bind(Number(m[1]), u.id).first();
    if (!s) return err(404, 'Sign-up not found');
    if (M === 'PATCH') {
      const b = await readJson(req);
      await env.DB.prepare('UPDATE signups SET invited = ? WHERE id = ?').bind(b.invited ? 1 : 0, s.id).run();
      if (b.invited && !s.invited && emailEnabled(env)) { const l = await env.DB.prepare('SELECT * FROM waitlists WHERE id = ?').bind(s.list_id).first(); ctx.waitUntil(inviteEmail(env, l, s, v.optStr(b.message, 1500) || '')); }
      return json({ ok: true });
    }
    if (M === 'DELETE') { await env.DB.prepare('DELETE FROM signups WHERE id = ?').bind(s.id).run(); return json({ ok: true }); }
  }
  return null;
}

async function notFound(env, req) {
  const r = await env.ASSETS.fetch(new Request(new URL('/404.html', req.url)));
  return html(await r.text(), 404);
}

const product = {
  name: 'Kataar',
  PLANS,
  route,
  async cleanup(env) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now() - 86400),
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    ]);
    log({ msg: 'cleanup done' });
  },
  async usage(env, u) {
    const l = await env.DB.prepare('SELECT COUNT(*) c FROM waitlists WHERE user_id = ?').bind(u.id).first();
    const s = await env.DB.prepare('SELECT COUNT(*) c FROM signups s JOIN waitlists w ON w.id = s.list_id WHERE w.user_id = ?').bind(u.id).first();
    return [{ label: 'Waitlists', used: l.c, limit: lim(u.plan).lists }, { label: 'Sign-ups', used: s.c, limit: lim(u.plan).signups }];
  },
  async adminStats(env) {
    const c = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM waitlists) l, (SELECT COUNT(*) FROM signups WHERE created_at > ?) s, (SELECT COUNT(*) FROM signups WHERE referred_by IS NOT NULL AND created_at > ?) r').bind(now() - 86400, now() - 86400).first();
    return [{ label: 'Waitlists', value: c.l }, { label: 'Sign-ups 24h', value: c.s }, { label: 'Referred 24h', value: c.r }];
  },
  async deleteUserData(env, uid) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM signups WHERE list_id IN (SELECT id FROM waitlists WHERE user_id = ?)').bind(uid),
      env.DB.prepare('DELETE FROM waitlists WHERE user_id = ?').bind(uid),
    ]);
  },
};
export default makeHandler(product);
