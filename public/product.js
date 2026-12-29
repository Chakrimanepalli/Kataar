window.PRODUCT = {
  name: 'Kataar',
  logo: '<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#f43f5e"/><rect x="7" y="9" width="18" height="3.4" rx="1.7" fill="#fff"/><rect x="7" y="14.3" width="13" height="3.4" rx="1.7" fill="#fff" opacity=".8"/><rect x="7" y="19.6" width="8" height="3.4" rx="1.7" fill="#fff" opacity=".6"/></svg>',
  authArt: { title: 'A launch waitlist that grows itself.', points: ['A sign-up page ready in a minute', 'Everyone gets a referral link and a live place in line', 'Let people in from the top when you are ready'] },
  nav: [
    { id: 'overview', label: 'Overview', icon: 'home' },
    { id: 'lists', label: 'Waitlists', icon: 'list' },
  ],
  views: {},
};
(() => {
  const V = window.PRODUCT.views;
  const page = (l) => `${location.origin}/w/${l.slug}`;

  V.overview = async (el, A) => {
    el.innerHTML = `<div class="topbar"><h1>Overview</h1></div>${A.skeleton(4)}`;
    const d = await A.api('/api/overview');
    const total = d.lists.reduce((a, l) => a + l.signups, 0), referred = d.lists.reduce((a, l) => a + l.referred, 0);
    const max = Math.max(1, ...d.days.map((x) => x.c));
    const days = Array.from({ length: 14 }, (_, i) => { const dt = new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10); return { d: dt, c: d.days.find((x) => x.d === dt)?.c || 0 }; });
    const steps = [
      { label: 'Create a waitlist', done: d.lists.length > 0, href: '#/app/lists' },
      { label: 'Share your waitlist page', done: total > 0, href: d.lists[0] ? `#/app/list/${d.lists[0].id}` : '#/app/lists' },
      { label: 'Get your first referral', done: referred > 0, href: d.lists[0] ? `#/app/list/${d.lists[0].id}` : '#/app/lists' },
    ];
    const n = steps.filter((s) => s.done).length;
    el.innerHTML = `<div class="topbar"><h1>Hi ${A.esc(A.me.name.split(' ')[0])}</h1><div class="spacer"></div><a class="btn btn-primary" href="#/app/lists/new">+ New waitlist</a></div>
      ${n < 3 ? `<div class="card" style="margin-bottom:18px"><div class="row"><h3 style="margin:0">Get set up</h3><span class="muted small">${n} of 3 done</span></div><div class="progress" style="margin:12px 0"><i style="width:${(n / 3) * 100}%"></i></div>
        ${steps.map((s) => `<a class="check ${s.done ? 'done' : ''}" href="${s.href}" style="color:inherit;text-decoration:none"><span class="box">${s.done ? '✓' : ''}</span><span>${s.label}</span></a>`).join('')}</div>` : ''}
      <div class="grid g4" style="margin-bottom:18px"><div class="card stat"><div class="k">Waitlists</div><div class="v">${d.lists.length}</div></div><div class="card stat"><div class="k">Sign-ups</div><div class="v">${total}</div></div>
        <div class="card stat"><div class="k">From referrals</div><div class="v" style="color:var(--brand)">${total ? Math.round((referred / total) * 100) : 0}%</div></div><div class="card stat"><div class="k">Last 14 days</div><div class="v">${days.reduce((a, x) => a + x.c, 0)}</div></div></div>
      <div class="grid g2"><div class="card"><h3>Sign-ups per day</h3><svg viewBox="0 0 280 110" width="100%" height="140" role="img" aria-label="Sign-ups per day">${days.map((x, i) => `<rect x="${i * 20 + 3}" y="${100 - (x.c / max) * 90}" width="14" height="${Math.max(2, (x.c / max) * 90)}" rx="3" fill="${x.c ? 'var(--brand)' : 'var(--line)'}"><title>${x.d}: ${x.c}</title></rect>`).join('')}</svg></div>
      <div class="card"><h3>Waitlists</h3>${d.lists.length ? `<table class="t"><tbody>${d.lists.map((l) => `<tr><td><a href="#/app/list/${l.id}"><strong>${A.esc(l.name)}</strong></a><div class="small muted">${l.open ? 'Open' : 'Closed'} · ${l.invited} let in</div></td><td style="text-align:right"><span class="badge">${l.signups}</span></td></tr>`).join('')}</tbody></table>` : '<p class="muted">No waitlists yet.</p>'}</div></div>`;
  };

  function openList(A, l) {
    const pro = A.me.plan !== 'free';
    A.modal(`<h3>${l ? 'Waitlist settings' : 'New waitlist'}</h3><div id="wm"></div><form id="wf">
      <div class="field"><label for="wn">Product name</label><input id="wn" name="name" required maxlength="80" value="${A.esc(l?.name || '')}" placeholder="Acme app"></div>
      <div class="field"><label for="ws">Page address</label><input id="ws" name="slug" maxlength="40" value="${A.esc(l?.slug || '')}" placeholder="acme"><div class="hint">${location.origin}/w/<em>address</em></div></div>
      <div class="field"><label for="wd">One line about what's coming</label><textarea id="wd" name="description" rows="2" maxlength="300" placeholder="Early access opens in March">${A.esc(l?.description || '')}</textarea></div>
      <div class="field"><label for="wb">Places a referral moves someone up${pro ? '' : ' (Pro)'}</label><input id="wb" name="boost" type="number" min="0" max="100" value="${l?.boost ?? 5}" ${pro ? '' : 'disabled'}></div>
      ${l ? `<label class="row" style="font-weight:500"><input type="checkbox" name="open" ${l.open ? 'checked' : ''} style="width:auto"> Taking new sign-ups</label>` : ''}
      <div class="row" style="margin-top:16px">${l ? '<button type="button" class="btn btn-danger" id="dw">Delete waitlist</button>' : ''}<span class="spacer"></span><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary">${l ? 'Save' : 'Create waitlist'}</button></div></form>`, (m, close) => {
      m.querySelector('#wf').onsubmit = async (e) => {
        e.preventDefault(); const b = A.formData(e.target); if (l) b.open = !!b.open; if (b.boost !== undefined) b.boost = Number(b.boost); if (!b.slug) delete b.slug;
        try { const r = await A.api(l ? `/api/lists/${l.id}` : '/api/lists', { method: l ? 'PATCH' : 'POST', body: b }); close(); A.toast(l ? 'Saved' : 'Waitlist created'); A.go(`#/app/list/${r.list.id}`); if (l) window.dispatchEvent(new HashChangeEvent('hashchange')); }
        catch (er) { m.querySelector('#wm').innerHTML = A.errorBox(er); }
      };
      m.querySelector('#dw')?.addEventListener('click', async () => { if (!confirm(`Delete ${l.name} and every sign-up on it?`)) return; await A.api(`/api/lists/${l.id}`, { method: 'DELETE' }); close(); A.toast('Waitlist deleted'); A.go('#/app/lists'); });
    });
  }

  V.lists = async (el, A, param) => {
    el.innerHTML = `<div class="topbar"><h1>Waitlists</h1></div>${A.skeleton()}`;
    const d = await A.api('/api/lists');
    el.innerHTML = `<div class="topbar"><h1>Waitlists</h1><span class="badge">${d.lists.length} of ${d.limits.lists}</span><div class="spacer"></div><button class="btn btn-primary" id="nw">+ New waitlist</button></div>
      ${d.lists.length ? `<div class="card" style="padding:0"><div class="table-wrap"><table class="t"><thead><tr><th>Waitlist</th><th>Page</th><th>Status</th></tr></thead><tbody>${d.lists.map((l) => `<tr><td><a href="#/app/list/${l.id}"><strong>${A.esc(l.name)}</strong></a></td><td><a class="mono small" href="/w/${l.slug}" target="_blank" rel="noopener">/w/${A.esc(l.slug)}</a></td><td>${l.open ? '<span class="badge ok">Open</span>' : '<span class="badge">Closed</span>'}</td></tr>`).join('')}</tbody></table></div></div>`
        : `<div class="empty"><h3>No waitlists yet</h3><p>Make one for your next launch. People join, share their link, and move up the line.</p><button class="btn btn-primary" id="nw2">Create your first waitlist</button></div>`}`;
    el.querySelector('#nw').onclick = () => openList(A);
    el.querySelector('#nw2')?.addEventListener('click', () => openList(A));
    if (param === 'new') openList(A);
  };

  V.list = async (el, A, id) => {
    el.innerHTML = A.skeleton(5);
    const [{ list: l }, { signups }] = await Promise.all([A.api(`/api/lists/${id}`), A.api(`/api/lists/${id}/signups`)]);
    const waiting = signups.filter((s) => !s.invited).length;
    const embed = `<iframe src="${page(l)}" width="100%" height="520" style="border:0;border-radius:16px" title="${A.esc(l.name)} waitlist"></iframe>`;
    const js = `fetch("${location.origin}/api/public/w/${l.slug}/join", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, name, ref: new URLSearchParams(location.search).get("ref") })
}).then(r => r.json()); // { position, total, share_link, status_link }`;
    el.innerHTML = `<div class="topbar"><div><a class="small muted" href="#/app/lists">← Waitlists</a><h1>${A.esc(l.name)}</h1></div><div class="spacer"></div>${l.open ? '<span class="badge ok">Open</span>' : '<span class="badge">Closed</span>'}<a class="btn btn-ghost btn-sm" href="/w/${l.slug}" target="_blank" rel="noopener">Open page</a><button class="btn btn-ghost btn-sm" id="set">Settings</button>${A.me.plan !== 'free' ? `<a class="btn btn-ghost btn-sm" href="/api/lists/${l.id}/export.csv">Export CSV</a>` : ''}</div>
      <div class="card" style="margin-bottom:18px"><div class="row"><h3 style="margin:0">Your waitlist page</h3><span class="spacer"></span><button class="btn btn-ghost btn-sm" data-copy="${A.esc(page(l))}">Copy link</button></div>
        <input readonly value="${page(l)}" class="mono" style="margin:10px 0" aria-label="Waitlist page">
        <details><summary class="small" style="cursor:pointer;font-weight:600">Put it on your own website</summary><div class="grid g2" style="margin-top:12px"><div><div class="row small"><strong>Embed</strong><span class="spacer"></span><button class="btn btn-ghost btn-sm" data-copy-el="em">Copy</button></div><pre class="code" id="em">${A.esc(embed)}</pre></div>
        <div><div class="row small"><strong>Your own form (JavaScript)</strong><span class="spacer"></span><button class="btn btn-ghost btn-sm" data-copy-el="ej">Copy</button></div><pre class="code" id="ej">${A.esc(js)}</pre></div></div></details></div>
      <div class="card" style="padding:0"><div class="row" style="padding:14px 18px;border-bottom:1px solid var(--line)"><h3 style="margin:0">${waiting} waiting · ${signups.length - waiting} let in</h3><span class="spacer"></span>
        <form id="it"><div class="row"><input name="count" type="number" min="1" max="1000" value="10" style="width:90px" aria-label="How many to let in"><button class="btn btn-primary btn-sm">Let in the top</button></div><textarea name="message" rows="2" maxlength="1500" style="margin-top:8px" placeholder="Optional note in their invite email, like your sign-up link"></textarea></form></div>
      ${signups.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Place</th><th>Person</th><th>Referrals</th><th>Joined</th><th></th></tr></thead><tbody>${signups.map((s) => `<tr><td><strong>${s.invited ? '<span class="badge ok">Let in</span>' : '#' + s.place}</strong></td>
        <td>${A.esc(s.email)}${s.name ? `<div class="small muted">${A.esc(s.name)}</div>` : ''}</td><td>${s.referrals}</td><td class="small muted">${A.fmtDate(s.created_at)}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn btn-ghost btn-sm" data-inv="${s.id}" data-v="${s.invited ? 0 : 1}">${s.invited ? 'Put back' : 'Let in'}</button><button class="btn btn-danger btn-sm" data-del="${s.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty" style="margin:18px"><h3>No sign-ups yet</h3><p>Share the page link. People show up here in line order.</p></div>'}</div>`;
    const re = () => V.list(el, A, id);
    el.querySelector('#set').onclick = () => openList(A, l);
    el.querySelectorAll('[data-copy]').forEach((b) => b.onclick = async () => { await navigator.clipboard.writeText(b.dataset.copy); A.toast('Copied'); });
    el.querySelectorAll('[data-copy-el]').forEach((b) => b.onclick = async () => { await navigator.clipboard.writeText(el.querySelector('#' + b.dataset.copyEl).textContent); A.toast('Copied'); });
    el.querySelector('#it').onsubmit = async (e) => { e.preventDefault(); try { const r = await A.api(`/api/lists/${l.id}/invite-top`, { method: 'POST', body: { count: Number(e.target.count.value), message: e.target.message.value } }); A.toast(`Let in ${r.invited}`); re(); } catch (er) { A.toast(er.message); } };
    el.querySelectorAll('[data-inv]').forEach((b) => b.onclick = async () => { await A.api(`/api/signups/${b.dataset.inv}`, { method: 'PATCH', body: { invited: b.dataset.v === '1' } }); re(); });
    el.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (!confirm('Remove this person from the waitlist?')) return; await A.api(`/api/signups/${b.dataset.del}`, { method: 'DELETE' }); re(); });
  };
})();
