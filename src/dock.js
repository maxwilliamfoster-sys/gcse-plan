/* ============================================================
   Desk dock link (Fire Dock's Study tab on Max's old iPhone)
   Off until the dock opens the app (#/today?dock=1) AND the question it asks here is answered yes, so a link alone can't
   switch it on. Settings has an off switch, and signing out turns it off.
   Sends this device's progress to the dock on the same PC and applies the ticks made on the phone.
   Edge also asks once for permission to reach apps on this device.
   Built before ui.js (Settings reads dock.on); ui.js calls dockBoot() once the page is up.
   ============================================================ */
const DOCK_KEY = 'gcse27.dock', DOCK_URL = window.__DOCK || 'http://127.0.0.1:8740/gcse/sync';
const DOCK_ASK = 'Connect this browser to the Fire Dock on this PC?\n\nIt shares your GCSE progress with the dock and lets your phone tick off tasks. Only say yes if you just pressed Connect or Start on your phone.';
const dock = { on: false, busy: false, again: false, ack: [], sent: null, fails: 0, timer: null };
try { dock.on = localStorage.getItem(DOCK_KEY) === '1'; } catch (e) { /* storage unavailable */ }

function dockSet(on) {
  dock.on = on; dock.sent = null; dock.ack = []; dock.fails = 0;
  try { if (on) localStorage.setItem(DOCK_KEY, '1'); else localStorage.removeItem(DOCK_KEY); } catch (e) { /* storage unavailable */ }
  if (on) dockSync(); else clearTimeout(dock.timer);
}
const dockWho = () => (auth.user ? auth.user.uid : '');
// Wait for sign-in and the first cloud load: a tick stamps "edited now", which would beat newer progress from another device.
function dockReady() {
  const c = window.FIREBASE_CONFIG;
  if ((c && c.apiKey && !auth.checked) || needsLogin()) return false;
  return !auth.user || cloud.status === 'synced';
}
function dockStart(o) {
  const it = o.d === D.today() && dayPlan(o.d).items.find((x) => x.id === o.id);
  if (!it || sess) return;
  if (it.pick) openSession({ date: o.d, id: o.id });
  else if (it.kind === 'quiz' || it.kind === 'cards') startCards('review', { date: o.d, id: o.id });
}
async function dockSync() {
  if (!dock.on || window.claude) return;
  if (dock.busy) { dock.again = true; return; }
  if (!dockReady()) { dockLater(1500); return; }
  dock.busy = true;
  const who = dockWho();
  try {
    dayPlan(D.today()); // so today's topics are fixed before the dock sees them
    const s = JSON.stringify({ ...state, owner: undefined }), ack = dock.ack.slice(); // the account id stays here
    const r = await fetch(DOCK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dock': '1' }, targetAddressSpace: 'loopback',
      body: JSON.stringify(s === dock.sent ? { ack } : { s, ack }) });
    if (!r.ok) throw new Error('dock ' + r.status);
    const d = await r.json();
    // turned off, signed out or switched account while waiting: this answer isn't for the progress that's loaded now
    if (!dock.on || who !== dockWho() || !dockReady()) { dock.busy = false; dock.sent = null; if (dock.on) dockLater(1500); return; }
    dock.sent = s; dock.fails = 0; dock.ack = dock.ack.filter((n) => !ack.includes(n));
    let changed = false;
    for (const o of d.ops || []) {
      if (ack.includes(o.n) || dock.ack.includes(o.n)) continue;
      const it = dayPlan(o.d).items.find((x) => x.id === o.id);
      if (it && (it.done != null) !== o.on) { markItem(o.d, it, o.on ? 1 : null); if (o.on) addXP(5); changed = true; }
      dock.ack.push(o.n);
    }
    if (d.go && !ack.includes(d.go.n) && !dock.ack.includes(d.go.n)) { dock.ack.push(d.go.n); dockStart(d.go); }
    if (changed) { save(); if (!sess) render(); }
    if (dock.ack.length) dock.again = true; // tell the dock straight away
  } catch (e) { dock.fails++; }
  dock.busy = false;
  const now = dock.again && !dock.fails; dock.again = false;
  if (dock.on) dockLater(now ? 50 : dock.fails ? Math.min(60000, 5000 * dock.fails) : document.hidden ? 30000 : 4000);
}
function dockLater(ms) { clearTimeout(dock.timer); dock.timer = setTimeout(dockSync, ms); }
// #/today?dock=1&start=<date>_<item>: opened by the phone's Connect or Start button
function dockOpened() {
  if (!R.q.dock) return;
  const m = /^(\d{4}-\d\d-\d\d)_([\w-]+)$/.exec(R.q.start || '');
  history.replaceState(null, '', '#/today'); parseHash(); // so a refresh doesn't start it (or ask) again
  if (!dock.on && window.confirm(DOCK_ASK)) dockSet(true);
  if (!m) return;
  const go = (tries) => { if (dockReady() || tries > 40) { if (!needsLogin()) dockStart({ d: m[1], id: m[2] }); } else setTimeout(() => go(tries + 1), 250); };
  go(0);
}
function dockBoot() {
  dockOpened();
  window.addEventListener('hashchange', dockOpened);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) dockSync(); });
  window.addEventListener('focus', dockSync);
  dockSync();
}
