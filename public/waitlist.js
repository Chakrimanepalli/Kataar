(() => {
  const D = JSON.parse(document.getElementById('data').textContent);
  const app = document.getElementById('app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ref = new URLSearchParams(location.search).get('ref') || '';
  const L = D.list;
  function joined(s) {
    const msg = encodeURIComponent(`I just joined the ${L.name} waitlist. Join with my link: ${s.share_link}`);
    app.innerHTML = `<h1 style="font-size:26px">${esc(L.name)}</h1>
      ${s.invited ? '<div class="alert info"><strong>You\'re in!</strong> The team has let you in and will contact you with next steps.</div>'
        : `<p class="muted" style="margin:0">Your place in line</p><div style="font:800 64px/1 var(--font-display);color:var(--brand);margin:6px 0">#${s.position}</div><p class="small muted">of ${s.total} waiting · ${s.referrals} friend${s.referrals === 1 ? '' : 's'} joined with your link</p>`}
      <h3 style="margin-top:22px">Move up the line</h3><p class="small muted">Every friend who joins with your link moves you up.</p>
      <div class="row"><input readonly value="${esc(s.share_link)}" class="mono" style="flex:1" aria-label="Your referral link"><button class="btn btn-primary" id="cp">Copy</button></div>
      <div class="row" style="margin-top:10px"><a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${msg}">Share on WhatsApp</a><a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?text=${msg}">Share on X</a></div>
      <p class="small muted" style="margin-top:18px">Save this page to check your place later: <a href="${esc(s.status_link)}">your status link</a></p>`;
    app.querySelector('#cp').onclick = async () => { await navigator.clipboard.writeText(s.share_link); app.querySelector('#cp').textContent = 'Copied'; };
    try { localStorage.setItem(`kataar:${L.slug}`, s.status_link); } catch {}
  }
  function form(note = '') {
    let saved = null; try { saved = localStorage.getItem(`kataar:${L.slug}`); } catch {}
    app.innerHTML = `<h1 style="font-size:28px">${esc(L.name)}</h1>${L.description ? `<p class="muted">${esc(L.description)}</p>` : ''}${note}
      ${L.open ? `<form id="f"><div class="field"><label for="e">Email</label><input id="e" name="email" type="email" autocomplete="email" required></div>
        <div class="field"><label for="n">Name (optional)</label><input id="n" name="name" autocomplete="name" maxlength="80"></div>
        <input name="_gotcha" style="display:none" tabindex="-1" autocomplete="off"><button class="btn btn-primary" style="width:100%">Join the waitlist</button></form>
        ${ref ? '<p class="small muted" style="margin-top:12px">A friend invited you. Joining moves them up the line.</p>' : ''}` : '<div class="alert info">This waitlist is closed for now.</div>'}
      ${saved ? `<p class="small" style="margin-top:14px"><a href="${esc(saved)}">See your place in line</a></p>` : ''}`;
    const f = app.querySelector('#f');
    if (f) f.onsubmit = async (e) => {
      e.preventDefault(); const b = Object.fromEntries(new FormData(f).entries()); b.ref = ref; const btn = f.querySelector('button'); btn.disabled = true;
      try {
        const r = await fetch(`/api/public/w/${L.slug}/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Something went wrong');
        if (d.already) return form(`<div class="alert info">${esc(d.message || "You're on the list.")}</div>`);
        history.replaceState(null, '', d.status_link); joined(d);
      } catch (er) { form(`<div class="alert" role="alert">${esc(er.message)}</div>`); }
    };
  }
  D.state ? joined(D.state) : form();
})();
