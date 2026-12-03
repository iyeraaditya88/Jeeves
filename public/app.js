/* ================= Alfred chat client ================= */
'use strict';
const $ = id => document.getElementById(id);
const isTouch = matchMedia('(hover: none), (pointer: coarse)').matches;
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const APP_VERSION = '2026.12.03-11';
const VOICE_ENABLED = false;   // voice mode + read-aloud are hidden for now
if (!VOICE_ENABLED) document.documentElement.classList.add('no-voice');
const MAX_BODY = 4.3 * 1024 * 1024;          // Vercel caps a request at 4.5 MB
const MAX_IMG = 1024, MAX_FRAME = 768, THUMB = 200;
const ICON = {
  expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
  speak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 012-2h9"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 11-2.3-5.6M20 4v5h-5"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
};

/* ---------------- state ---------------- */
const S = {
  user: null, isAdmin: false, maxOut: 8192, models: [], chats: [], chatId: null,
  controller: null, attachments: [], nextAttId: 1, stick: true, inputs: new Map(), lastSent: null, queued: new Map(), asleep: false, prompts: [],
};
const prefs = {
  _k: k => `jeeves:${k}`,
  get(k, d) { try { const v = localStorage.getItem(this._k(k)); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(this._k(k), JSON.stringify(v)); } catch {} },
};
const P = {
  model: prefs.get('model', ''), system: prefs.get('system', ''), think: prefs.get('think', false) === true,
  temp: prefs.get('temp', 0.7), folder: prefs.get('folder', ''), textSize: prefs.get('textSize', 'm'), maxTokens: prefs.get('maxTokens', 4096), frames: prefs.get('frames', 8),
  showThink: prefs.get('showThink', true), voiceName: prefs.get('voiceName', ''), voiceRate: prefs.get('voiceRate', 1), voiceDebug: prefs.get('voiceDebug', false) === true, voiceSpeak: prefs.get('voiceSpeak', true) !== false, notify: prefs.get('notify', false) === true, memory: prefs.get('memory', true) !== false, enterSend: prefs.get('enterSend', !isTouch), haptics: prefs.get('haptics', true) !== false, web: prefs.get('web', false),
  theme: prefs.get('theme', 'system'), collapsed: prefs.get('collapsed', false),
};
const saveP = k => prefs.set(k, P[k]);
/* ---------------- haptics ----------------
   Android: navigator.vibrate. iPhone (iOS 18+): Safari has no vibrate API, but toggling a hidden
   <input type="checkbox" switch> fires the Taptic Engine. iOS only allows it shortly after a tap. */
const Haptic = (() => {
  const vib = typeof navigator.vibrate === 'function';
  let label = null, lastTick = 0, lastLight = 0;
  function pulse() {
    if (vib) return;
    if (!label) {
      label = document.createElement('label'); label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;left:-200px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
      const i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1;
      label.appendChild(i); document.body.appendChild(label);
      label.addEventListener('click', e => e.stopPropagation());   // never reach the app's own click handlers
    }
    const a = document.activeElement;
    try { label.click(); } catch {}
    if (a && a !== document.body && document.activeElement !== a) a.focus({ preventScroll: true });   // keep the keyboard up
  }
  const on = () => isTouch && P.haptics;
  const play = (pattern, taps) => { if (!on()) return; if (vib) { try { navigator.vibrate(pattern); } catch {} } else taps.forEach(ms => ms ? setTimeout(pulse, ms) : pulse()); };
  return {
    light() { const t = performance.now(); if (t - lastLight < 80) return; lastLight = t; play(10, [0]); },          // taps, send, first words
    tick() { const t = performance.now(); if (t - lastTick < 320) return; lastTick = t; play(6, [0]); },              // text flowing in
    done() { play([12, 70, 18], [0, 110]); },                                                                       // reply finished
    error() { play([25, 60, 25, 60, 25], [0, 120, 240]); },
  };
})();


/* ---------------- helpers ---------------- */
async function api(url, opts) {
  const r = await fetch(url, opts);
  if (r.status === 401) { location.href = '/login.html'; throw new Error('Signed out'); }
  return r;
}
function toast(msg, kind = '', ms = 3200) {
  const t = document.createElement('div');
  t.className = 'toast ' + kind; t.textContent = msg; t.setAttribute('role', 'status');
  $('toasts').appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, ms);
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const hashHue = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;
const firstName = u => { const n = String(u || '').split(/[-_. ]/)[0]; return n ? n[0].toUpperCase() + n.slice(1) : 'there'; };
const shortModel = m => String(m || '').split('/').pop();
const domainOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch {} ta.remove();
  }
  if (btn) { const old = btn.innerHTML; btn.classList.add('done'); btn.innerHTML = ICON.check + '<span class="lbl">Copied</span>'; setTimeout(() => { btn.classList.remove('done'); btn.innerHTML = old; }, 1500); }
  else toast('Copied', 'ok', 1500);
}


/* ---------------- chats (stored per user on this device) ---------------- */
const chatKey = () => `chats:${(S.user || 'anon').toLowerCase()}`;
function loadChats() { S.chats = prefs.get(chatKey(), []); }
let saveTimer = null;
function saveChats(now = false) {
  clearTimeout(saveTimer);
  const doSave = () => {
    S.chats.sort((a, b) => b.updated - a.updated);
    S.chats = S.chats.slice(0, 60);
    try { localStorage.setItem(`jeeves:${chatKey()}`, JSON.stringify(S.chats)); }
    catch { // over quota: drop thumbnails from older chats, then retry
      S.chats.slice(5).forEach(c => c.messages.forEach(m => (m.atts || []).forEach(a => { delete a.thumb; })));
      try { localStorage.setItem(`jeeves:${chatKey()}`, JSON.stringify(S.chats)); } catch { toast('Storage full: delete some old chats.', 'err'); }
    }
  };
  if (now) doSave(); else saveTimer = setTimeout(doSave, 400);
  schedulePush();
}
const curChat = () => S.chats.find(c => c.id === S.chatId) || null;
function ensureChat() {
  let c = curChat();
  if (!c) { c = { id: uid(), title: 'New chat', created: Date.now(), updated: Date.now(), prevId: null, messages: [] }; if (P.folder) c.folder = P.folder; S.chats.unshift(c); S.chatId = c.id; }
  return c;
}
function chatSnippet(c, q) {
  for (const m of c.messages) {
    const t = stripMemory(m.text || ''); const i = t.toLowerCase().indexOf(q);
    if (i >= 0) { const a = Math.max(0, i - 24); return (a ? '…' : '') + t.slice(a, i + q.length + 40).replace(/\s+/g, ' '); }
  }
  return '';
}
function chatItem(c, q) {
  const snip = q && !c.title.toLowerCase().includes(q) ? chatSnippet(c, q) : '';
  const hl = t => q ? esc(t).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '&amp;').replace(/</g, '&lt;'), 'gi'), m => `<mark>${m}</mark>`) : esc(t);
  return `<div class="chat-item${c.id === S.chatId ? ' on' : ''}" data-id="${c.id}" role="button" tabindex="0"><span class="t">${c.pinned ? '<span class="pin" aria-label="Pinned">📌</span>' : ''}${c.messages.at(-1)?.queued ? '<span class="pin" title="Waiting to send">⏳</span>' : ''}${hl(c.title)}${snip ? `<small class="snip">${hl(snip)}</small>` : ''}</span><button class="more" data-more="${c.id}" aria-label="Chat options" title="Options">⋯</button></div>`;
}
function renderChatList() {
  const nav = $('chats');
  const q = (S.q || '').trim().toLowerCase();
  let visible = S.chats.filter(c => c.messages.length);
  renderFolderBar(visible);
  if (P.folder) visible = visible.filter(c => c.folder === P.folder);
  if (q) visible = visible.filter(c => c.title.toLowerCase().includes(q) || c.messages.some(m => stripMemory(m.text || '').toLowerCase().includes(q)));
  if (!visible.length) { nav.innerHTML = `<div class="empty">${q ? 'No chats match.' : 'Your chats will appear here.'}</div>`; return; }
  const day = 864e5, today = new Date(); today.setHours(0, 0, 0, 0);
  const groups = [['Pinned', (t, c) => c.pinned], ['Today', t => t >= +today], ['Yesterday', t => t >= today - day], ['Previous 7 days', t => t >= today - 7 * day], ['Older', () => true]];
  const used = new Set(); let html = '';
  for (const [name, test] of groups) {
    const items = visible.filter(c => !used.has(c.id) && test(c.updated, c));
    if (!items.length) continue;
    items.forEach(c => used.add(c.id));
    html += `<h6>${name}</h6>` + items.map(c => chatItem(c, q)).join('');
  }
  nav.innerHTML = html;
}
function chatMenu(btn, id) {
  closeChatMenu();
  const c = S.chats.find(x => x.id === id); if (!c) return;
  const m = document.createElement('div'); m.className = 'ctx-menu'; m.setAttribute('role', 'menu');
  m.innerHTML = `<button data-cm="rename">✏️ Rename</button><button data-cm="pin">${c.pinned ? '📌 Unpin' : '📌 Pin to top'}</button><button data-cm="folder">📁 ${c.folder ? 'Move to another folder' : 'Move to folder'}</button>
    ${c.shareId ? `<button data-cm="sharecopy">🔗 Copy share link</button><button data-cm="unshare">🚫 Stop sharing</button>` : `<button data-cm="share">🔗 Share read-only link</button>`}
    <hr><button data-cm="delete" class="danger">🗑 Delete</button>`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect(), mh = m.offsetHeight, mw = m.offsetWidth;
  m.style.top = Math.min(innerHeight - mh - 8, r.bottom + 4) + 'px';
  m.style.left = Math.max(8, Math.min(innerWidth - mw - 8, r.right - mw)) + 'px';
  m.addEventListener('click', e => {
    const a = e.target.closest('[data-cm]')?.dataset.cm; if (!a) return; closeChatMenu();
    if (a === 'rename') {
      const t = prompt('Rename chat', c.title); if (t == null) return;
      const v = t.replace(/\s+/g, ' ').trim().slice(0, 80); if (!v) return;
      c.title = v; c.updated = Date.now(); saveChats(); renderChatList(); if (c.id === S.chatId) $('title').textContent = c.title;
    }
    if (a === 'pin') { c.pinned = !c.pinned; c.updated = Date.now(); saveChats(); renderChatList(); toast(c.pinned ? 'Pinned' : 'Unpinned', 'ok', 1200); }
    if (a === 'delete') deleteChat(id);
    if (a === 'folder') {
      const names = folderNames();
      const t = prompt(`Folder name${names.length ? ` (yours: ${names.join(', ')})` : ''}.\nLeave empty to take it out of its folder.`, c.folder || P.folder || '');
      if (t == null) return;
      const v = t.replace(/\s+/g, ' ').trim().slice(0, 30);
      if (v) c.folder = v; else delete c.folder;
      c.updated = Date.now(); saveChats(); renderChatList(); toast(v ? `Moved to ${v}` : 'Removed from folder', 'ok', 1400);
    }
    if (a === 'share') shareChat(c);
    if (a === 'sharecopy') copyShare(c);
    if (a === 'unshare') unshareChat(c);
  });
  setTimeout(() => document.addEventListener('click', closeChatMenu, { once: true }), 0);
}
function closeChatMenu() { document.querySelectorAll('.ctx-menu').forEach(x => x.remove()); }
const draftKey = id => `draft:${S.user}:${id || 'new'}`;
function saveDraft() {
  if (!S.user) return; const v = input.value;
  if (v.trim()) prefs.set(draftKey(S.chatId), v); else try { localStorage.removeItem('jeeves:' + draftKey(S.chatId)); } catch {}
}
function loadDraft() { input.value = S.user ? prefs.get(draftKey(S.chatId), '') : ''; autosize(); updateSend(); }
let draftTimer = 0;
function openChat(id) {
  if (S.controller) stopGen();
  saveDraft();
  S.chatId = id; S.inputs.clear(); loadDraft();
  renderThread(); renderChatList(); closeDrawer();
  if (!S.asleep && S.models.length) setTimeout(() => sendQueuedIn(curChat()), 300);
  $('input').focus({ preventScroll: true });
}
function newChat() {
  if (S.controller) stopGen();
  const c = curChat();
  if (c && !c.messages.length) { S.chats = S.chats.filter(x => x !== c); }
  saveDraft();
  S.chatId = null; S.inputs.clear(); loadDraft();
  renderThread(); renderChatList(); closeDrawer();
  $('input').focus({ preventScroll: true });
}
function deleteChat(id) {
  const c = S.chats.find(x => x.id === id); if (!c) return;
  if (!confirm(`Delete "${c.title}"?`)) return;
  c.messages.forEach(m => (m.atts || []).forEach(a => a.pid && PDB.del(a.pid)));
  S.chats = S.chats.filter(x => x.id !== id); saveChats(true); syncDelete(id);
  if (S.chatId === id) newChat(); else renderChatList();
  toast('Chat deleted', 'ok', 1600);
}

