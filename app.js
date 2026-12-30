let adminKey = '';
const $ = (id) => document.getElementById(id);
const labels = {
  connecting: 'সংযোগ হচ্ছে',
  scan_qr: 'QR স্ক্যান করুন',
  connected: 'যুক্ত হয়েছে',
  disconnected: 'সংযোগ বিচ্ছিন্ন',
  logged_out: 'লগআউট'
};
async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', 'x-admin-key': adminKey, ...(options.headers || {}) },
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
function showDashboard() {
  $('loginPanel').hidden = true;
  $('dashboard').hidden = false;
  refresh();
}
$('loginBtn').addEventListener('click', async () => {
  adminKey = $('adminKey').value;
  try { await api('/api/sessions'); $('loginError').textContent = ''; showDashboard(); }
  catch (e) { adminKey = ''; $('loginError').textContent = e.message; }
});
$('adminKey').addEventListener('keydown', e => { if (e.key === 'Enter') $('loginBtn').click(); });
$('logoutAdmin').addEventListener('click', () => {
  adminKey = ''; $('adminKey').value = ''; $('dashboard').hidden = true; $('loginPanel').hidden = false;
});
$('addBtn').addEventListener('click', async () => {
  const name = $('accountName').value.trim();
  if (!name) return alert('Session-এর নাম লিখুন।');
  $('addBtn').disabled = true;
  try { await api('/api/sessions', { method: 'POST', body: JSON.stringify({ name }) }); $('accountName').value = ''; await refresh(); }
  catch (e) { alert(e.message); }
  finally { $('addBtn').disabled = false; }
});
async function refresh() {
  try {
    const { sessions } = await api('/api/sessions');
    const host = $('sessions');
    host.replaceChildren();
    if (!sessions.length) {
      const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'এখনো কোনো Session যুক্ত করা হয়নি।'; host.append(p);
    }
    for (const s of sessions) {
      const card = document.createElement('article'); card.className = 'session';
      const head = document.createElement('div'); head.className = 'sessionhead';
      const title = document.createElement('h2'); title.textContent = s.name;
      const badge = document.createElement('span'); badge.className = `status ${s.status}`; badge.textContent = labels[s.status] || s.status;
      head.append(title, badge); card.append(head);
      if (s.phone) { const p = document.createElement('p'); p.className='muted'; p.textContent = `নম্বর: ${s.phone}`; card.append(p); }
      if (s.status === 'scan_qr' || s.qrAvailable) {
        try {
          const qr = await api(`/api/sessions/${s.id}/qr`);
          if (qr.qrDataUrl) {
            const img = document.createElement('img'); img.className='qr'; img.alt='WhatsApp linking QR code'; img.src=qr.qrDataUrl; card.append(img);
            const hint = document.createElement('p'); hint.className='muted'; hint.textContent='Primary ফোনে WhatsApp → Linked Devices → Link a Device খুলে এই QR স্ক্যান করুন।'; card.append(hint);
          }
        } catch (_) {}
      }
      const foot = document.createElement('div'); foot.className='sessionfoot';
      const id = document.createElement('span'); id.className='muted'; id.textContent=`Session ID: ${s.id.slice(0,8)}…`;
      const btn = document.createElement('button'); btn.className='danger'; btn.textContent='এই Session Logout';
      btn.addEventListener('click', async () => {
        if (!confirm(`“${s.name}” Session মুছে Logout করবেন?`)) return;
        try { await api(`/api/sessions/${s.id}/logout`, { method:'POST' }); await refresh(); }
        catch (e) { alert(e.message); }
      });
      foot.append(id, btn); card.append(foot); host.append(card);
    }
  } catch (e) {
    if (e.message.includes('অনুমোদন')) { adminKey=''; $('dashboard').hidden=true; $('loginPanel').hidden=false; $('loginError').textContent=e.message; }
    else console.error(e);
  }
}
setInterval(() => { if (adminKey && !$('dashboard').hidden) refresh(); }, 5000);
