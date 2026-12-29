// Run: node test/smoke.mjs https://your-deployment   (or http://localhost:8787)
import { client, commonTests } from './lib.mjs';
const base = (process.argv[2] || 'http://localhost:8787').replace(/\/$/, '');
const t = client(base);
await commonTests(t, base);
const site = 'https://customer-site.example';
const stamp = Date.now();
let ipn = 0;
// Each call pretends to come from its own network unless an ip is given. Local dev honours this header; live Cloudflare replaces it, so referral credit is only checked locally.
const local = /localhost|127\.0\.0\.1/.test(base);
const join = (slug, body, ip) => fetch(`${base}/api/public/w/${slug}/join`, { method: 'POST', headers: { origin: site, 'content-type': 'application/json', 'cf-connecting-ip': ip || `10.0.${stamp % 200}.${++ipn}` }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, data: await r.json(), headers: r.headers }));

let r = await t.post('/api/lists', { name: 'Paid boost', boost: 10 });
t.check('changing referral boost is a paid feature', r.status === 402, r.data);
r = await t.post('/api/lists', { name: 'Smoke Launch', description: 'Early access' });
t.check('create waitlist', r.status === 201 && r.data.list.slug.startsWith('smoke-launch') && r.data.list.boost === 5, r.data);
const L = r.data.list;
r = await t.post('/api/lists', { name: 'Second' });
t.check('free plan limited to 1 waitlist', r.status === 402, r.data);

let x = await fetch(`${base}/w/${L.slug}`);
t.check('public waitlist page renders', x.status === 200 && (await x.text()).includes('Smoke Launch'), x.status);
t.check('waitlist page can be embedded (no frame block)', !x.headers.get('x-frame-options'), x.headers.get('x-frame-options'));
x = await fetch(`${base}/w/no-such-list-xyz`);
t.check('unknown waitlist gives 404', x.status === 404, x.status);

const a = await join(L.slug, { email: `a+${stamp}@example.com`, name: 'Asha' });
t.check('first person joins at #1 with CORS for own site', a.status === 201 && a.data.position === 1 && a.headers.get('access-control-allow-origin') === site, a.data);
const b = await join(L.slug, { email: `b+${stamp}@example.com` }, 'net-b');
const c = await join(L.slug, { email: `c+${stamp}@example.com` });
t.check('next people get #2 and #3', b.data.position === 2 && c.data.position === 3 && c.data.total === 3, [b.data, c.data]);
let d = await join(L.slug, { email: `A+${stamp}@Example.com` });
t.check('same email again gives no new code', d.status === 200 && d.data.already && !d.data.code, d.data);
d = await join(L.slug, { email: 'not-an-email' });
t.check('bad email refused', d.status === 400, d.data);
d = await join(L.slug, { email: `bot+${stamp}@example.com`, _gotcha: 'x' });
t.check('honeypot sign-up dropped quietly', d.status === 200 && d.data.already, d.data);

// c refers one friend from another network: c moves up 5 places, to #1
const f1 = await join(L.slug, { email: `f1+${stamp}@example.com`, ref: c.data.code });
t.check('friend joins with a referral link', f1.status === 201 && f1.data.position === 4, f1.data);
x = await fetch(`${base}/api/public/w/${L.slug}/s/${c.data.code}`).then((q) => q.json());
if (local) t.check('referrer moved to the front', x.position === 1 && x.referrals === 1, x);
else console.log('SKIP  referral credit (live requests all come from one network)');
// self-referral from the same network earns nothing
await join(L.slug, { email: `b2+${stamp}@example.com`, ref: b.data.code }, 'net-b');
await join(L.slug, { email: `b3+${stamp}@example.com`, ref: b.data.code }, 'net-b');
x = await fetch(`${base}/api/public/w/${L.slug}/s/${b.data.code}`).then((q) => q.json());
t.check('referral from the same network earns no credit', x.referrals === 0, x);
x = await fetch(`${base}/w/${L.slug}/s/${a.data.code}`);
t.check('status page renders', x.status === 200 && (await x.text()).includes('waitlist.js'), x.status);

r = await t.get(`/api/lists/${L.id}/signups`);
t.check('owner sees sign-ups in line order', r.status === 200 && r.data.signups[0].email === (local ? `c+${stamp}@example.com` : `a+${stamp}@example.com`) && r.data.signups.length === 6 && !('ip_hash' in r.data.signups[0]), r.data.signups?.map((s) => [s.place, s.email]));
r = await t.post(`/api/lists/${L.id}/invite-top`, { count: 2 });
t.check('let in the top 2', r.status === 200 && r.data.invited === 2, r.data);
x = await fetch(`${base}/api/public/w/${L.slug}/s/${(local ? c : a).data.code}`).then((q) => q.json());
t.check('people let in leave the line', x.invited === true && x.position === null, x);
x = await fetch(`${base}/api/public/w/${L.slug}/s/${(local ? b : c).data.code}`).then((q) => q.json());
t.check('everyone else moves up', x.position === 1 && x.total === 4, x);
r = await t.get(`/api/lists/${L.id}/export.csv`);
t.check('CSV export is a paid feature', r.status === 402, r.status);
r = await t.get('/api/overview');
t.check('overview counts', r.status === 200 && r.data.lists[0].signups === 6 && (!local || r.data.lists[0].referred >= 1) && r.data.lists[0].invited === 2, r.data);
r = await t.patch(`/api/lists/${L.id}`, { open: false });
t.check('close the waitlist', r.status === 200 && r.data.list.open === 0, r.data);
d = await join(L.slug, { email: `late+${stamp}@example.com` });
t.check('closed waitlist refuses sign-ups', d.status === 403, d.data);

const t2 = client(base);
await t2.post('/api/auth/signup', { name: 'Other', email: `other+${Date.now()}@example.com`, password: 'another pass 1' });
r = await t2.get(`/api/lists/${L.id}/signups`);
t.check("other users can't read someone else's list", r.status === 404, r.status);
r = await t2.patch(`/api/signups/${r.data?.signups?.[0]?.id || 1}`, { invited: true });
t.check("other users can't change someone else's sign-ups", r.status === 404, r.status);
await t2.del('/api/me');
r = await t.del(`/api/lists/${L.id}`);
t.check('delete waitlist', r.status === 200, r.data);
r = await t.del('/api/me');
t.check('test account removed', r.status === 200, r.status);
t.summary();