/* ---------------- thread rendering ---------------- */
function renderThread() {
  const c = curChat(), thread = $('thread');
  thread.innerHTML = '';
  const empty = !c || !c.messages.length;
  $('welcome').hidden = !empty;
  $('title').textContent = empty ? 'New chat' : c.title;
  if (!empty) c.messages.forEach((m, idx) => thread.appendChild(m.role === 'user' ? userEl(m) : botEl(m, idx === c.messages.length - 1)));
  S.stick = true; if (empty) scroller.scrollTop = 0; else scrollBottom(true); updateToBottom();
}
function userEl(m) {
  const el = document.createElement('div'); el.className = 'msg user'; el.dataset.id = m.id;
  const atts = m.atts || [];
  const docs = atts.filter(a => a.kind === 'doc'), media = atts.filter(a => a.kind !== 'doc');
  el.innerHTML = `<div class="body">
    ${media.length ? `<div class="u-atts">${media.map(a => a.thumb ? `<div class="${a.kind === 'video' ? 'vid' : ''}"><img src="${a.thumb}" alt="${esc(a.name)}" data-full="${a.kind === 'image' ? 'thumb' : ''}">${a.kind === 'video' ? `<span>🎬 ${a.frames} frames</span>` : ''}</div>` : `<div class="doc-chip"><span class="ic">${a.kind === 'video' ? '🎬' : '🖼'}</span><div><div class="nm">${esc(a.name)}</div></div></div>`).join('')}</div>` : ''}
    ${docs.length ? `<div class="u-atts">${docs.map(a => `<div class="doc-chip"><span class="ic">${docIcon(a.name)}</span><div style="min-width:0"><div class="nm">${esc(a.name)}</div><div class="sub">${esc(a.sub || '')}</div></div></div>`).join('')}</div>` : ''}
    ${m.text ? `<div class="bubble">${esc(m.text)}</div>` : ''}
    ${m.queued ? `<div class="q-badge">⏳ Waiting for Alfred to wake up · ${S.queued.has(m.id) ? '' : '<button type="button" data-act="sendnow">Send now</button> · '}<button type="button" data-act="unqueue">Cancel</button></div>` : ''}
    <div class="u-actions">
      <button class="act" data-act="copy-user" aria-label="Copy message">${ICON.copy}</button>
      <button class="act" data-act="edit" aria-label="Edit message" title="Edit">${ICON.edit}</button>
    </div></div>`;
  return el;
}
function followUps(m) {
  const t = stripMemory(m.text), chips = [];
  if (m.meta?.finish === 'length' || m.meta?.stopped) chips.push(['Continue', 'Continue exactly where you left off.', 'go']);
  const hasViz = /```(mermaid|chart)\b/.test(t), hasPE = /```photo-edit/.test(t);
  const hasCode = /```/.test(t.replace(/```(mermaid|chart|photo-edit|memory)\b[\s\S]*?(```|$)/g, ''));
  if (hasViz) chips.push(['Simplify it', /```chart/.test(t) ? 'Simplify the chart: fewer items, clearer labels.' : 'Simplify the diagram: fewer boxes, shorter labels.'], ['Add more detail', 'Add more detail to the ' + (/```chart/.test(t) ? 'chart.' : 'diagram.')], ['Walk me through it', 'Walk me through it step by step.']);
  else if (hasCode) chips.push(['Explain the code', 'Explain this code step by step.'], ['Add comments', 'Add helpful comments to the code.']);
  else if (hasPE) chips.push(['Stronger', 'Make the effect stronger.'], ['Subtler', 'Make it subtler.'], ['Try another look', 'Try a completely different look.']);
  else if ((t.match(/^\s*([-*•]|\d+[.)])\s/gm) || []).length >= 3) chips.push(['Make a checklist', 'Turn this into a checklist I can tick off.'], ['Add timings', 'Add rough timings or dates to each step.']);
  if (!hasViz) chips.push(t.length > 1200 ? ['Shorter', 'Make that shorter: keep only the key points.'] : ['More detail', 'Go into more detail.']);
  if (!hasPE && !hasViz) chips.push(['Explain simply', 'Explain that more simply, like I am new to this.']);
  return `<div class="fu">${chips.slice(0, 4).map(([l, p, k]) => `<button type="button" class="fu-chip${k ? ' go' : ''}" data-act="fu" data-prompt="${esc(p)}">${k ? '▶ ' : ''}${esc(l)}</button>`).join('')}</div>`;
}
function botEl(m, isLast) {
  const el = document.createElement('div'); el.className = 'msg bot'; el.dataset.id = m.id;
  el.innerHTML = `<div class="ava" aria-hidden="true"><img src="/icon.svg" alt=""></div><div class="body"><div class="steps"></div><div class="content md"></div><div class="extra"></div><div class="foot"></div></div>`;
  paintBot(el, m, false, isLast);
  return el;
}
function paintSteps(el, m, live) {
  const steps = el.querySelector('.steps');
  let html = '';
  if (m.think && P.showThink) {
    const lbl = live && !m.text && !m.thinkDone ? 'Thinking…' : `Thought for ${m.thinkSecs || 1}s`;
    const open = steps.querySelector('.think')?.open ? ' open' : '';
    html += `<details class="step think${live && !m.thinkDone ? ' live' : ''}"${open}><summary><span>💭</span><span class="lbl">${lbl}</span><span class="chev">▶</span></summary><div class="inner">${esc(m.think)}</div></details>`;
  }
  for (const [k, t] of (m.tools || []).entries()) {
    const openAttr = steps.querySelector(`[data-tool="${k}"]`)?.open ? ' open' : '';
    if (t.status === 'fail') { html += `<details class="step fail" data-tool="${k}"><summary><span>⚠️</span><span class="lbl">Search failed: ${esc(t.reason || 'unknown error')}</span></summary></details>`; continue; }
    const running = t.status !== 'ok';
    const label = running ? `Searching${t.query ? ` “${esc(t.query)}”` : ''}…` : `Searched “${esc(t.query || 'the web')}” · ${t.sources.length} source${t.sources.length === 1 ? '' : 's'}`;
    html += `<details class="step${running ? ' live' : ''}" data-tool="${k}"${openAttr}><summary><span>🔍</span><span class="lbl">${label}</span>${running ? '' : '<span class="chev">▶</span>'}</summary>${running ? '' : `<div class="src-list">${t.sources.map(srcChip).join('')}</div>`}</details>`;
  }
  if (steps.dataset.sig === html) return; steps.dataset.sig = html;
  steps.innerHTML = html;
  const inner = steps.querySelector('.think .inner'); if (inner && live) inner.scrollTop = inner.scrollHeight;
}
const srcChip = s => `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" title="${esc(s.title || s.url)}"><span class="fav">${esc(domainOf(s.url)[0] || '•')}</span><span class="lbl">${esc(domainOf(s.url))}</span></a>`;
function paintBot(el, m, live, isLast) {
  paintSteps(el, m, live);
  const content = el.querySelector('.content'), extra = el.querySelector('.extra'), foot = el.querySelector('.foot');
  if (m.error) {
    content.innerHTML = m.text ? md(m.text) : '';
    extra.innerHTML = `<div class="err-card" role="alert"><span>⚠️</span><span>${esc(m.error)}</span>${isLast ? '<button type="button" data-act="retry">Retry</button>' : ''}</div>`;
  } else if (!m.text && live) {
    const stepLive = (m.think && !m.thinkDone && P.showThink) || (m.tools || []).some(t => t.status !== 'ok' && t.status !== 'fail');
    content.innerHTML = stepLive ? '' : '<span class="typing" aria-label="Alfred is typing"><i></i><i></i><i></i></span>';
    extra.innerHTML = '';
  } else {
    if (live) paintLive(content, m.shown ?? m.text);
    else { content.innerHTML = md(m.text); delete content.dataset.done; content.querySelectorAll('.pe-slot').forEach((slot, k) => mountPhotoEditor(slot, m, k)); content.querySelectorAll('.mem-slot').forEach((slot, k) => mountMemory(slot, m, k)); window.AlfredViz?.mount(content, { fix: isLast }); }
    const srcs = []; const seen = new Set();
    (m.tools || []).forEach(t => (t.sources || []).forEach(s => { const d = domainOf(s.url); if (!seen.has(d)) { seen.add(d); srcs.push(s); } }));
    extra.innerHTML = !live && srcs.length ? `<div class="src-list" style="padding:2px 0 0">${srcs.slice(0, 6).map(srcChip).join('')}</div>` : '';
  }
  if (live) { foot.innerHTML = ''; return; }
  const meta = [];
  if (m.meta) {
    if (m.meta.first) meta.push(`first word ${m.meta.first}s`);
    if (m.meta.secs) meta.push(`${m.meta.first ? 'done ' : ''}${m.meta.secs}s`);
    if (m.meta.tps) meta.push(`${Math.round(m.meta.tps)} tok/s`);
    if (m.meta.stopped) meta.push('stopped');
    else if (m.meta.finish === 'length') meta.push('hit length limit');
  }
  foot.innerHTML = `${m.text ? `<button class="act" data-act="copy" title="Copy">${ICON.copy}<span class="lbl">Copy</span></button>
    <div class="dd"><button class="act" data-act="dl" aria-haspopup="menu" title="Download">${ICON.down}<span class="lbl">Download</span></button></div>
    ${stripMemory(m.text).length > 1200 ? `<button class="act" data-act="panel" title="Open in side panel">${ICON.expand}<span class="lbl">Expand</span></button>` : ''}
    ${VOICE_ENABLED && 'speechSynthesis' in window ? `<button class="act" data-act="speak" title="Read aloud">${ICON.speak}<span class="lbl">${S.speaking === m.id ? 'Stop' : 'Listen'}</span></button>` : ''}
    ${navigator.share ? `<button class="act" data-act="share" title="Share">${ICON.share}<span class="lbl">Share</span></button>` : ''}` : ''}
    ${isLast ? `<button class="act" data-act="regen" title="Regenerate">${ICON.redo}<span class="lbl">Retry</span></button>` : ''}
    ${meta.length ? `<span class="meta">${meta.join(' · ')}</span>` : ''}
    ${isLast && m.text && !m.error ? followUps(m) : ''}`;
}
/* Streaming render: blocks that are complete (followed by a blank line, outside a code fence)
   are parsed once and appended with a soft fade; only the block being written is re-rendered. */
function splitSettled(t) {
  let i = t.lastIndexOf('\n\n');
  while (i > 0) {
    const fences = (t.slice(0, i).match(/^\s*(```|~~~)/gm) || []).length;
    if (fences % 2 === 0) return i + 2;
    i = t.lastIndexOf('\n\n', i - 1);
  }
  return 0;
}
function tidyTail(t) {
  // hold back a half-typed table row or fence line, and close dangling emphasis/code so raw markers never flash
  const lines = t.split('\n'); const last = lines[lines.length - 1];
  if (/^\s*\|/.test(last) || /^\s*(`{1,3}|~{1,3})\s*\w*$/.test(last) || /^\s*[-*+]\s*$/.test(last) || /^\s*#+\s*$/.test(last)) lines.pop();
  t = lines.join('\n');
  const inFence = ((t.match(/^\s*(```|~~~)/gm) || []).length) % 2 === 1;
  if (inFence) return t + '\n```';
  if (((t.match(/`/g) || []).length) % 2) t += '`';
  if (((t.match(/\*\*/g) || []).length) % 2) t += '**';
  t = t.replace(/\[[^\]]*$|\[[^\]]*\]\([^)]*$/, m => m.replace(/^\[|\]\(.*$/g, ''));
  return t;
}
function paintLive(content, text) {
  let settled = content.querySelector(':scope > .settled'), tail = content.querySelector(':scope > .tail');
  if (!settled) { content.innerHTML = '<div class="settled"></div><div class="tail"></div>'; settled = content.firstChild; tail = content.lastChild; content.dataset.done = '0'; }
  const cut = splitSettled(text), done = +content.dataset.done;
  if (cut > done) {
    const tmp = document.createElement('div'); tmp.innerHTML = md(text.slice(done, cut));
    for (const n of [...tmp.children]) { n.classList.add('fresh'); settled.appendChild(n); }
    content.dataset.done = String(cut);
    Haptic.tick();
  }
  const html = md(tidyTail(text.slice(Math.max(cut, done))));
  if (tail.dataset.html !== html) { tail.dataset.html = html; tail.innerHTML = html; tail.lastElementChild?.classList.add('cursor'); }
}
function docIcon(name) { const e = (name.split('.').pop() || '').toLowerCase(); return { pdf: '📕', docx: '📘', doc: '📘', pptx: '📙', ppt: '📙', csv: '📊' }[e] || '📄'; }

/* ---------------- scrolling ---------------- */
// Put the new question at the top of the view and give the reply room to grow under it,
// so the reader stays put while text streams in (no auto-scrolling).
function anchorTurn(botNode) {
  const userNode = botNode.previousElementSibling; if (!userNode) return;
  const room = scroller.clientHeight - userNode.offsetHeight - 40;
  botNode.classList.add('anchor'); botNode.style.minHeight = Math.max(0, room) + 'px';
  const top = userNode.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 12;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  scroller.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
}
const scroller = $('scroller');
function scrollBottom(force) { if (force || S.stick) scroller.scrollTop = scroller.scrollHeight; }
function updateToBottom() {
  const gap = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  S.stick = gap < 120;
  $('toBottom').hidden = S.stick || !curChat()?.messages.length;
  $('topbar').classList.toggle('scrolled', scroller.scrollTop > 4);
}
scroller.addEventListener('scroll', updateToBottom, { passive: true });
$('toBottom').addEventListener('click', () => { scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' }); });

/* ---------------- status / models ---------------- */
function setStatus(kind, text) { const s = $('status'); s.className = 'status ' + kind; $('statusTxt').textContent = text; }
async function loadModels() {
  setStatus('', 'Connecting…');
  try {
    const r = await api('/api/models');
    const d = await r.json();
    if (!r.ok) throw Object.assign(new Error(d.error || 'HTTP ' + r.status), { offline: !!d.offline });
    S.models = (d.data || []).map(m => m.id);
    if (!S.models.length) throw new Error('No model is loaded on the PC right now.');
    if (!S.models.includes(P.model)) { P.model = S.models[0]; saveP('model'); }
    $('model').innerHTML = S.models.map(id => `<option ${id === P.model ? 'selected' : ''}>${esc(id)}</option>`).join('');
    $('modelField').hidden = S.models.length < 2;
    setStatus('ok', shortModel(P.model));
    $('status').title = `Connected · ${P.model}`;
    if (S.asleep) wakeUp();
    return true;
  } catch (e) {
    if (e.offline) { goAsleep(); return false; }
    setStatus('bad', 'Offline');
    $('status').title = e.message + ' (click to retry)';
    if (e.message !== 'Signed out') toast(/reach|PC|fetch/i.test(e.message) ? 'Alfred is offline: the home PC may be asleep. Try again later.' : e.message, 'err', 5000);
    return false;
  }
}
$('status').addEventListener('click', () => { if (!S.controller) loadModels(); });

/* ---------------- prompts ---------------- */
function nowString() {
  const d = new Date(), tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return d.toLocaleString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) + ` (${tz})`;
}
// Questions about anything that changes get a web search automatically, even with Web off.
const FRESH_RE = new RegExp([
  String.raw`\b(this|current|coming|next|last) (season|year|week|month|weekend|quarter|term|election)\b`,
  String.raw`\b(today|tonight|tomorrow|yesterday|right now|nowadays|these days|currently|at the moment|so far)\b`,
  String.raw`\b(latest|recent|recently|newest|upcoming|breaking|news|headlines|announced|just released)\b`,
  String.raw`\b(price of|prices of|how much (is|does|are)|stock price|share price|exchange rate|weather|forecast|scores?|standings|league table|points table|fixtures?|(match|game|election|exam|race) results?|results of|who won|winner of|rankings?|transfers?|squad|roster|lineup|playing xi)\b`,
  String.raw`\b(ceo|president|prime minister|chief minister|coach|manager|captain|owner|chairman)\b`,
  String.raw`\b(still|anymore|any more|is .{1,40} (alive|open|available|playing|retired))\b`,
  String.raw`\b(20(2[5-9]|3\d))\b`,
].join('|'), 'i');
const needsWeb = text => !!text && FRESH_RE.test(text);

function memoryPrompt() {
  if (!P.memory) return '';
  const facts = (S.memory || []).map(f => `- [${f.id}] ${f.text}`).join('\n');
  return `\n\nMemory: you remember things about this user across chats. What you know so far:\n${facts || '(nothing yet)'}\nUse it naturally when it's relevant to what they ask; don't recite it or mention having memory unless asked.\nWhen the user tells you something lasting about themselves (name, family, where they live, work, preferences, likes and dislikes, routines, goals, plans) or asks you to remember something (always honour an explicit "remember…" request), end your reply with a fenced code block whose language is memory, containing JSON like {"remember": ["Lives in the Bay Area"], "forget": ["m3"]}. Write each fact as one short line about the user, in the third person. Use forget with a fact's id when they ask you to forget it or it's no longer true (and remember the new version). Never save passwords, account or ID numbers. Don't save things from the current task, topics they only asked about, or guesses. If nothing new is worth saving, add no block. Never mention the block; the app shows the user a small note.`;
}
function stripMemory(t) { return String(t || '').replace(/\n*```memory[\s\S]*?(```|$)\s*/g, '\n').trim(); }

function systemPrompt(web) {
  const base = (P.system || '').trim();
  let s = `You are Alfred, a friendly, helpful assistant. Format answers with Markdown: short paragraphs, headings and bullet lists where they help, tables for comparisons, fenced code blocks for code.${base ? `\n\nThe user's instructions: ${base}` : ''}\n\nCurrent date and time: ${nowString()}. Treat this as the real present moment, not a hypothetical future date.

Your training data ends around 2025, so it is out of date for anything that changes: who plays for or runs something, scores, standings, prices, releases, news, laws, rankings and anyone's current role. When the tavily_search tool is available, search before answering such questions. When it isn't, answer from what you know but say plainly that it is as of your training data (around 2025) and may have changed, and suggest turning on Web. Never present remembered facts as current, and never invent recent events, stats or quotes.

Photo editing: you can't output images, but this app edits the user's photos for you. When asked to edit, adjust, filter, restyle, crop, rotate or fix a photo, reply with one or two sentences about the look, then a fenced code block whose language is photo-edit, containing JSON with any of these keys: exposure, contrast, highlights, shadows, saturation, warmth, tint (each -100 to 100; saturation -100 = black and white; warmth + is warmer; tint + is magenta), fade, sepia, vignette, grain, sharpen (each 0 to 100), rotate (90, 180 or 270), flip ("h" or "v"), crop ("1:1", "4:5", "3:4", "4:3", "3:2", "16:9" or "9:16"), image (which photo in this chat, 1 = first; omit for the latest). Use moderate values, usually within ±40. Example:
\`\`\`photo-edit
{"exposure": 10, "contrast": 25, "saturation": -100, "vignette": 35, "grain": 20}
\`\`\`
The app shows a preview, sliders and a download button. Never offer LUTs, presets, code or app instructions instead. You can't add, remove or replace things in a photo (objects, people, backgrounds, text); say so briefly and offer what you can do. If no photo has been shared yet, ask for one.

Diagrams and charts: this app draws them for you from code blocks. When the user asks for a flowchart, diagram, process, decision tree, timeline, mind map, org chart or sequence, or when a picture would clearly explain a process better than words, include a fenced code block whose language is mermaid with valid Mermaid syntax. Keep diagrams small (about 12 nodes or fewer) with short labels. Put any label containing punctuation or spaces-with-symbols in double quotes, like A["Wake up (7am)"] --> B{"Coffee?"}. Prefer flowchart TD (top to bottom, best on phones; use LR only for 4 or fewer steps), sequenceDiagram, timeline, mindmap or pie. Example:
\`\`\`mermaid
flowchart LR
  A["Idea"] --> B{"Worth it?"}
  B -->|Yes| C["Build it"]
  B -->|No| D["Drop it"]
\`\`\`
When the user asks for a chart or graph of numbers, include a fenced code block whose language is chart, containing JSON: {"type": "bar", "title": "…", "labels": ["…"], "series": [{"name": "…", "data": [1, 2]}], "x": "x-axis label", "y": "y-axis label"}. type is one of bar, hbar, line, area, pie, doughnut; each series has one number per label; add "stacked": true for stacked bars. Only chart real numbers from the conversation, the user's files or search results, never made-up data; if you don't have the numbers, say so or search. Add a sentence or two around the diagram or chart about what it shows. Never tell the user to paste the code into another tool or website: the app draws it right here.`;
  if (web) s += `\nYou can search the web with tavily_search. Use it for anything current (news, weather, prices, scores, deals, recent events). Trust results that match today's date and ignore older ones. Give exact figures and times from the best source and name the source. When you call tavily_search, pass max_results: 3 and search_depth: "basic" unless the question truly needs more, and search once unless the first results are clearly not enough.`;
  s += memoryPrompt();
  return s;
}

/* ---------------- attachments ---------------- */
const DOC_EXT = ['pdf', 'docx', 'pptx', 'txt', 'md', 'csv', 'doc', 'ppt'];
const extOf = n => { const i = n.lastIndexOf('.'); return i >= 0 ? n.slice(i + 1).toLowerCase() : ''; };
function drawScaled(src, w, h, max, q = 0.85) {
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
const loadImage = url => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("Can't open this image format")); im.src = url; });
async function processImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await loadImage(url);
    return { file, items: [drawScaled(im, im.naturalWidth, im.naturalHeight, MAX_IMG)], thumb: drawScaled(im, im.naturalWidth, im.naturalHeight, THUMB, 0.7) };
  } finally { URL.revokeObjectURL(url); }
}
const fmtT = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const once = (el, ev) => new Promise((res, rej) => { el.addEventListener(ev, res, { once: true }); el.addEventListener('error', () => rej(new Error("This video format isn't supported here (try MP4)")), { once: true }); });
async function processVideo(file, n, onProgress) {
  const url = URL.createObjectURL(file), v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await once(v, 'loadeddata');
    const dur = v.duration;
    if (!isFinite(dur) || dur <= 0 || !v.videoWidth) throw new Error("Couldn't read this video");
    const items = [], stamps = []; let thumb = '';
    for (let i = 0; i < n; i++) {
      const t = Math.min(dur - 0.05, dur * (i + 0.5) / n);
      v.currentTime = t; await once(v, 'seeked');
      items.push(drawScaled(v, v.videoWidth, v.videoHeight, MAX_FRAME)); stamps.push(fmtT(t));
      if (!i) thumb = drawScaled(v, v.videoWidth, v.videoHeight, THUMB, 0.7);
      onProgress(i + 1, n);
    }
    return { items, thumb, frames: n, note: `Video "${file.name}" (${fmtT(dur)} long): ${n} frames in order, taken at ${stamps.join(', ')}.` };
  } finally { URL.revokeObjectURL(url); }
}
async function processDoc(file) {
  if (file.size > MAX_BODY) throw new Error(`Too large (${(file.size / 1048576).toFixed(1)} MB, max ~4 MB)`);
  const r = await api('/api/extract?name=' + encodeURIComponent(file.name), { method: 'POST', body: file });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Could not read file');
  const tokens = Math.round(j.text.length / 4);
  let sub = j.count ? `${j.count} ${j.unit}` : (j.chars < 1000 ? `${j.chars} chars` : `${Math.round(j.chars / 1000)}k chars`);
  sub += ` · ~${tokens >= 1000 ? (tokens / 1000).toFixed(1) + 'k' : tokens} tokens`;
  if (j.truncated) sub += ' · trimmed';
  return { items: [], text: j.text, sub, truncated: j.truncated };
}
function renderTray() {
  $('tray').innerHTML = S.attachments.map(a => {
    const x = `<button type="button" class="x" data-rm="${a.id}" aria-label="Remove ${esc(a.name)}">✕</button>`;
    if (a.kind === 'doc') return `<div class="att doc ${a.error ? 'bad' : ''}" title="${esc(a.name)}"><span class="ic">${docIcon(a.name)}</span><div style="min-width:0"><div class="nm">${esc(a.name)}</div>${a.ready ? `<div class="sub">${esc(a.sub)}</div>` : a.error ? `<div class="sub">${esc(a.error)}</div>` : '<div class="prog sub">Reading…</div>'}</div>${x}</div>`;
    return `<div class="att ${a.error ? 'bad' : ''}" title="${esc(a.error || a.name)}">${a.thumb ? `<img src="${a.thumb}" alt="">` : ''}
      ${a.kind === 'video' && a.ready ? `<span class="tag">🎬 ${a.frames}</span>` : ''}
      ${!a.ready && !a.error ? `<div class="prog">${a.progress ? esc(a.progress) : '<div class="spin"></div>'}</div>` : ''}
      ${a.error ? `<div class="prog" style="color:var(--danger)">⚠️</div>` : ''}${x}</div>`;
  }).join('');
  updateSend();
}
async function addFiles(files) {
  for (const f of files) {
    const kind = DOC_EXT.includes(extOf(f.name)) ? 'doc' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('image/') ? 'image' : null;
    if (!kind) { toast(`Can't attach ${f.name}: unsupported type`, 'err'); continue; }
    const a = { id: S.nextAttId++, kind, name: f.name, ready: false };
    S.attachments.push(a); renderTray();
    try {
      const r = kind === 'doc' ? await processDoc(f) : kind === 'image' ? await processImage(f)
        : await processVideo(f, P.frames, (i, n) => { a.progress = `${i}/${n}`; renderTray(); });
      Object.assign(a, r, { ready: true });
    } catch (err) { a.error = err.message; toast(`${f.name}: ${err.message}`, 'err', 4500); }
    renderTray();
  }
}
$('tray').addEventListener('click', e => {
  const id = e.target.closest('[data-rm]')?.dataset.rm; if (!id) return;
  S.attachments = S.attachments.filter(a => String(a.id) !== id); renderTray();
});
$('attachBtn').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => { addFiles([...$('file').files]); $('file').value = ''; });
$('input').addEventListener('paste', e => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); addFiles(files); }
});
let dragDepth = 0;
window.addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { dragDepth++; $('drop').hidden = false; } });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop').hidden = true; } });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => { e.preventDefault(); dragDepth = 0; $('drop').hidden = true; if (e.dataTransfer?.files?.length) addFiles([...e.dataTransfer.files]); });

/* ---------------- composer ---------------- */
const input = $('input');
function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, innerHeight * 0.4) + 'px'; }
function updateSend() {
  const b = $('send');
  if (S.controller) { b.disabled = false; b.classList.add('stop'); b.innerHTML = ICON.stop; b.setAttribute('aria-label', 'Stop'); return; }
  b.classList.remove('stop'); b.innerHTML = ICON.send; b.setAttribute('aria-label', 'Send');
  const busy = S.attachments.some(a => !a.ready && !a.error);
  b.disabled = busy || (!input.value.trim() && !S.attachments.some(a => a.ready));
  b.title = busy ? 'Waiting for attachments…' : '';
}
input.addEventListener('input', () => { autosize(); updateSend(); clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 300); slashUpdate(); });
input.addEventListener('keydown', e => {
  if (slashKey(e)) return;
  if (e.key === 'Enter' && !e.isComposing && ((P.enterSend && !e.shiftKey) || e.metaKey || e.ctrlKey)) { e.preventDefault(); $('form').requestSubmit(); }
  if (e.key === 'Escape' && S.controller) stopGen();
});
function setWeb(on) { P.web = on; saveP('web'); const c = $('webChip'); c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); }
$('webChip').addEventListener('click', () => { setWeb(!P.web); toast(P.web ? '🌐 Always search the web' : '🌐 Auto: searches when a question needs current info', '', 2200); });
function setThink(on) { P.think = on; saveP('think'); const c = $('thinkChip'); c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); }
$('thinkChip').addEventListener('click', () => { setThink(!P.think); toast(P.think ? '💡 Think mode: slower, more careful answers' : '⚡ Quick mode: fast answers', '', 1800); });
$('form').addEventListener('submit', e => {
  e.preventDefault();
  if (S.controller) { stopGen(); return; }
  const text = input.value.trim();
  if (S.attachments.some(a => !a.ready && !a.error)) { toast('Still preparing attachments…'); return; }
  const atts = S.attachments.filter(a => a.ready);
  if (!text && !atts.length) return;
  S.attachments = []; renderTray();
  if (!V.on) stopVoice();
  input.value = ''; autosize(); updateSend(); clearTimeout(draftTimer);
  try { localStorage.removeItem('jeeves:' + draftKey(S.chatId)); } catch {}
  send(text, atts);
});
$('sugg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.web) setWeb(true);
  input.value = b.dataset.p; autosize(); updateSend();
  input.focus(); input.setSelectionRange(input.value.length, input.value.length);
  if (b.dataset.attach) $('file').click();
});

/* ---------------- sending ---------------- */
function buildInput(text, atts) {
  if (!atts.length) return text;
  const notes = []; let imgN = 0;
  const docs = atts.filter(a => a.kind === 'doc');
  atts.forEach(a => { if (a.kind === 'video') notes.push(a.note); else if (a.kind === 'image') imgN++; });
  if (imgN) notes.unshift(`${imgN} photo${imgN > 1 ? 's' : ''} attached.`);
  let prompt = text || (docs.length === atts.length ? `Summarize the attached document${docs.length > 1 ? 's' : ''}.` : 'Describe what you see.');
  if (notes.length) prompt += '\n\n[Attachments: ' + notes.join(' ') + ']';
  docs.forEach(d => { prompt += `\n\n===== Attached document: ${d.name} (${d.sub}) =====\n${d.text}${d.truncated ? '\n[... document trimmed to fit ...]' : ''}\n===== End of ${d.name} =====`; });
  const parts = [{ type: 'text', content: prompt }];
  atts.forEach(a => (a.items || []).forEach(u => parts.push({ type: 'image', data_url: u })));
  return parts.length === 1 ? prompt : parts;
}
function send(text, atts) {
  const c = ensureChat();
  if (!c.messages.length) c.title = (text || atts[0]?.name || 'New chat').replace(/\s+/g, ' ').slice(0, 60);
  const um = { id: uid(), role: 'user', text, ts: Date.now(), ctxBefore: c.prevId };
  let pk = 0;
  um.atts = atts.map(a => {
    const o = { kind: a.kind, name: a.name, thumb: a.thumb, sub: a.sub, frames: a.frames };
    if (a.kind === 'image' && a.file) { o.pid = `${um.id}:${pk++}`; PDB.put(o.pid, a.file); }   // full-quality original for photo edits
    return o;
  });
  const payload = buildInput(text, atts);
  const web = P.web || needsWeb(text);
  S.inputs.set(um.id, { payload, web });
  if (S.asleep) { um.queued = true; S.queued.set(um.id, { payload, web }); }
  c.messages.push(um); c.updated = Date.now();
  $('welcome').hidden = true; $('title').textContent = c.title;
  const prevBot = $('thread').querySelector('.msg.bot:last-child');
  if (prevBot) { const m = c.messages.find(x => x.id === prevBot.dataset.id); if (m) paintBot(prevBot, m, false, false); }
  $('thread').querySelectorAll('.msg.bot.anchor').forEach(n => { n.classList.remove('anchor'); n.style.minHeight = ''; });
  $('thread').appendChild(userEl(um));
  renderChatList(); saveChats();
  if (um.queued) { toast('Saved. It will send by itself when Alfred wakes up.', '', 3500); updateToBottom(); return; }
  runTurn(c, um, payload, web);
}
async function runTurn(c, um, payload, web, isRetryFresh = false) {
  const bm = { id: uid(), role: 'bot', text: '', think: '', tools: [], ts: Date.now() };
  c.messages.push(bm);
  const el = botEl(bm, true); $('thread').appendChild(el); paintBot(el, bm, true, true);
  anchorTurn(el); setStatus('busy', P.think ? 'Thinking…' : 'Replying…');

  const ctx = isRetryFresh ? null : um.ctxBefore;
  let input = payload;
  if (ctx) { const stamp = `[Current date and time: ${nowString()}]\n`; input = typeof input === 'string' ? stamp + input : [{ ...input[0], content: stamp + input[0].content }, ...input.slice(1)]; }
  const body = { model: P.model || S.models[0], input, stream: true, web, temperature: +P.temp, max_output_tokens: Math.min(+P.maxTokens || 4096, S.maxOut) };
  if (!ctx) body.system_prompt = systemPrompt(web);
  if (!S.noReasonCtl) body.reasoning = P.think ? 'on' : 'off';
  if (ctx) body.previous_response_id = ctx;
  const json = JSON.stringify(body);
  if (json.length > MAX_BODY) {
    bm.error = `This message is ${(json.length / 1048576).toFixed(1)} MB with attachments; the limit is about 4.3 MB. Remove a photo, use fewer video frames, or a smaller document.`;
    paintBot(el, bm, false, true); finish(c); return;
  }

  let queued = false;
  S.controller = new AbortController(); updateSend();
  const t0 = performance.now(); let thinkStart = 0, raf = 0, cur = null, firstAt = 0, wordAt = 0;
  bm.shown = ''; let shownF = 0, last = 0, drained = null;
  const tick = now => {
    raf = 0; const dt = last ? Math.min(64, now - last) : 16; last = now;
    const backlog = bm.text.length - shownF;
    if (backlog > 0) {
      // ~45 chars/s minimum, speeding up smoothly when we fall behind so we never lag far
      shownF = Math.min(bm.text.length, shownF + Math.max(0.045 * dt, backlog * 0.12 * dt / 16));
      let n = Math.floor(shownF);
      const sp = bm.text.lastIndexOf(' ', n); if (n < bm.text.length && sp > n - 12 && sp > bm.shown.length) n = sp; // end on a word
      bm.shown = bm.text.slice(0, n);
    }
    paintBot(el, bm, true, true); updateToBottom();
    if (bm.shown.length < bm.text.length) raf = requestAnimationFrame(tick); else { last = 0; if (drained) { drained(); drained = null; } }
  };
  const repaint = () => { if (!raf) raf = requestAnimationFrame(tick); };
  const drain = () => bm.shown.length >= bm.text.length ? null : new Promise(r => { drained = r; repaint(); setTimeout(r, 1500); });
  try {
    const r = await api('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json, signal: S.controller.signal });
    if (!r.ok) {
      let msg = await r.text(), off = false; try { const j = JSON.parse(msg); msg = j.error || msg; off = !!j.offline; } catch {}
      if (off) throw Object.assign(new Error(msg), { offline: true });
      if (body.reasoning && /reasoning/i.test(msg)) { // this model can't switch thinking on/off: stop sending it
        S.noReasonCtl = true; c.messages = c.messages.filter(m => m !== bm); el.remove(); S.controller = null;
        return runTurn(c, um, payload, web, isRetryFresh);
      }
      if (ctx && /previous|response.*(not|unknown|found)|no such response/i.test(msg)) {
        c.messages = c.messages.filter(m => m !== bm); el.remove(); S.controller = null;
        toast('Earlier context expired, so continuing fresh', '', 3500);
        return runTurn(c, um, payload, web, true);
      }
      throw new Error(msg || 'HTTP ' + r.status);
    }
    const reader = r.body.getReader(), dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        let ev; try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; }
        switch (ev.type) {
          case 'model_load.start': setStatus('busy', 'Loading model…'); break;
          case 'model_load.progress': setStatus('busy', `Loading ${Math.round((ev.progress || 0) * 100)}%`); break;
          case 'reasoning.start': thinkStart = performance.now(); setStatus('busy', 'Thinking…'); break;
          case 'reasoning.delta': if (!firstAt) firstAt = performance.now(); if (!thinkStart) thinkStart = performance.now(); bm.think += ev.content || ''; Haptic.tick(); repaint(); break;
          case 'reasoning.end': bm.thinkDone = true; bm.thinkSecs = Math.max(1, Math.round((performance.now() - thinkStart) / 1000)); repaint(); break;
          case 'tool_call.start': if (bm.think && !bm.thinkDone) { bm.thinkDone = true; bm.thinkSecs = Math.max(1, Math.round((performance.now() - thinkStart) / 1000)); }
            cur = { query: '', sources: [], status: 'running' }; bm.tools.push(cur); setStatus('busy', 'Searching…'); repaint(); break;
          case 'tool_call.arguments': if (!cur) { cur = { query: '', sources: [], status: 'running' }; bm.tools.push(cur); } cur.query = queryOf(ev.arguments); repaint(); break;
          case 'tool_call.success':
            if (!cur) { cur = { sources: [] }; bm.tools.push(cur); }
            cur.query = cur.query || queryOf(ev.arguments); cur.sources = parseSources(ev.output); cur.status = 'ok'; cur = null;
            thinkStart = performance.now(); bm.thinkDone = false; setStatus('busy', 'Reading results…'); repaint(); break;
          case 'tool_call.failure':
            if (!cur) { cur = {}; bm.tools.push(cur); } cur.status = 'fail'; cur.reason = ev.reason; cur = null; repaint(); break;
          case 'message.start': if (bm.think && !bm.thinkDone) { bm.thinkDone = true; bm.thinkSecs = Math.max(1, Math.round((performance.now() - thinkStart) / 1000)); } setStatus('busy', 'Writing…'); break;
          case 'message.delta': if (!wordAt) { wordAt = performance.now(); Haptic.light(); } if (!firstAt) firstAt = wordAt; bm.text += ev.content || ''; repaint(); break;
          case 'error': throw new Error(ev.error?.message || 'Something went wrong');
          case 'chat.end': {
            const res = ev.result || {};
            if (res.response_id) c.prevId = res.response_id;
            bm.meta = { tps: res.stats?.tokens_per_second };
            const out = (res.output || []).filter(o => o.type === 'message').pop();
            if (out && out.finish_reason) bm.meta.finish = out.finish_reason;
            break;
          }
        }
      }
    }
    const d = drain(); if (d) await d;
    // Safety net: "remember …" always gets saved, even if the model forgot to add a memory block.
    if (P.memory && bm.text && !/```memory/.test(bm.text)) {
      const ask = String(um.text || '').match(/^\s*(?:hey\s+alfred[,\s]*)?(?:please\s+|pls\s+|can you\s+|could you\s+)?(?:remember|don'?t forget|do not forget|keep in mind|note down|make a note)\b(?:\s+(?:that|this|:))?[\s,:-]*(.+)$/is);
      const fact = ask && ask[1].replace(/[?.!\s]+$/, '').trim();
      if (fact && fact.length > 2 && fact.length <= 300 && !/\b(password|passcode|pin|cvv|ssn|social security)\b|\b\d{12,}\b/i.test(fact)) {
        bm.text += '\n\n```memory\n' + JSON.stringify({ remember: [fact[0].toUpperCase() + fact.slice(1)] }) + '\n```';
      }
    }
    if (!bm.text && !bm.error) bm.error = 'No answer came back. Try again, or raise "Max reply length" in Settings.';
  } catch (e) {
    if (e.offline) queued = true;
    else if (e.name === 'AbortError') { bm.meta = { ...(bm.meta || {}), stopped: true }; if (!bm.text) bm.text = '_Stopped._'; }
    else if (e.message !== 'Signed out') bm.error = /fetch|network/i.test(e.message) ? 'Connection lost. Check your internet and try again.' : e.message;
  }
  if (raf) cancelAnimationFrame(raf);
  if (queued) {   // PC asleep: keep the question and send it when Alfred wakes
    c.messages = c.messages.filter(m => m !== bm); el.remove();
    um.queued = true; S.queued.set(um.id, { payload, web }); refreshUserEl(um);
    finish(c); goAsleep(true); return;
  }
  delete bm.shown;
  bm.thinkDone = true; if (bm.think && !bm.thinkSecs) bm.thinkSecs = Math.max(1, Math.round((performance.now() - thinkStart) / 1000));
  bm.meta = { ...(bm.meta || {}), secs: ((performance.now() - t0) / 1000).toFixed(1) };
  if (wordAt) bm.meta.first = ((wordAt - t0) / 1000).toFixed(1);
  bm.tools = bm.tools.filter(t => t.status === 'ok' || t.status === 'fail');
  paintBot(el, bm, false, true);
  if (bm.error) Haptic.error(); else if (bm.meta?.stopped) Haptic.light(); else Haptic.done();
  finish(c);
  notifyDone(c, bm);
  voiceAfterReply(bm);
}
function finish(c) {
  S.controller = null; updateSend(); c.updated = Date.now(); saveChats(); renderChatList();
  setStatus(S.models.length ? 'ok' : 'bad', S.models.length ? shortModel(P.model) : 'Offline');
  updateToBottom();
}
function stopGen() { if (S.controller) S.controller.abort(); }
function parseSources(output) {
  try {
    let o = typeof output === 'string' ? JSON.parse(output) : output;
    if (Array.isArray(o)) o = o.map(x => x?.text || '').join('');
    if (typeof o === 'string') o = JSON.parse(o);
    return (o.results || []).filter(r => r.url).map(r => ({ title: r.title || r.url, url: r.url }));
  } catch { return []; }
}
function queryOf(args) { if (!args) return ''; if (typeof args === 'string') { try { args = JSON.parse(args); } catch { return args; } } return args.query || ''; }

/* ---------------- message actions ---------------- */
$('thread').addEventListener('click', async e => {
  const img = e.target.closest('.u-atts img'); if (img) { lightbox(img.src); return; }
  const cc = e.target.closest('.copy-code'); if (cc) { copyText(cc.closest('.code').querySelector('code').textContent, cc); return; }
  const oc = e.target.closest('.open-code'); if (oc) { const box = oc.closest('.code'); openPanel({ title: box.querySelector('.bar span').textContent, code: box.querySelector('code').textContent, lang: box.querySelector('.bar span').textContent }); return; }
  const btn = e.target.closest('[data-act]'); if (!btn) return;
  const msgEl = btn.closest('.msg'), c = curChat(); if (!c || !msgEl) return;
  const idx = c.messages.findIndex(m => m.id === msgEl.dataset.id), m = c.messages[idx];
  if (!m) return;
  switch (btn.dataset.act) {
    case 'copy': copyText(stripMemory(m.text), btn); break;
    case 'copy-user': copyText(m.text || '', null); break;
    case 'speak': speak(m, btn); break;
    case 'panel': openPanel({ title: c.title, md: stripMemory(m.text) }); break;
    case 'share': {
      const text = plainText(m.text);
      try { await navigator.share({ title: c.title, text }); } catch (err) { if (err.name !== 'AbortError') copyText(text, null); }
      break;
    }
    case 'sendnow': if (S.asleep) { toast('Alfred is still asleep. Try again when the banner is gone.'); break; } sendQueuedIn(c, true); break;
    case 'unqueue': {
      c.messages.splice(idx, 1); S.queued.delete(m.id); msgEl.remove();
      if (!input.value.trim() && m.text) { input.value = m.text; autosize(); updateSend(); saveDraft(); }
      c.updated = Date.now(); saveChats(); if (!c.messages.length) renderThread(); renderChatList(); break;
    }
    case 'fu': {
      if (S.controller) return;
      if (input.value.trim() || S.attachments.length) { toast('Send or clear what you\'re typing first'); return; }
      send(btn.dataset.prompt, []); break;
    }
    case 'dl': toggleDl(btn, m); break;
    case 'retry': case 'regen': regenerate(c, idx); break;
    case 'edit': editUser(c, idx); break;
  }
});
function regenerate(c, botIdx) {
  if (S.controller) return;
  const um = c.messages[botIdx - 1]; if (!um || um.role !== 'user') return;
  let saved = S.inputs.get(um.id);
  if (!saved) {
    if (um.atts?.length) { toast('Attachments from earlier sessions can’t be re-sent. Attach them again.', 'err', 4500); return; }
    saved = { payload: um.text, web: P.web || needsWeb(um.text) };
  }
  c.messages.splice(botIdx); c.prevId = um.ctxBefore;
  [...$('thread').children].slice(botIdx).forEach(x => x.remove());
  runTurn(c, um, saved.payload, saved.web);
}
function editUser(c, idx) {
  if (S.controller) return;
  const um = c.messages[idx];
  if (idx !== c.messages.length - 2 && idx !== c.messages.length - 1) { input.value = um.text; autosize(); updateSend(); input.focus(); toast('Copied into the message box'); return; }
  c.messages.splice(idx); c.prevId = um.ctxBefore;
  renderThread(); saveChats();
  input.value = um.text; autosize(); updateSend(); input.focus();
  if (um.atts?.length) toast('Re-attach files if you still need them', '', 3000);
}

/* ---------------- downloads ---------------- */
let openDd = null;
function closeDd() { if (openDd) { openDd.remove(); openDd = null; } }
function toggleDl(btn, m) {
  const wasMine = openDd && openDd.parentElement === btn.parentElement;
  closeDd(); if (wasMine) return;
  const menu = document.createElement('div'); menu.className = 'dd-menu'; menu.setAttribute('role', 'menu');
  menu.innerHTML = `<button data-f="pdf">📕 PDF <small>print-ready</small></button><button data-f="docx">📘 Word <small>.docx</small></button><button data-f="md">📝 Markdown <small>.md</small></button>`;
  btn.parentElement.appendChild(menu); openDd = menu;
  if (btn.getBoundingClientRect().top < 220) menu.classList.add('down');
  menu.addEventListener('click', ev => {
    const f = ev.target.closest('[data-f]')?.dataset.f; if (!f) return;
    closeDd(); const text = trimChatter(stripMemory(m.text));
    if (f === 'pdf') exportPdf(text); else if (f === 'docx') exportDocx(text); else { download(new Blob([text + '\n'], { type: 'text/markdown' }), docName(text) + '.md'); toast('Markdown downloaded', 'ok', 1800); }
  });
}
document.addEventListener('click', e => { if (openDd && !e.target.closest('.dd')) closeDd(); if (!e.target.closest('.sb-foot')) $('meMenu').hidden = true; });
const CHATTER_END = /^(let me know|feel free|i hope|hope this|would you like|if you('d| would| want| need| have)|happy to|good luck|these (changes|edits)|i('ve| have) (made|kept|updated|formatted)|note:)/i;
function trimChatter(text) {
  let lines = text.replace(/\r\n/g, '\n').split('\n');
  const h = lines.findIndex(l => /^#{1,6}\s/.test(l.trim()));
  if (h > 0) { const pre = lines.slice(0, h).join('\n').trim(); if (pre.length < 240 && !/^\s*([-*+|]|\d+[.)])\s/m.test(pre)) lines = lines.slice(h); }
  const paras = lines.join('\n').trim().split(/\n\s*\n/);
  while (paras.length > 1) { const last = paras[paras.length - 1].trim(); if (/^(-{3,}|\*{3,})$/.test(last) || (last.length < 400 && CHATTER_END.test(last.replace(/^[*_>\s]+/, '')))) paras.pop(); else break; }
  return paras.join('\n\n').trim();
}
function docName(text) {
  const h = text.match(/^#{1,6}\s+(.+)$/m);
  const base = (h ? h[1] : 'Alfred ' + new Date().toISOString().slice(0, 10)).replace(/[*_`#]/g, '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim();
  return base.replace(/[\\/:*?"<>|]+/g, '').slice(0, 80) || 'Alfred reply';
}
function download(blob, filename) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function exportDocx(text) {
  const t = setTimeout(() => toast('Building Word file…', '', 1500), 300);
  try {
    const r = await api('/api/export-docx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ markdown: text }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'HTTP ' + r.status);
    download(await r.blob(), docName(text) + '.docx'); clearTimeout(t); toast('Word file downloaded', 'ok', 1800);
  } catch (e) { clearTimeout(t); toast('Word export failed: ' + e.message, 'err'); }
}
function printHtml(text) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(docName(text))}</title><style>
    @page { size: letter; margin: 0.6in 0.7in; }
    body { font: 10.5pt/1.5 -apple-system, "Helvetica Neue", Calibri, Arial, sans-serif; color: #111; max-width: 7.2in; margin: 24px auto; padding: 0 16px; }
    h1 { font-size: 20pt; margin: 0 0 4pt; } h2 { font-size: 13pt; color: #1f3a5f; border-bottom: 1px solid #c9ced6; padding-bottom: 2pt; margin: 14pt 0 5pt; }
    h3 { font-size: 11pt; margin: 10pt 0 3pt; } h4 { font-size: 10.5pt; margin: 8pt 0 2pt; } p { margin: 3pt 0 6pt; }
    ul, ol { margin: 2pt 0 6pt; padding-left: 18pt; } li { margin: 1.5pt 0; } li.task { list-style: none; margin-left: -14pt; }
    hr { border: 0; border-top: 1px solid #c9ced6; margin: 8pt 0; } blockquote { margin: 6pt 0; padding: 2pt 10pt; border-left: 3px solid #c9ced6; color: #444; }
    table { border-collapse: collapse; width: 100%; margin: 6pt 0; font-size: 10pt; } th, td { border: 1px solid #c9ced6; padding: 3pt 6pt; text-align: left; vertical-align: top; } th { background: #f1f3f6; }
    a { color: #1f3a5f; } code { font-family: Menlo, Consolas, monospace; font-size: 9.5pt; background: #f3f4f6; padding: 0 3px; border-radius: 3px; }
    .code { border: 1px solid #e3e5e8; border-radius: 6px; margin: 6pt 0; } .code .bar { display: none; } pre { margin: 0; padding: 6pt 8pt; white-space: pre-wrap; background: #f6f7f9; }
    .table-wrap { overflow: visible; } h1, h2, h3, h4 { break-after: avoid; } li, tr, .code { break-inside: avoid; }
    .tip { position: sticky; top: 0; background: #fffbe6; border: 1px solid #f0d78c; padding: 10px 12px; border-radius: 8px; margin-bottom: 18px; font-size: 13px; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
    .tip button { font: inherit; padding: 6px 14px; border-radius: 6px; border: 0; background: #111; color: #fff; cursor: pointer; }
    @media print { .tip { display: none; } body { margin: 0; max-width: none; padding: 0; } }
  </style></head><body><div class="tip"><button onclick="print()">Save as PDF</button><span>Choose <b>Save as PDF</b> as the destination. Turn off <b>Headers and footers</b> for a clean page.</span></div>${md(text)}
  <script>addEventListener('load', () => setTimeout(() => print(), 350));<\/script></body></html>`;
}
function exportPdf(text) {
  const html = printHtml(text);
  const w = window.open('', '_blank');
  if (w) { w.document.open(); w.document.write(html); w.document.close(); return; }
  // Pop-up blocked: print from a hidden frame instead.
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  f.contentDocument.open(); f.contentDocument.write(html.replace(/<script>[\s\S]*?<\/script>/, '')); f.contentDocument.close();
  setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { toast('Allow pop-ups to export PDF', 'err'); } setTimeout(() => f.remove(), 60000); }, 400);
}

/* ---------------- lightbox ---------------- */
function lightbox(src) {
  const d = document.createElement('div'); d.className = 'lightbox'; d.innerHTML = `<img src="${src}" alt="">`;
  d.addEventListener('click', () => d.remove()); document.body.appendChild(d);
  const k = e => { if (e.key === 'Escape') { d.remove(); removeEventListener('keydown', k); } }; addEventListener('keydown', k);
}

/* ---------------- sidebar / drawer / menus ---------------- */
const app = $('app');
const mobile = () => matchMedia('(max-width: 820px)').matches;
function syncMenuBtn() { $('menuBtn').hidden = !(mobile() || app.classList.contains('collapsed')); }
function openDrawer() { app.classList.add('drawer'); }
function closeDrawer() { app.classList.remove('drawer'); }
$('menuBtn').addEventListener('click', () => { if (mobile()) openDrawer(); else { app.classList.remove('collapsed'); P.collapsed = false; saveP('collapsed'); syncMenuBtn(); } });
$('collapse').addEventListener('click', () => { app.classList.add('collapsed'); P.collapsed = true; saveP('collapsed'); syncMenuBtn(); });
$('closeDrawer').addEventListener('click', closeDrawer);
$('scrim').addEventListener('click', closeDrawer);
addEventListener('resize', syncMenuBtn);
$('newChat').addEventListener('click', newChat);
$('newChat2').addEventListener('click', newChat);
$('chats').addEventListener('click', e => {
  const more = e.target.closest('[data-more]'); if (more) { e.stopPropagation(); chatMenu(more, more.dataset.more); return; }
  const del = e.target.closest('[data-del]'); if (del) { e.stopPropagation(); deleteChat(del.dataset.del); return; }
  const it = e.target.closest('.chat-item'); if (it) openChat(it.dataset.id);
});
$('chatSearch').addEventListener('input', e => { S.q = e.target.value; renderChatList(); });
$('chatSearch').addEventListener('keydown', e => { if (e.key === 'Escape') { e.target.value = ''; S.q = ''; renderChatList(); e.target.blur(); } if (e.key === 'Enter') { const first = $('chats').querySelector('.chat-item'); if (first) openChat(first.dataset.id); } });
$('chats').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('chat-item')) openChat(e.target.dataset.id); });
$('meBtn').addEventListener('click', e => { e.stopPropagation(); $('meMenu').hidden = !$('meMenu').hidden; });
$('logout').addEventListener('click', async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/login.html'; });
// swipe to close the drawer on phones
let sx = null;
$('sidebar').addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
$('sidebar').addEventListener('touchend', e => { if (sx !== null && sx - e.changedTouches[0].clientX > 60) closeDrawer(); sx = null; }, { passive: true });

/* ---------------- theme ---------------- */
function applyTheme() {
  const dark = P.theme === 'dark' || (P.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('themeLbl').textContent = 'Theme: ' + P.theme[0].toUpperCase() + P.theme.slice(1);
}
$('themeBtn').addEventListener('click', () => { P.theme = { system: 'light', light: 'dark', dark: 'system' }[P.theme]; saveP('theme'); applyTheme(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

/* ---------------- settings dialog ---------------- */
const dlg = $('settings');
function segInit(id, key, cast = String) {
  const seg = $(id);
  const paint = () => [...seg.children].forEach(b => b.classList.toggle('on', String(b.dataset.v) === String(P[key])));
  seg.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; P[key] = cast(b.dataset.v); saveP(key); paint(); });
  paint();
}
function openSettings() {
  $('meMenu').hidden = true; closeDrawer();
  $('system').value = P.system; $('showThink').checked = P.showThink; $('enterSend').checked = P.enterSend; $('hapticsOn').checked = P.haptics; renderVoicePicker(); $('voiceDebugOn').checked = P.voiceDebug; $('appVersion').textContent = 'Alfred version ' + APP_VERSION; $('voiceSpeak').checked = P.voiceSpeak; $('notifyOn').checked = P.notify && 'Notification' in window && Notification.permission === 'granted'; renderPromptList(); $('memoryOn').checked = P.memory; renderMemoryList(); loadMemory();
  $('maxTokens').max = S.maxOut; $('maxTokens').value = Math.min(P.maxTokens, S.maxOut); $('maxTokVal').textContent = `${(+$('maxTokens').value).toLocaleString()} tokens`;
  dlg.showModal();
}
$('openSettings').addEventListener('click', openSettings);
dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
$('system').addEventListener('change', () => { P.system = $('system').value; saveP('system'); if (curChat()?.messages.length) toast('Saved: applies from your next new chat', '', 2600); });
$('hapticsOn').addEventListener('change', () => { P.haptics = $('hapticsOn').checked; saveP('haptics'); if (P.haptics) Haptic.done(); });
$('showThink').addEventListener('change', () => { P.showThink = $('showThink').checked; saveP('showThink'); renderThread(); });
$('voiceSpeak').addEventListener('change', e => { P.voiceSpeak = e.target.checked; saveP('voiceSpeak'); });
$('memoryOn').addEventListener('change', () => { P.memory = $('memoryOn').checked; saveP('memory'); renderMemoryList(); if (P.memory) loadMemory(); });
$('enterSend').addEventListener('change', () => { P.enterSend = $('enterSend').checked; saveP('enterSend'); input.setAttribute('enterkeyhint', P.enterSend ? 'send' : 'enter'); });
$('maxTokens').addEventListener('input', () => { P.maxTokens = +$('maxTokens').value; saveP('maxTokens'); $('maxTokVal').textContent = `${P.maxTokens.toLocaleString()} tokens`; });
$('model').addEventListener('change', () => { P.model = $('model').value; saveP('model'); setStatus('ok', shortModel(P.model)); const c = curChat(); if (c) c.prevId = null; toast('Model changed: starting fresh context'); });
$('clearChats').addEventListener('click', () => { if (!confirm(SYNC?.on ? 'Delete all your chats on all your devices?' : 'Delete all your chats on this device?')) return; S.chats = []; saveChats(true); syncDelete(null, true); newChat(); dlg.close(); toast('All chats deleted', 'ok'); });
segInit('tempSeg', 'temp', Number); segInit('framesSeg', 'frames', Number); segInit('sizeSeg', 'textSize'); segInit('rateSeg', 'voiceRate', Number); $('sizeSeg').addEventListener('click', applyTextSize);

/* ---------------- keyboard shortcuts ---------------- */
$('ncKbd').textContent = isMac ? '⌘⇧O' : 'Ctrl⇧O';
addEventListener('keydown', e => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (mod && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); newChat(); }
  if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  if (e.key === 'Escape') { closeDrawer(); closeDd(); $('meMenu').hidden = true; closeChatMenu(); if (!document.querySelector('dialog[open]')) closePanel(); }
  if (e.key === '/' && document.activeElement === document.body) { e.preventDefault(); input.focus(); }
});

/* ---------------- mobile keyboard: keep the composer above it ---------------- */
(function fitToVisualViewport() {
  const vv = window.visualViewport; if (!vv) return;
  let last = 0;
  const fit = () => {
    const h = Math.round(vv.height);
    if (h === last) return; last = h;
    app.style.height = h + 'px';          // shrink the app to the space the keyboard leaves
    window.scrollTo(0, 0);                 // undo iOS's page shift so the header stays put
    if (S.stick) requestAnimationFrame(() => scrollBottom(true));
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', () => { if (window.scrollY) window.scrollTo(0, 0); });
  input.addEventListener('focus', () => setTimeout(fit, 250));
  fit();
})();

/* ---------------- boot ---------------- */
(async function boot() {
  applyTheme(); syncMenuBtn();
  if (P.collapsed && !mobile()) app.classList.add('collapsed'); syncMenuBtn();
  setWeb(P.web); setThink(P.think); input.setAttribute('enterkeyhint', P.enterSend ? 'send' : 'enter');
  if (isTouch) input.placeholder = 'Message Alfred';
  updateSend();
  let me;
  try { me = await (await api('/api/me')).json(); } catch { return; }
  if (me.error) { toast(me.error, 'err', 6000); return; }
  S.user = me.user; S.isAdmin = !!me.isAdmin; S.maxOut = me.maxOutputTokens || 8192;
  if (P.maxTokens > S.maxOut) { P.maxTokens = Math.min(4096, S.maxOut); saveP('maxTokens'); }
  $('who').textContent = me.user;
  const av = $('avatar'); av.textContent = (me.user[0] || '?').toUpperCase(); av.style.background = `hsl(${hashHue(me.user)} 55% 50%)`;
  $('analyticsLink').hidden = !S.isAdmin;
  const h = new Date().getHours();
  $('hello').textContent = `${h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, ${firstName(me.user)}`;
  loadChats(); S.chatId = null; renderChatList(); renderThread(); loadDraft(); pullChats();
  loadModels(); loadMemory(); loadPrompts(); setupSW(); maybeTour();
  if (!isTouch) input.focus();
})();


/* ================= photo editing =================
   The model can't output images, so it replies with a ```photo-edit JSON recipe.
   We apply it to the user's original photo here: preview, hold-to-compare, sliders, full-quality download. */
const PDB = (() => {
  let p;
  const open = () => p ||= new Promise((res, rej) => {
    const r = indexedDB.open('alfred-photos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('p');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const run = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('p', mode); const q = fn(t.objectStore('p')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
  return { put: (k, v) => run('readwrite', s => s.put(v, k)).catch(() => {}), get: k => run('readonly', s => s.get(k)).catch(() => null), del: k => run('readwrite', s => s.delete(k)).catch(() => {}) };
})();

const PE_TONES = [
  ['exposure', 'Exposure', -100, 100], ['contrast', 'Contrast', -100, 100], ['highlights', 'Highlights', -100, 100], ['shadows', 'Shadows', -100, 100],
  ['saturation', 'Saturation', -100, 100], ['warmth', 'Warmth', -100, 100], ['tint', 'Tint', -100, 100], ['fade', 'Fade', 0, 100],
  ['sepia', 'Sepia', 0, 100], ['vignette', 'Vignette', 0, 100], ['grain', 'Grain', 0, 100], ['sharpen', 'Sharpen', 0, 100]];
const PE_RATIOS = { '1:1': 1, '4:5': 0.8, '5:4': 1.25, '3:4': 0.75, '4:3': 4 / 3, '2:3': 2 / 3, '3:2': 1.5, '16:9': 16 / 9, '9:16': 9 / 16 };

function parseEditSpec(raw) {
  let t = String(raw || '').trim().replace(/^[^{]*/, '').replace(/[^}]*$/, '');
  t = t.replace(/\/\/.*$/gm, '').replace(/,\s*([}\]])/g, '$1').replace(/([{,]\s*)([A-Za-z_]+)\s*:/g, '$1"$2":').replace(/'/g, '"');
  const j = JSON.parse(t), o = {};
  for (const [k, , lo, hi] of PE_TONES) if (j[k] != null && isFinite(+j[k])) o[k] = Math.max(lo, Math.min(hi, Math.round(+j[k])));
  if (j.black_and_white || j.grayscale || j.bw) o.saturation = -100;
  const rot = ((Math.round((+j.rotate || 0) / 90) * 90) % 360 + 360) % 360; if (rot) o.rotate = rot;
  if (/^h/i.test(j.flip || '')) o.flip = 'h'; else if (/^v/i.test(j.flip || '')) o.flip = 'v';
  if (PE_RATIOS[String(j.crop || '').trim()]) o.crop = String(j.crop).trim();
  if (+j.image >= 1) o.image = Math.floor(+j.image);
  return o;
}

// Draws src with rotate/flip/crop, then applies tonal edits pixel by pixel.
function applyEdits(src, p, maxDim, tones = true) {
  const w = src.width, h = src.height, rot = p.rotate || 0;
  const rw = rot % 180 ? h : w, rh = rot % 180 ? w : h;
  let cw = rw, ch = rh; const ar = PE_RATIOS[p.crop];
  if (ar) { if (rw / rh > ar) cw = rh * ar; else ch = rw / ar; }
  const k = Math.min(1, maxDim / Math.max(cw, ch)), W = Math.max(1, Math.round(cw * k)), H = Math.max(1, Math.round(ch * k));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high';
  x.translate(W / 2, H / 2); x.scale(k, k);
  if (p.flip === 'h') x.scale(-1, 1); if (p.flip === 'v') x.scale(1, -1);
  x.rotate(rot * Math.PI / 180); x.drawImage(src, -w / 2, -h / 2); x.setTransform(1, 0, 0, 1, 0, 0);
  if (!tones || !PE_TONES.some(([key]) => p[key])) return cv;
  const img = x.getImageData(0, 0, W, H), d = img.data, v = key => (p[key] || 0) / 100;
  const ex = Math.pow(2, v('exposure')), c = v('contrast'), ct = c >= 0 ? 1 + c : 1 + c * 0.7, sat = 1 + v('saturation');
  const wm = v('warmth'), tn = v('tint'), hl = v('highlights'), sh = v('shadows'), fd = v('fade'), sp = v('sepia'), vg = v('vignette'), gr = v('grain');
  const cx = W / 2, cy = H / 2, rmax = Math.hypot(cx, cy), gs = gr * 0.16;
  for (let y = 0, i = 0; y < H; y++) for (let xx = 0; xx < W; xx++, i += 4) {
    let r = d[i] / 255 * ex, g = d[i + 1] / 255 * ex, b = d[i + 2] / 255 * ex;
    r += wm * 0.08 + tn * 0.03; g -= tn * 0.06; b += tn * 0.03 - wm * 0.08;
    let L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (sh || hl) { const a = sh * 0.35 * (1 - L) * (1 - L) + hl * 0.35 * L * L; r += a; g += a; b += a; }
    r = (r - 0.5) * ct + 0.5; g = (g - 0.5) * ct + 0.5; b = (b - 0.5) * ct + 0.5;
    L = 0.2126 * r + 0.7152 * g + 0.0722 * b; r = L + (r - L) * sat; g = L + (g - L) * sat; b = L + (b - L) * sat;
    if (sp) { const sr = 0.393 * r + 0.769 * g + 0.189 * b, sg = 0.349 * r + 0.686 * g + 0.168 * b, sb = 0.272 * r + 0.534 * g + 0.131 * b; r += (sr - r) * sp; g += (sg - g) * sp; b += (sb - b) * sp; }
    if (fd) { const f1 = 1 - fd * 0.22, f0 = fd * 0.1; r = r * f1 + f0; g = g * f1 + f0; b = b * f1 + f0; }
    if (vg) { const t = Math.max(0, (Math.hypot(xx - cx, y - cy) / rmax - 0.45) / 0.55), f = 1 - vg * 0.65 * t * t * (3 - 2 * t); r *= f; g *= f; b *= f; }
    if (gr) { const nz = (Math.random() - 0.5) * gs; r += nz; g += nz; b += nz; }
    d[i] = r * 255; d[i + 1] = g * 255; d[i + 2] = b * 255;   // Uint8ClampedArray clamps
  }
  const a = v('sharpen') * 0.6;
  if (a) {
    const s0 = new Uint8ClampedArray(d), row = W * 4;
    for (let y = 1; y < H - 1; y++) for (let xx = 1; xx < W - 1; xx++) {
      const i = (y * W + xx) * 4;
      for (let ch2 = 0; ch2 < 3; ch2++) { const j = i + ch2; d[j] = s0[j] * (1 + 4 * a) - a * (s0[j - 4] + s0[j + 4] + s0[j - row] + s0[j + row]); }
    }
  }
  x.putImageData(img, 0, 0);
  return cv;
}

function chatPhotos(c, uptoMsg) {
  const out = [];
  for (const m of c.messages) {
    if (m === uptoMsg) break;
    if (m.role === 'user') (m.atts || []).forEach(a => { if (a.kind === 'image') out.push(a); });
  }
  return out;
}
async function loadPhoto(a) {
  const blob = a.pid ? await PDB.get(a.pid) : null;
  if (blob) { try { return { bmp: await createImageBitmap(blob, { imageOrientation: 'from-image' }), full: true }; } catch {} }
  if (a.thumb) { const im = await loadImage(a.thumb); return { bmp: await createImageBitmap(im), full: false }; }
  return null;
}

async function mountPhotoEditor(slot, m, n) {
  if (slot.dataset.ready) return; slot.dataset.ready = '1';
  let spec;
  try { spec = parseEditSpec(slot.dataset.spec); } catch { slot.innerHTML = `<div class="pe-note">⚠️ Alfred's edit settings came back garbled. Ask again, e.g. “make it warmer and brighter”.</div>`; return; }
  const c = curChat(); const photos = c ? chatPhotos(c, m) : [];
  const att = photos[(spec.image || photos.length) - 1];
  if (!att) { slot.innerHTML = `<div class="pe-note">📷 Attach a photo and ask again to apply this edit.</div>`; return; }
  slot.innerHTML = `<div class="pe"><div class="pe-stage"><canvas></canvas><span class="pe-badge">Hold to compare</span></div><div class="pe-load">Applying edit…</div></div>`;
  const ph = await loadPhoto(att);
  if (!ph) { slot.innerHTML = `<div class="pe-note">📷 That photo is no longer on this device. Attach it again to edit it.</div>`; return; }
  const key = `${m.id}:${n}`; m.peTuned ||= {};
  const base = { ...spec }; let cur = { ...base, ...(m.peTuned[key] || {}) };
  const stage = slot.querySelector('.pe-stage'), cv = stage.querySelector('canvas'), ctx = cv.getContext('2d');
  const PREV = Math.min(1400, Math.round(Math.max(600, stage.clientWidth || 600) * Math.min(2, devicePixelRatio || 1)));
  let before = null, raf = 0;
  const draw = src => { cv.width = src.width; cv.height = src.height; ctx.drawImage(src, 0, 0); };
  const render = () => { raf = 0; draw(applyEdits(ph.bmp, cur, PREV)); before = null; };
  const queue = () => { if (!raf) raf = requestAnimationFrame(render); };
  const sliders = PE_TONES.map(([k, label, lo, hi]) => `<label class="pe-sl"><span>${label}</span><input type="range" min="${lo}" max="${hi}" step="1" value="${cur[k] || 0}" data-k="${k}"><output>${cur[k] || 0}</output></label>`).join('');
  slot.querySelector('.pe-load').outerHTML = `
    ${ph.full ? '' : '<div class="pe-note">Using a small preview copy: attach the photo again for a full-quality download.</div>'}
    <div class="pe-bar">
      <button type="button" class="pe-btn primary" data-pe="dl">${ICON.down}<span>Download</span></button>
      <button type="button" class="pe-btn" data-pe="tune">Fine-tune</button>
      <button type="button" class="pe-btn" data-pe="reset" title="Back to Alfred's settings">Reset</button>
    </div>
    <div class="pe-tune" hidden>${sliders}</div>`;
  render();
  // hold to compare
  const showBefore = on => { if (on) { before ||= applyEdits(ph.bmp, cur, PREV, false); draw(before); stage.classList.add('cmp'); } else { stage.classList.remove('cmp'); queue(); } };
  stage.addEventListener('pointerdown', e => { e.preventDefault(); stage.setPointerCapture(e.pointerId); showBefore(true); });
  ['pointerup', 'pointercancel'].forEach(ev => stage.addEventListener(ev, () => showBefore(false)));
  stage.addEventListener('contextmenu', e => e.preventDefault());
  const tune = slot.querySelector('.pe-tune');
  tune.addEventListener('input', e => {
    const inp = e.target.closest('input'); if (!inp) return;
    cur[inp.dataset.k] = +inp.value; inp.nextElementSibling.value = inp.value;
    m.peTuned[key] = cur; queue(); clearTimeout(tune._t); tune._t = setTimeout(saveChats, 600);
  });
  slot.querySelector('.pe-bar').addEventListener('click', async e => {
    const b = e.target.closest('[data-pe]'); if (!b) return;
    if (b.dataset.pe === 'tune') { tune.hidden = !tune.hidden; b.classList.toggle('on', !tune.hidden); }
    if (b.dataset.pe === 'reset') { cur = { ...base }; delete m.peTuned[key]; saveChats(); tune.querySelectorAll('input').forEach(i => { i.value = cur[i.dataset.k] || 0; i.nextElementSibling.value = i.value; }); queue(); }
    if (b.dataset.pe === 'dl') {
      b.disabled = true; const lbl = b.querySelector('span'); lbl.textContent = 'Preparing…';
      await new Promise(r => setTimeout(r, 30));
      try {
        const out = applyEdits(ph.bmp, cur, 4096);
        const blob = await new Promise(r => out.toBlob(r, 'image/jpeg', 0.92));
        const name = (att.name || 'photo').replace(/\.[^.]+$/, '') + '-alfred.jpg';
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('Photo saved', 'ok', 1600);
      } catch { toast('Could not save the photo', 'err'); }
      b.disabled = false; lbl.textContent = 'Download';
    }
  });
}


/* ================= long-term memory =================
   The model ends a reply with ```memory {"remember":[...],"forget":[...]}``` when the user shares
   something lasting. We save it to /api/memory (per user, private) and show a small note with Undo.
   New chats get the saved facts in their system prompt. */
async function loadMemory() {
  if (!P.memory) { S.memory = []; return; }
  try { const r = await (await api('/api/memory')).json(); if (Array.isArray(r.facts)) S.memory = r.facts; } catch {}
  renderMemoryList();
}
async function memoryCall(body) {
  const r = await api('/api/memory', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error || 'Memory error');
  S.memory = j.facts || S.memory; renderMemoryList(); return j;
}
const memBusy = new Set();
function memChip(slot, res, m, k) {
  const add = (res.added || []).map(f => f.text), rem = (res.removed || []).map(f => f.text);
  if (res.undone) { slot.innerHTML = `<div class="mem-chip done">🧠 Undone: not saved</div>`; return; }
  if (!add.length && !rem.length) { slot.innerHTML = ''; return; }
  const parts = [];
  if (add.length) parts.push(`<b>Remembered:</b> ${add.map(esc).join(' · ')}`);
  if (rem.length) parts.push(`<b>Forgot:</b> ${rem.map(esc).join(' · ')}`);
  slot.innerHTML = `<div class="mem-chip">🧠 <span>${parts.join('<br>')}</span><button type="button" class="mem-undo">Undo</button></div>`;
  slot.querySelector('.mem-undo').onclick = async e => {
    e.target.disabled = true;
    try {
      await memoryCall({ remove: (res.added || []).map(f => f.id), add: (res.removed || []).map(f => f.text) });
      m.mem[k] = { ...res, undone: true }; saveChats(); memChip(slot, m.mem[k], m, k); toast('Memory change undone', 'ok', 1600);
    } catch (err) { e.target.disabled = false; toast(err.message, 'err'); }
  };
}
async function mountMemory(slot, m, k) {
  m.mem ||= {};
  if (m.mem[k]) return memChip(slot, m.mem[k], m, k);
  if (!P.memory) return;
  const key = `${m.id}:${k}`; if (memBusy.has(key)) return; memBusy.add(key);
  let spec;
  try {
    let t = slot.dataset.spec.trim().replace(/^[^{]*/, '').replace(/[^}]*$/, '').replace(/,\s*([}\]])/g, '$1');
    spec = JSON.parse(t);
  } catch { memBusy.delete(key); return; }
  const add = [].concat(spec.remember || spec.add || []).filter(x => typeof x === 'string');
  const remove = [].concat(spec.forget || spec.remove || []).map(String);
  if (!add.length && !remove.length) { memBusy.delete(key); return; }
  try {
    const res = await memoryCall({ add, remove });
    m.mem[k] = { added: res.added, removed: res.removed }; saveChats();
    // the slot may have been re-rendered meanwhile: update whichever copy is on screen
    document.querySelectorAll('.mem-slot').forEach(sl => { if (sl === slot || !sl.isConnected) return; });
    memChip(slot, m.mem[k], m, k);
  } catch (err) { slot.innerHTML = `<div class="mem-chip err">🧠 Couldn't save to memory: ${esc(err.message)}</div>`; }
  memBusy.delete(key);
}
function renderMemoryList() {
  const box = $('memoryList'); if (!box) return;
  if (!P.memory) { box.innerHTML = '<div class="help">Memory is off: Alfred won\'t save or use facts about you.</div>'; return; }
  const facts = S.memory || [];
  box.innerHTML = facts.length
    ? facts.slice().reverse().map(f => `<div class="mem-row"><span>${esc(f.text)}</span><button type="button" class="mem-del" data-id="${esc(f.id)}" title="Forget this" aria-label="Forget this">✕</button></div>`).join('')
      + `<button type="button" class="chip" id="memClear">Forget everything</button>`
    : '<div class="help">Nothing yet. Tell Alfred about yourself, or say "remember that…"</div>';
}
document.addEventListener('click', async e => {
  const del = e.target.closest('.mem-del');
  if (del) { del.disabled = true; try { await memoryCall({ remove: [del.dataset.id] }); } catch (err) { toast(err.message, 'err'); del.disabled = false; } return; }
  if (e.target.id === 'memClear') {
    if (!confirm('Forget everything Alfred remembers about you?')) return;
    try { await memoryCall({ clear: true }); toast('Memory cleared', 'ok', 1600); } catch (err) { toast(err.message, 'err'); }
  }
});


/* ================= sync across devices =================
   Chats live on the server (per login) when Redis is connected; localStorage is a fast local copy.
   Push: any chat whose `updated` is newer than the server's. Pull: on open, on returning to the tab, every 90 s. */
var SYNC = { on: false, synced: null, timer: null, pulling: false, pushing: false };
const syncedMap = () => (SYNC.synced ||= prefs.get(`sync:${S.user}`, {}));
const saveSynced = () => prefs.set(`sync:${S.user}`, SYNC.synced || {});
function schedulePush() { if (!SYNC || !SYNC.on) return; clearTimeout(SYNC.timer); SYNC.timer = setTimeout(pushChats, 1200); }
async function pushChats() {
  if (!SYNC.on || SYNC.pushing) return; SYNC.pushing = true;
  const sm = syncedMap();
  try {
    for (const c of S.chats) {
      if (!c.messages.length || (sm[c.id] || 0) >= c.updated) continue;
      if (S.controller && c.id === S.chatId) continue;   // mid-reply: push when it finishes
      const r = await api('/api/chats', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) });
      if (r.status === 409) { await fetchChat(c.id); continue; }   // another device wrote a newer version
      if (r.ok) { sm[c.id] = c.updated; saveSynced(); }
      else if (r.status === 413) { sm[c.id] = c.updated; saveSynced(); toast('A chat is too large to sync to your other devices.', 'err', 4000); }
    }
  } catch {} finally { SYNC.pushing = false; }
}
async function fetchChat(id) {
  const r = await api(`/api/chats?id=${encodeURIComponent(id)}`); if (!r.ok) return false;
  const remote = await r.json(); if (!remote || remote.id !== id) return false;
  const i = S.chats.findIndex(x => x.id === id);
  if (i >= 0) S.chats[i] = remote; else S.chats.push(remote);
  syncedMap()[id] = remote.updated; saveSynced();
  return true;
}
async function pullChats() {
  if (SYNC.pulling || !S.user) return; SYNC.pulling = true;
  try {
    const r = await api('/api/chats'); const j = await r.json();
    SYNC.on = !!j.sync; if (!SYNC.on) return;
    const sm = syncedMap(); const remote = new Map((j.chats || []).map(m => [m.id, m])); let changed = false, curChanged = false;
    for (const m of [...remote.values()].sort((a, b) => b.updated - a.updated)) {
      const local = S.chats.find(x => x.id === m.id);
      if (m.deleted) {
        if (local && local.updated <= m.updated) {
          local.messages.forEach(x => (x.atts || []).forEach(a => a.pid && PDB.del(a.pid)));
          S.chats = S.chats.filter(x => x !== local); changed = true; if (m.id === S.chatId) curChanged = true;
        }
        sm[m.id] = m.updated; continue;
      }
      if (S.controller && m.id === S.chatId) continue;
      if (!local || local.updated < m.updated) {
        if (!local && S.chats.length >= 60 && m.updated < Math.min(...S.chats.map(x => x.updated))) continue;
        if (await fetchChat(m.id)) { changed = true; if (m.id === S.chatId) curChanged = true; }
      }
    }
    saveSynced();
    if (changed) { saveChats(true); renderChatList(); if (curChanged) { if (!curChat()) newChat(); else renderThread(); } }
    // anything here that the server doesn't have yet (older chats, offline edits) goes up
    for (const c of S.chats) if (!remote.has(c.id) && (sm[c.id] || 0) >= c.updated) delete sm[c.id];
    schedulePush();
  } catch {} finally { SYNC.pulling = false; }
}
async function syncDelete(id, all = false) {
  if (!SYNC || !SYNC.on) return;
  try { await api(all ? '/api/chats?all=1' : `/api/chats?id=${encodeURIComponent(id)}`, { method: 'DELETE' }); } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { pullChats(); loadMemory(); } });
addEventListener('online', () => pullChats());
setInterval(() => { if (document.visibilityState === 'visible') pullChats(); }, 90000);


/* ================= voice mode =================
   Tap 🎤 once: listen → when you pause, send → Alfred replies (read aloud) → listen again.
   Tap 🎤 again (or stay silent) to end. iPhone Safari ends recognition after each phrase,
   so every turn uses a fresh recognizer, and a watchdog recovers if Safari never reports the end. */
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const V = { on: false, rec: null, state: 'off', base: '', heard: '', silence: 0, watchdog: 0, startT: 0, misses: 0, hinted: false, narr: null, dbg: {} };
function micState(state) {   // 'off' | 'listen' | 'wait' (Alfred thinking/speaking) | 'ready' (tap to talk)
  V.state = state; const b = $('micBtn'); if (!b) return;
  b.classList.toggle('rec', state === 'listen'); b.classList.toggle('vwait', state === 'wait'); b.classList.toggle('vready', state === 'ready');
  b.setAttribute('aria-pressed', String(state !== 'off'));
  b.title = { off: 'Talk to Alfred', listen: 'Listening… tap to send (or to stop if you haven’t spoken)', wait: 'Tap to interrupt and talk', ready: 'Tap to talk' }[state];
  vdbg({ state });
}
let SPEECH_GEN = 0;
function stopSpeech() { SPEECH_GEN++; try { speechSynthesis.cancel(); } catch {} }   // an intentional stop: no retries after it
function stopVoice() { endVoice(); }
function unlockAudio() {   // iPhone only plays speech that was first started inside a tap
  try { const u = new SpeechSynthesisUtterance('.'); u.volume = 0; u.rate = 2; (window.__utts ||= []).push(u); speechSynthesis.speak(u); } catch {}
  try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { V.ac ||= new AC(); const b = V.ac.createBuffer(1, 1, 22050), src = V.ac.createBufferSource(); src.buffer = b; src.connect(V.ac.destination); src.start(0); V.ac.resume?.(); } } catch {}
}
function sendForm() { const f = $('form'); if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })); }
function dropRec() { const r = V.rec; V.rec = null; clearInterval(V.silence); clearTimeout(V.watchdog); clearTimeout(V.startT); if (r) { r.onstart = r.onend = r.onresult = r.onerror = null; try { r.abort(); } catch {} } }
function endVoice(msg) {
  V.on = false; V.pendingSpeech = null; V.narr = null; dropRec(); stopSpeech();
  micState('off'); if (msg) toast(msg, '', 2200);
}
function readyToTalk() {
  dropRec(); if (!V.on) return; micState('ready');
  if (!V.hinted) { V.hinted = true; toast('Tap 🎤 to reply', '', 2200); }
}

/* ----- troubleshooting readout (Settings → Voice troubleshooting) ----- */
function vdbg(patch) {
  Object.assign(V.dbg, patch);
  const el = $('voiceDbg'); if (!el || !P.voiceDebug || !VOICE_ENABLED) { if (el) el.hidden = true; return; }
  const d = V.dbg; el.hidden = false;
  el.textContent = `v${APP_VERSION} · ${standalone() ? 'app' : 'browser'} · ${isIOS ? 'iOS' : 'other'} · state ${d.state || '-'} · start ${d.started ? 'yes' : 'no'} · results ${d.n || 0} · words ${d.words || 0} · changed ${d.since != null ? (d.since / 1000).toFixed(1) + 's ago' : '-'} · final ${d.final ? 'yes' : 'no'} · end ${d.ends || 0} · err ${d.err || '-'} · sent ${d.sent || 0}`;
}

/* ----- echo filter: is the mic just hearing Alfred's own voice? ----- */
const words = t => (t || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
function isEcho(heard) {
  if (!V.narr) return false;
  const w = words(heard); if (w.length < 2) return true;   // too little to tell yet
  const hit = w.filter(x => V.narr.set.has(x)).length;
  return hit / w.length >= 0.6;
}

function listen(fromTap = false, narration = null) {
  if (!V.on) return;
  dropRec();
  const r = new SpeechRec(); V.rec = r; V.heard = '';
  r.lang = navigator.language || 'en-US'; r.interimResults = true; r.continuous = narration ? true : !isIOS; r.maxAlternatives = 1;
  V.narr = narration ? { set: new Set(words(narration)) } : null;
  V.base = input.value.trim() ? input.value.replace(/\s*$/, ' ') : '';
  let started = false, from = 0, lastTxt = '', lastChange = Date.now(), finalAt = 0, n = 0;
  V.dbg = { state: V.state, started: false, n: 0, words: 0, since: null, final: false, ends: V.dbg.ends || 0, err: V.dbg.err, sent: V.dbg.sent || 0 }; vdbg({});
  const said = () => { const t = input.value.trim(); return t && t !== V.base.trim(); };
  const submitHeard = () => { if (V.rec !== r || !said() || V.narr) return; dropRec(); V.misses = 0; micState('wait'); V.dbg.sent = (V.dbg.sent || 0) + 1; vdbg({}); sendForm(); };
  r.onstart = () => { started = true; clearTimeout(V.startT); if (!V.narr) micState('listen'); vdbg({ started: true }); };
  r.onresult = e => {
    n++;
    // while Alfred is talking, ignore what sounds like his own voice; anything else is you interrupting
    if (V.narr) {
      let tail = ''; for (let i = from; i < e.results.length; i++) tail += e.results[i][0].transcript;
      if (isEcho(tail)) { if (e.results[e.results.length - 1]?.isFinal) from = e.results.length; vdbg({ n }); return; }
      V.narr = null; stopSpeech(); micState('listen');
    }
    let txt = ''; for (let i = from; i < e.results.length; i++) txt += e.results[i][0].transcript;
    const norm = words(txt).join(' ');
    const last = e.results[e.results.length - 1];
    if (last && last.isFinal) finalAt = finalAt || Date.now(); else finalAt = 0;
    vdbg({ n, final: !!(last && last.isFinal) });
    if (norm === lastTxt) return;   // iPhone repeats the same words while you're silent
    lastTxt = norm; lastChange = Date.now();
    V.heard = txt.trim(); input.value = V.base + txt.replace(/^\s+/, ''); autosize(); updateSend();
    vdbg({ words: norm ? norm.split(' ').length : 0 });
  };
  V.silence = setInterval(() => {
    if (V.rec !== r) { clearInterval(V.silence); return; }
    if (!V.heard || V.narr) return;
    const quiet = Date.now() - lastChange; vdbg({ since: quiet });
    if (quiet >= 1300 || (finalAt && Date.now() - finalAt >= 600 && quiet >= 600)) submitHeard();
  }, 200);
  r.onerror = e => {
    vdbg({ err: e.error });
    if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) {
      if (V.narr) { dropRec(); return; }   // couldn't listen during narration: fine, we'll listen after
      if (fromTap) endVoice(e.error === 'audio-capture' ? 'The microphone is busy. Try again.' : 'Allow microphone access to talk to Alfred.');
      else readyToTalk();
    }
  };
  r.onend = () => {
    V.dbg.ends = (V.dbg.ends || 0) + 1; vdbg({});
    if (V.rec !== r) return;
    if (V.narr) { dropRec(); return; }   // stopped during narration; narration end will restart listening
    if (said()) { dropRec(); V.misses = 0; micState('wait'); V.dbg.sent = (V.dbg.sent || 0) + 1; sendForm(); return; }
    dropRec();
    if (!V.on) return;
    if (!started) { readyToTalk(); return; }
    if (++V.misses >= 2) { endVoice('Voice mode off'); return; }
    listen(fromTap);
  };
  if (!narration) V.startT = setTimeout(() => { if (V.rec === r && !started) { if (fromTap) { dropRec(); listen(false); } else readyToTalk(); } }, fromTap ? 2500 : 1800);
  V.watchdog = setTimeout(() => { if (V.rec === r && !V.heard && !V.narr) r.onend?.(); }, narration ? 600000 : 9000);
  if (!narration) micState('listen');
  try { r.start(); } catch { if (narration) { V.rec = null; return; } if (fromTap) endVoice('Could not start the microphone. Try again.'); else readyToTalk(); }
}

/* ----- a pleasant voice ----- */
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|ralph|fred|junior|kathy|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley)\b/i;
function voiceScore(v) {
  const lang = (navigator.language || 'en-US').toLowerCase(), vl = (v.lang || '').toLowerCase().replace('_', '-');
  if (!vl.startsWith(lang.slice(0, 2))) return -1;
  if (NOVELTY.test(v.name)) return -1;
  let s = vl === lang ? 10 : 0;
  if (/premium/i.test(v.name)) s += 60;
  if (/enhanced/i.test(v.name)) s += 45;
  if (/natural|neural|online/i.test(v.name)) s += 50;
  if (/siri/i.test(v.name)) s += 35;
  if (/google/i.test(v.name)) s += 30;
  if (/\b(ava|samantha|allison|susan|zoe|evan|nathan|noelle|serena|daniel|karen|moira|tessa|aria|jenny|guy|sonia|libby|ryan|natasha|neerja|prabhat|isha|rishi)\b/i.test(v.name)) s += 20;
  if (v.default) s += 3;
  return s;
}
function voiceList() { try { return speechSynthesis.getVoices().filter(v => voiceScore(v) >= 0).sort((a, b) => voiceScore(b) - voiceScore(a)); } catch { return []; } }
function pickVoice() { const l = voiceList(); return l.find(v => v.name === P.voiceName) || l[0] || null; }
function utter(text) {
  const u = new SpeechSynthesisUtterance(text); const v = pickVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = navigator.language || 'en-US';
  u.rate = +P.voiceRate || 1; u.pitch = 1;
  return u;
}
const speakable = t => t.replace(/\p{Extended_Pictographic}️?/gu, '').replace(/•\s*/g, '').replace(/\s{2,}/g, ' ');
function chunks(text) {
  return (text.match(/[^.!?\n]+[.!?]*\s*|\n+/g) || [text]).reduce((a, p) => { if (a.length && (a[a.length - 1] + p).length < 220) a[a.length - 1] += p; else a.push(p); return a; }, []).filter(p => p.trim());
}
function speakText(text, done, opts = {}) {
  const synth = window.speechSynthesis; let fired = false, started = false, tries = 0, poll = 0, cap = 0, check = 0;
  const gen = SPEECH_GEN, stale = () => gen !== SPEECH_GEN;
  const end = () => { if (fired) return; fired = true; clearInterval(poll); clearTimeout(cap); clearTimeout(check); if (!stale()) done?.(); };
  text = speakable(text);
  if (!synth || !text.trim()) { done?.(); return; }
  const parts = chunks(text);
  window.__utts = [];   // keep references: iPhone Safari drops callbacks for garbage-collected utterances
  const run = (useVoice) => {
    tries++; let left = parts.length;
    parts.forEach(p => {
      const u = utter(p.trim()); if (!useVoice) { u.voice = null; u.lang = navigator.language || 'en-US'; }
      u.onstart = () => { started = true; };
      u.onend = () => { started = true; if (--left === 0) end(); };
      u.onerror = () => { if (--left === 0 && started) end(); };
      window.__utts.push(u); synth.speak(u);
    });
    // did it actually start? iPhone sometimes ignores speech silently
    clearTimeout(check);
    check = setTimeout(() => {
      if (stale()) { fired = true; clearInterval(poll); clearTimeout(cap); return; }   // you interrupted: don't retry
      if (started || synth.speaking || fired) { started = true; return; }
      if (tries === 1) { try { synth.cancel(); } catch {} setTimeout(() => run(false), isIOS ? 300 : 50); return; }   // retry with the default voice
      clearInterval(poll); clearTimeout(cap); fired = true; opts.onBlocked ? opts.onBlocked(text) : done?.();
    }, 1600);
  };
  const go = () => {
    if (stale()) return;
    run(true);
    let quiet = 0;
    poll = setInterval(() => { if (!started) return; if (!synth.speaking && !synth.pending) { if (++quiet >= 2) end(); } else quiet = 0; }, 400);
    cap = setTimeout(end, 4000 + text.length * 75);
  };
  // iPhone: speaking right after cancel() is silently dropped, and the audio needs a moment to leave "recording" mode
  if (synth.speaking || synth.pending) { try { synth.cancel(); } catch {} setTimeout(go, isIOS ? 350 : 60); }
  else if (isIOS && !opts.now) setTimeout(go, 400);
  else go();
}
function speak(m, btn) {   // the "Listen" button on a reply
  const synth = window.speechSynthesis;
  const reset = () => document.querySelectorAll('[data-act=speak] .lbl').forEach(l => l.textContent = 'Listen');
  if (S.speaking === m.id) { stopSpeech(); S.speaking = null; reset(); return; }
  reset(); S.speaking = m.id; btn.querySelector('.lbl').textContent = 'Stop';
  speakText(plainText(m.text), () => { if (S.speaking === m.id) { S.speaking = null; reset(); } }, { now: true });
}

// called when a reply finishes
function voiceAfterReply(bm) {
  if (!V.on) return;
  const resume = () => {
    if (!V.on || V.state !== 'wait') return;
    if (V.rec && !V.narr) { micState('listen'); return; }   // you already interrupted: keep listening
    V.narr = null; setTimeout(() => V.on && V.state === 'wait' && listen(false), isIOS ? 600 : 250);
  };
  if (P.voiceSpeak && !bm.error && bm.text) {
    micState('wait');
    const text = plainText(bm.text);
    speakText(text, resume, { onBlocked: t => { V.pendingSpeech = t; dropRec(); micState('ready'); toast('Tap 🎤 to hear the reply', '', 3000); } });
    // talk over Alfred to interrupt (desktop/Android; iPhone can't listen while speaking, so tap 🎤 there)
    if (!isIOS) setTimeout(() => { if (V.on && V.state === 'wait' && speechSynthesis.speaking) listen(false, text); }, 400);
  } else resume();
}
(function setupVoice() {
  const btn = $('micBtn'); if (!btn) return;
  if (!SpeechRec || !VOICE_ENABLED) { btn.hidden = true; return; }
  btn.addEventListener('click', () => {
    if (V.on && V.state === 'listen') {
      const t = input.value.trim();
      if (t && t !== V.base.trim()) { dropRec(); V.misses = 0; micState('wait'); V.dbg.sent = (V.dbg.sent || 0) + 1; sendForm(); return; }   // tap = "send it"
      endVoice(); if (t) saveDraft(); return;
    }
    if (V.on && V.state === 'ready' && V.pendingSpeech) {   // the phone needed a tap to play audio
      const t = V.pendingSpeech; V.pendingSpeech = null; micState('wait');
      speakText(t, () => { if (V.on && V.state === 'wait') setTimeout(() => V.on && V.state === 'wait' && listen(false), 600); }, { now: true });
      return;
    }
    if (V.on && (V.state === 'wait' || V.state === 'ready')) {
      V.pendingSpeech = null;
      if (S.controller) { toast('Alfred is still answering. Tap again when he’s done, or press Stop.'); return; }
      stopSpeech();
      V.misses = 0; listen(true); return;
    }
    if (S.controller) { toast('Wait for Alfred to finish first'); return; }
    V.on = true; V.misses = 0; V.hinted = false;
    unlockAudio();
    listen(true);
  });
})();

/* ----- voice settings ----- */
function renderVoicePicker() {
  const sel = $('voicePick'); if (!sel || !('speechSynthesis' in window)) return;
  const l = voiceList(), cur = pickVoice();
  sel.innerHTML = l.length ? l.slice(0, 40).map(v => `<option value="${esc(v.name)}"${cur && v.name === cur.name ? ' selected' : ''}>${esc(v.name.replace(/\s*\(.*?\)\s*$/, m => m))}${voiceScore(v) >= 45 ? ' ★' : ''}</option>`).join('') : '<option>System default</option>';
}
try { speechSynthesis.addEventListener?.('voiceschanged', renderVoicePicker); } catch {}
$('voicePick')?.addEventListener('change', e => { P.voiceName = e.target.value; saveP('voiceName'); });
$('voicePreview')?.addEventListener('click', () => speakText('Hello! I’m Alfred. This is how I’ll sound when I read my answers to you.', null, { now: true }));
$('voiceDebugOn')?.addEventListener('change', e => { P.voiceDebug = e.target.checked; saveP('voiceDebug'); vdbg({}); });

/* ================= "PC is asleep" mode =================
   When the home PC is off, messages are kept in the chat and sent by themselves once it answers again. */
let wakeTimer = 0;
function refreshUserEl(um) { const el = $('thread').querySelector(`.msg.user[data-id="${um.id}"]`); if (el) el.replaceWith(userEl(um)); }
function goAsleep(fromChat = false) {
  const first = !S.asleep; S.asleep = true;
  setStatus('bad', 'Asleep'); $('status').title = "Alfred's home PC is asleep or offline. Click to check again.";
  $('asleep').hidden = false; renderChatList(); updateToBottom();
  if (first && fromChat) toast('Alfred is napping. Your message will send when he wakes up.', '', 4000);
  clearInterval(wakeTimer); wakeTimer = setInterval(() => { if (document.visibilityState === 'visible' && !S.controller) loadModels(); }, 30000);
}
function wakeUp() {
  S.asleep = false; clearInterval(wakeTimer); $('asleep').hidden = true;
  const c = curChat(), waiting = c && c.messages.at(-1)?.queued;
  toast(waiting ? 'Alfred is awake ☕ Sending your message…' : 'Alfred is awake ☕', 'ok', 2500);
  renderChatList(); if (waiting) sendQueuedIn(c);
}
function sendQueuedIn(c, manual = false) {
  if (!c || S.controller || S.asleep) return;
  const um = c.messages.at(-1); if (!um || um.role !== 'user' || !um.queued) return;
  if (!manual && !S.queued.has(um.id)) return;   // only the device that queued it sends automatically (avoids double sends across synced devices)
  const saved = S.queued.get(um.id) || S.inputs.get(um.id) || (um.text ? { payload: um.text, web: P.web || needsWeb(um.text) } : null);
  if (!saved) { toast('Attach your files again and resend: they were not kept after the page reloaded.', 'err', 5000); return; }
  delete um.queued; S.queued.delete(um.id); refreshUserEl(um); saveChats(); renderChatList();
  runTurn(c, um, saved.payload, saved.web);
}
$('wakeCheck').addEventListener('click', async () => { const b = $('wakeCheck'); b.disabled = true; b.textContent = 'Checking…'; const ok = await loadModels(); b.disabled = false; b.textContent = 'Check now'; if (!ok) toast('Still asleep. Will keep checking every 30 seconds.', '', 2500); });

/* ================= "/" commands and saved prompts ================= */
const BUILTIN_PROMPTS = [
  { name: 'summarize', text: 'Summarize this in a few clear bullet points:\n\n' },
  { name: 'explain', text: 'Explain this simply, like I am new to the topic:\n\n' },
  { name: 'rewrite', text: 'Rewrite this to be clearer and friendlier, keeping my meaning:\n\n' },
  { name: 'reply', text: 'Help me reply to this message. Keep it warm and brief:\n\n' },
  { name: 'email', text: 'Draft a short, friendly email about: ' },
  { name: 'translate', text: 'Translate this into English (or tell me which language you want):\n\n' },
  { name: 'plan', text: 'Make a step-by-step plan for: ' },
  { name: 'compare', text: 'Compare these options in a table, with a recommendation: ' },
  { name: 'proscons', text: 'List the pros and cons of: ' },
  { name: 'checklist', text: 'Turn this into a checklist I can tick off:\n\n' },
];
const allPrompts = () => [...S.prompts.map(p => ({ ...p, mine: true })), ...BUILTIN_PROMPTS.filter(b => !S.prompts.some(p => p.name === b.name))];
let slashSel = 0, slashItems = [];
async function loadPrompts() {
  try { const j = await (await api('/api/prefs')).json(); if (Array.isArray(j.prompts)) S.prompts = j.prompts; } catch {}
  renderPromptList();
}
async function savePrompts() {
  try { const r = await api('/api/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompts: S.prompts }) }); const j = await r.json(); if (j.prompts) S.prompts = j.prompts; }
  catch { toast('Could not save prompts', 'err'); }
  renderPromptList();
}
function slashUpdate() {
  const m = input.value.match(/^\/([\w-]*)$/), box = $('slash');
  if (!m) { box.hidden = true; return; }
  const q = m[1].toLowerCase();
  slashItems = allPrompts().filter(p => p.name.includes(q)).sort((a, b) => (b.name.startsWith(q) - a.name.startsWith(q)));
  slashSel = Math.min(slashSel, Math.max(0, slashItems.length - 1));
  box.innerHTML = (slashItems.length ? slashItems.map((p, i) => `<button type="button" class="sl-item${i === slashSel ? ' on' : ''}" data-i="${i}"><b>/${esc(p.name)}</b>${p.mine ? '<em>saved</em>' : ''}<span>${esc(p.text.replace(/\s+/g, ' ').trim())}</span></button>`).join('')
    : '<div class="sl-empty">No prompt by that name</div>') + `<button type="button" class="sl-manage" data-manage>✏️ Manage saved prompts</button>`;
  box.hidden = false;
}
function slashPick(i) {
  const p = slashItems[i]; if (!p) return;
  input.value = p.text; $('slash').hidden = true; input.focus(); input.setSelectionRange(input.value.length, input.value.length);
  autosize(); updateSend(); saveDraft();
}
function slashKey(e) {
  if ($('slash').hidden) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); slashSel = (slashSel + (e.key === 'ArrowDown' ? 1 : -1) + slashItems.length) % Math.max(1, slashItems.length); slashUpdate(); return true; }
  if ((e.key === 'Enter' || e.key === 'Tab') && slashItems.length) { e.preventDefault(); slashPick(slashSel); return true; }
  if (e.key === 'Escape') { $('slash').hidden = true; return true; }
  return false;
}
$('slash').addEventListener('mousedown', e => e.preventDefault());
$('slash').addEventListener('click', e => {
  if (e.target.closest('[data-manage]')) { $('slash').hidden = true; openSettingsAt('promptsField'); return; }
  const b = e.target.closest('.sl-item'); if (b) slashPick(+b.dataset.i);
});
function renderPromptList() {
  const box = $('promptList'); if (!box) return;
  box.innerHTML = S.prompts.length ? S.prompts.map((p, i) => `<div class="mem-row"><span><b>/${esc(p.name)}</b> ${esc(p.text.slice(0, 90))}${p.text.length > 90 ? '…' : ''}</span><button type="button" class="mem-del" data-pdel="${i}" aria-label="Delete prompt">✕</button></div>`).join('')
    : '<div class="help">No saved prompts yet. Built-in ones: ' + BUILTIN_PROMPTS.map(p => '/' + p.name).join(', ') + '.</div>';
}
$('promptList').addEventListener('click', e => { const d = e.target.closest('[data-pdel]'); if (d) { S.prompts.splice(+d.dataset.pdel, 1); savePrompts(); } });
$('promptAdd').addEventListener('click', () => {
  const name = $('promptName').value.trim().replace(/^\//, '').replace(/[^\w-]/g, '').toLowerCase(), text = $('promptText').value.trim();
  if (!name || !text) { toast('Give the prompt a short name and some text', 'err'); return; }
  S.prompts = S.prompts.filter(p => p.name !== name); S.prompts.unshift({ name, text: text + (/[:\n]$/.test(text) ? '' : ' ') });
  $('promptName').value = ''; $('promptText').value = ''; savePrompts(); toast(`Saved. Type /${name} to use it.`, 'ok', 2200);
});
function openSettingsAt(id) { $('openSettings').click(); setTimeout(() => $(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120); }

/* ================= reply-ready notifications ================= */
const BASE_TITLE = document.title;
async function notifyDone(c, bm) {
  if (document.visibilityState === 'visible') return;
  document.title = '● Reply ready · ' + BASE_TITLE;
  try { navigator.setAppBadge?.(1); } catch {}
  if (!P.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  const body = (bm.error || stripMemory(bm.text)).replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const opts = { body, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'alfred-' + c.id, data: { chat: c.id } };
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) { await reg.showNotification('Alfred replied', opts); return; } } catch {}
  try { const n = new Notification('Alfred replied', opts); n.onclick = () => { focus(); openChat(c.id); n.close(); }; } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { document.title = BASE_TITLE; try { navigator.clearAppBadge?.(); } catch {} } });
$('notifyOn').addEventListener('change', async e => {
  if (!e.target.checked) { P.notify = false; saveP('notify'); return; }
  if (!('Notification' in window)) { e.target.checked = false; toast('This browser can’t show notifications. On iPhone, add Alfred to your Home Screen first.', 'err', 5000); return; }
  const perm = await Notification.requestPermission();
  P.notify = perm === 'granted'; saveP('notify'); e.target.checked = P.notify;
  toast(P.notify ? 'You’ll get a notification when a reply is ready while you’re away.' : 'Notifications are blocked. Allow them in your browser settings.', P.notify ? 'ok' : 'err', 3500);
});

/* ================= instant-open app shell (service worker) ================= */
function setupSW() {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.type === 'update') showUpdatePill();
    if (e.data?.type === 'open' && e.data.chat) openChat(e.data.chat);
  });
}
function showUpdatePill() {
  if ($('updatePill')) return;
  const b = document.createElement('button'); b.id = 'updatePill'; b.className = 'update-pill'; b.type = 'button';
  b.innerHTML = '✨ Alfred was updated · <b>Refresh</b>';
  b.onclick = () => { saveDraft(); location.reload(); };
  document.body.appendChild(b);
}

/* ================= first-run tour ================= */
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function tourSlides() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const sl = [
    ['🛎️', 'Hi, I’m Alfred', 'A private AI assistant that runs on a home PC, not a big tech server. Ask me anything: questions, plans, writing, ideas.'],
    ['🌐', 'Fresh info, or careful thinking', '<b>Web</b>: I search automatically when a question needs current info; turn it on to always search.<br><b>Think</b>: slower, more careful answers for hard problems.'],
    ['📎', 'Photos, docs and voice', 'Attach photos, PDFs, Word or PowerPoint files. Ask me to edit a photo’s look, then download it. Type <b>/</b> for quick prompts.'],
    ['🔒', 'Your chats stay yours', 'Your chats are private to your login, stored encrypted, and waiting for you on any device you sign in on.'],
    ['✨', 'Less repeating yourself', 'If you mention things like your name or what you like, I can keep a note so you don’t have to say it again. You’ll see a small note each time, with Undo, and you can view, delete or switch this off anytime in <b>Settings → Memory</b>.'],
  ];
  if (!standalone()) sl.push(['📱', 'Put me on your home screen', ios ? 'In Safari, tap the <b>Share</b> button, then <b>Add to Home Screen</b>. I’ll open like an app.' : (installEvt ? 'Tap <b>Install</b> below to add me to your home screen or desktop.' : 'In your browser menu, choose <b>Install app</b> or <b>Add to Home screen</b>.')]);
  return sl;
}
function maybeTour(force = false) {
  if (!force && (prefs.get(`tour:${S.user}`, false) || !S.user)) return;
  const d = $('tour'), sl = tourSlides(); let i = 0;
  const draw = () => {
    const [ic, h, p] = sl[i], last = i === sl.length - 1, install = last && installEvt && !standalone() && /Install/.test(p);
    d.querySelector('.tour-body').innerHTML = `<div class="tour-ic">${ic}</div><h3>${h}</h3><p>${p}</p>`;
    d.querySelector('.tour-dots').innerHTML = sl.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('');
    d.querySelector('[data-tour=back]').hidden = i === 0;
    const nx = d.querySelector('[data-tour=next]'); nx.textContent = install ? 'Install' : last ? 'Get started' : 'Next';
  };
  d.onclick = async e => {
    const a = e.target.closest('[data-tour]')?.dataset.tour; if (!a) return;
    if (a === 'back') { i = Math.max(0, i - 1); draw(); return; }
    if (a === 'next' && i < sl.length - 1) { i++; draw(); return; }
    if (a === 'next' && installEvt && !standalone() && /Install/.test(sl[i][2])) { try { await installEvt.prompt(); } catch {} installEvt = null; }
    prefs.set(`tour:${S.user}`, true); d.close();
  };
  d.addEventListener('cancel', () => prefs.set(`tour:${S.user}`, true), { once: true });
  draw(); d.showModal();
}
$('tourBtn').addEventListener('click', () => { $('meMenu').hidden = true; closeDrawer(); maybeTour(true); });


/* ================= read aloud ================= */
function plainText(md) {
  return stripMemory(md || '')
    .replace(/```(photo-edit|mermaid|chart)[\s\S]*?```/g, '')
    .replace(/```[\s\S]*?```/g, ' (code omitted) ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/^\s*[-*+]\s+/gm, '• ').replace(/^\s*>\s?/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '').replace(/(^|\s)[*_](\S[^*_]*\S|\S)[*_](?=\s|$|[.,!?])/g, '$1$2')
    .replace(/^\|?[-:| ]+\|?$/gm, '').replace(/\|/g, ', ')
    .replace(/\n{3,}/g, '\n\n').trim();
}

/* ================= text size ================= */
function applyTextSize() { document.documentElement.dataset.size = P.textSize || 'm'; }
applyTextSize();

/* ================= camera ================= */
$('camBtn')?.addEventListener('click', () => $('cam').click());
$('cam')?.addEventListener('change', () => { addFiles([...$('cam').files]); $('cam').value = ''; });

/* ================= swipe gestures (touch) =================
   Swipe right from the left edge opens the chat list; swipe left on it closes it.
   Swipe a chat to the left to delete it. */
(function swipes() {
  if (!('ontouchstart' in window)) return;
  let sx = 0, sy = 0, mode = null, item = null, dx = 0;
  addEventListener('touchstart', e => {
    const t = e.touches[0]; sx = t.clientX; sy = t.clientY; dx = 0; item = null; mode = null;
    const drawerOpen = app.classList.contains('drawer');
    const ci = e.target.closest('.chat-item');
    if (ci && drawerOpen) { mode = 'item'; item = ci; }
    else if (!drawerOpen && sx < 28 && !e.target.closest('dialog')) mode = 'open';
    else if (drawerOpen && e.target.closest('#sidebar, .scrim, #scrim')) mode = 'close';
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (!mode) return;
    const t = e.touches[0]; dx = t.clientX - sx; const dy = t.clientY - sy;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) { if (item) item.style.transform = ''; mode = null; return; }
    if (mode === 'item' && dx < 0) { item.style.transition = 'none'; item.style.transform = `translateX(${Math.max(dx, -110)}px)`; item.classList.toggle('swiping', dx < -60); }
  }, { passive: true });
  addEventListener('touchend', () => {
    if (mode === 'open' && dx > 60) openDrawer();
    if (mode === 'close' && dx < -60) closeDrawer();
    if (mode === 'item' && item) {
      item.style.transition = ''; item.style.transform = ''; item.classList.remove('swiping');
      if (dx < -80) { const id = item.dataset.id; setTimeout(() => deleteChat(id), 50); }
    }
    mode = null; item = null;
  }, { passive: true });
})();


/* ================= folders ================= */
const folderNames = () => [...new Set(S.chats.map(c => c.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b));
function renderFolderBar(visible) {
  const bar = $('folderBar'), names = [...new Set(visible.map(c => c.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (P.folder && !names.includes(P.folder)) { P.folder = ''; saveP('folder'); }
  if (!names.length) { bar.hidden = true; bar.innerHTML = ''; return; }
  bar.hidden = false;
  bar.innerHTML = [['', 'All'], ...names.map(n => [n, n])].map(([v, l]) => `<button type="button" class="fchip${P.folder === v ? ' on' : ''}" data-folder="${esc(v)}">${v ? '📁 ' : ''}${esc(l)}</button>`).join('');
}
$('folderBar').addEventListener('click', e => { const b = e.target.closest('[data-folder]'); if (!b) return; P.folder = b.dataset.folder; saveP('folder'); renderChatList(); });

/* ================= share links ================= */
const shareUrl = c => `${location.origin}/share.html?id=${c.shareId}`;
const shareText = t => stripMemory(t || '').replace(/```photo-edit[\s\S]*?```/g, '_🎨 Photo edit applied in Alfred_');
async function shareChat(c) {
  if (!confirm('Create a read-only link to this chat?\n\nAnyone with the link can read it, including any photos in it. It shows the chat as it is right now. You can stop sharing any time.')) return;
  try {
    const body = { title: c.title, messages: c.messages.filter(m => !m.error && !m.queued).map(m => ({ role: m.role, text: m.role === 'user' ? m.text : shareText(m.text), atts: (m.atts || []).map(a => ({ kind: a.kind, name: a.name, thumb: a.thumb })) })) };
    const r = await api('/api/share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Could not create the link');
    c.shareId = j.id; c.updated = Date.now(); saveChats(); renderChatList(); copyShare(c);
  } catch (e) { toast(e.message, 'err', 4000); }
}
async function copyShare(c) {
  const url = shareUrl(c);
  if (navigator.share && isTouch) { try { await navigator.share({ title: c.title, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copyText(url, null); toast('Share link copied', 'ok', 2000);
}
async function unshareChat(c) {
  if (!confirm('Stop sharing? The link will stop working for everyone.')) return;
  try { await api(`/api/share?id=${encodeURIComponent(c.shareId)}`, { method: 'DELETE' }); } catch {}
  delete c.shareId; c.updated = Date.now(); saveChats(); renderChatList(); toast('Link removed', 'ok', 1600);
}

/* ================= side panel ================= */
let panelData = null;
function openPanel(d) {
  panelData = d; const p = $('panel');
  $('pnTitle').textContent = d.code != null ? (d.lang || 'Code') : (d.title || 'Reply');
  $('pnBody').className = 'pn-body' + (d.code != null ? ' is-code' : ' md');
  $('pnBody').innerHTML = d.code != null ? `<pre><code>${esc(d.code)}</code></pre>` : md(d.md);
  p.hidden = false; app.classList.add('with-panel'); $('pnBody').scrollTop = 0;
}
function closePanel() { if ($('panel').hidden) return; $('panel').hidden = true; app.classList.remove('with-panel'); panelData = null; }
$('pnClose').addEventListener('click', closePanel);
$('pnCopy').addEventListener('click', e => panelData && copyText(panelData.code ?? panelData.md, e.currentTarget));
$('pnDl').addEventListener('click', () => {
  if (!panelData) return;
  const ext = { python: 'py', py: 'py', javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', html: 'html', css: 'css', json: 'json', bash: 'sh', sh: 'sh', shell: 'sh', sql: 'sql', java: 'java', go: 'go', rust: 'rs', c: 'c', cpp: 'cpp', yaml: 'yaml', yml: 'yml', markdown: 'md', md: 'md' }[(panelData.lang || '').toLowerCase()] || (panelData.code != null ? 'txt' : 'md');
  const text = panelData.code ?? panelData.md;
  download(new Blob([text + '\n'], { type: 'text/plain' }), (panelData.code != null ? 'code' : docName(text)) + '.' + ext);
});

/* ================= command palette (⌘K / Ctrl+K) ================= */
let palItems = [], palSel = 0;
function palActions() {
  return [
    ['➕', 'New chat', () => newChat()],
    ['⚙️', 'Settings', () => $('openSettings').click()],
    ['🌐', P.web ? 'Web: switch to Auto' : 'Web: always search', () => $('webChip').click()],
    ['💡', P.think ? 'Think: turn off' : 'Think: turn on', () => $('thinkChip').click()],
    ['🌓', 'Switch theme', () => $('themeBtn').click()],
    ['🔤', 'Text size: larger', () => { P.textSize = { s: 'm', m: 'l', l: 'xl', xl: 'xl' }[P.textSize] || 'l'; saveP('textSize'); applyTextSize(); }],
    ['🔤', 'Text size: smaller', () => { P.textSize = { xl: 'l', l: 'm', m: 's', s: 's' }[P.textSize] || 'm'; saveP('textSize'); applyTextSize(); }],
    ['📝', 'Saved prompts', () => openSettingsAt('promptsField')],
    ['🧠', 'What Alfred remembers', () => openSettingsAt('memoryList')],
    ['🛎️', 'Take the tour', () => maybeTour(true)],
  ];
}
function openPalette() {
  const d = $('palette'); if (d.open) return;
  $('palInput').value = ''; palSel = 0; palRender(); d.showModal(); $('palInput').focus();
}
function palRender() {
  const q = $('palInput').value.trim().toLowerCase();
  const acts = palActions().filter(([, l]) => !q || l.toLowerCase().includes(q)).map(([i, l, fn]) => ({ icon: i, label: l, run: fn, kind: 'Action' }));
  const chats = S.chats.filter(c => c.messages.length && (!q || c.title.toLowerCase().includes(q) || c.messages.some(m => (m.text || '').toLowerCase().includes(q))))
    .sort((a, b) => b.updated - a.updated).slice(0, q ? 12 : 6).map(c => ({ icon: c.pinned ? '📌' : '💬', label: c.title, run: () => openChat(c.id), kind: c.folder || 'Chat' }));
  palItems = q ? [...chats, ...acts] : [...acts.slice(0, 5), ...chats, ...acts.slice(5)];
  palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  $('palList').innerHTML = palItems.length ? palItems.map((it, i) => `<button type="button" class="pal-item${i === palSel ? ' on' : ''}" data-i="${i}"><span class="pi">${it.icon}</span><span class="pl">${esc(it.label)}</span><span class="pk">${esc(it.kind)}</span></button>`).join('') : '<div class="sl-empty">Nothing found</div>';
  $('palList').querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}
function palRun(i) { const it = palItems[i]; if (!it) return; $('palette').close(); it.run(); }
$('palInput').addEventListener('input', () => { palSel = 0; palRender(); });
$('palInput').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palItems.length) % Math.max(1, palItems.length); palRender(); }
  if (e.key === 'Enter') { e.preventDefault(); palRun(palSel); }
});
$('palList').addEventListener('click', e => { const b = e.target.closest('.pal-item'); if (b) palRun(+b.dataset.i); });
$('palette').addEventListener('click', e => { if (e.target === $('palette')) $('palette').close(); });

/* light haptic on taps of buttons, chips and chat items */
document.addEventListener('click', e => {
  if (!e.isTrusted) return;
  if (e.target.closest('button, [role="button"], .chat-item, .fu-chip, a.btn, .menu a, summary')) Haptic.light();
}, true);

/* iPhone: a real finger tap on a native switch still gives a Taptic tap (programmatic ones are blocked
   since iOS 26.5). So an invisible switch sits over the Send/Stop button and passes the tap on. */
(() => {
  const probe = document.createElement('input');
  if (!isTouch || typeof navigator.vibrate === 'function' || !('switch' in probe)) return;
  const btn = $('send'), wrap = document.createElement('span');
  wrap.className = 'send-wrap'; btn.before(wrap); wrap.appendChild(btn);
  const sw = document.createElement('input');
  sw.type = 'checkbox'; sw.setAttribute('switch', ''); sw.className = 'send-switch'; sw.tabIndex = -1; sw.setAttribute('aria-hidden', 'true');
  wrap.appendChild(sw);
  const sync = () => { sw.style.pointerEvents = btn.disabled || !P.haptics ? 'none' : 'auto'; };
  new MutationObserver(sync).observe(btn, { attributes: true, attributeFilter: ['disabled'] });
  sync(); $('hapticsOn').addEventListener('change', sync);
  sw.addEventListener('click', e => { e.stopPropagation(); if (!btn.disabled) btn.click(); });
})();
