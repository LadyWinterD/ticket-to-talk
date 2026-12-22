// Ticket to Talk: the full-page app inside the Jira project (Custom UI).
//
// Three views:
//   - My Tickets & Wall (default): pick one of your tickets, see how to start and who to ask
//     (why them, how they can help, their related tickets, a question to copy), then browse the
//     cross-department colleague wall (current and recent tickets, AI title, recent Jira activity).
//   - 1-Min Meeting Warm-Up: a 60-second icebreaker with three games, for the start of a meeting.
//   - My AI Card: review and edit your own card.
//
// Plain JavaScript, no framework: state lives in the object S, render() rebuilds the page from it,
// and one delegated click handler reads data-action attributes. All text from Jira or the AI is
// escaped with esc() before it is put into HTML.

import { invoke, router, view, rovo } from '@forge/bridge';

// ---------- state ----------
const tzOffsetMin = new Date().getTimezoneOffset();
const S = {
  tab: 'tickets', // 'tickets' | 'warm' | 'mycard'
  error: null,
  // my tickets + starter
  tickets: null, selectedKey: null, starters: {}, starterBusy: false,
  // wall
  wall: null, dept: 'All', team: 'All', query: '', aiBusy: false,
  // my card
  myOpen: false, my: null, form: null, saving: false, saved: false, rewriting: false, rewriteError: null,
  // warm-up
  warmData: null, projects: null, projectKey: null, pickOpen: false, switching: false,
  warm: null, // { started, left, ended, selected:Set, game, card, cardLeft, revealed, timeUp }
};

const app = document.getElementById('app');
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (n) => esc(String(n || '?').split(/[\s.+@]+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join(''));
const firstName = (n) => String(n || '').split(/[\s.+@]+/)[0];
const pad = (n) => String(n).padStart(2, '0');

// Soft department colours: background + text, always as a pair so dark mode stays readable.
const DEPT_COLORS = {
  // Engineering blue, Design purple, Product green, Marketing amber, Support rose (soft background, dark text).
  Engineering: ['#E6EFFF', '#1F4596'], Design: ['#F1E9FF', '#5B2EA6'], Product: ['#E3F5EA', '#1D6440'],
  Marketing: ['#FFF1D6', '#7A4B00'], Sales: ['#DDF3F6', '#146572'], Support: ['#FFE7EC', '#9C2443'],
  Legal: ['#E8EAED', '#3D4654'], Finance: ['#DDF3F6', '#146572'], People: ['#FBE4DF', '#9B3B2B'],
  Operations: ['#EEF3DA', '#56661A'],
};
const deptVars = (d) => {
  const [bg, fg] = DEPT_COLORS[d] || ['#EEF0F3', '#44546F'];
  return `--dbg:${bg};--dfg:${fg}`;
};

const TAG_IDEAS = ['☕ Coffee first', '🎧 Music on', '🐶 Dog person', '🐱 Cat person', '🏃 Runner', '📚 Bookworm', '🎮 Gamer', '🌱 Plant parent', '🍜 Foodie', '✈️ Traveller', '🧩 Puzzle fan', '🎨 Doodler'];

const ICON = {
  logo: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h11a2 2 0 012 2v6a2 2 0 01-2 2H9l-4 3v-3H4a2 2 0 01-2-2V8a2 2 0 012-2z"/><path d="M17 9h3a2 2 0 012 2v5a2 2 0 01-2 2h-1v3l-3-3"/></svg>',
  wall: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="7" height="8" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="15" width="7" height="6" rx="1.5"/></svg>',
  warm: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></svg>',
  card: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.5 16.5c.6-1.6 2-2.5 3.5-2.5s2.9.9 3.5 2.5M14 10h4M14 13.5h3"/></svg>',
  spark: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>',
  search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  link: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/></svg>',
  refresh: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M20 12a8 8 0 11-2.3-5.7M20 4v5h-5"/></svg>',
  people: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14c2.8 0 5 2.2 5 5"/></svg>',
  shield: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>',
  ticket: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 012-2h11a2 2 0 012 2v1.5a1.5 1.5 0 000 3V13a2 2 0 01-2 2H9l-4 3.5V15a2 2 0 01-2-2v-1.5a1.5 1.5 0 000-3z"/></svg>',
  clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  chat: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/></svg>',
  check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  copy: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/></svg>',
};

// ---------- Ask AI: opens the Rovo sidebar with our own agent and a ready prompt ----------
const AGENT = { type: 'forge', agentName: 'Ticket to Talk', agentKey: 'team-context-agent' };
let rovoOn = false;
rovo.isEnabled().then((on) => { rovoOn = !!on; render(); }).catch(() => {});
const askAI = (prompt) => rovo.open({ ...AGENT, prompt }).catch(() => {});

// ---------- data loading ----------
// Every list loads twice when needed: 'cached' first (instant), then 'generate' if the AI cache was cold.
async function loadWall(mode = 'cached') {
  try {
    S.wall = await invoke('getWall', { tzOffsetMin, mode });
  } catch (e) { S.error = String(e); }
  render();
  if (mode === 'cached' && S.wall?.ai?.pending) {
    S.aiBusy = true; render();
    try { S.wall = await invoke('getWall', { tzOffsetMin, mode: 'generate' }); } catch (e) { /* keep plain cards */ }
    S.aiBusy = false; render();
  }
}

async function refreshAI() {
  S.aiBusy = true; render();
  try { S.wall = await invoke('getWall', { tzOffsetMin, mode: 'refresh' }); } catch (e) { /* keep old cards */ }
  S.aiBusy = false;
  S.warmData = null; // warm-up picks up the new AI facts next time
  render();
}

async function loadMy() {
  S.my = await invoke('getMyCard', { tzOffsetMin, mode: 'cached' });
  const p = S.my.profile;
  const d = S.my.draft;
  // The form starts from what the owner saved; otherwise from the AI draft.
  S.form = {
    dept: p?.dept || d.dept || '',
    tags: p?.tags?.length ? [...p.tags] : (d.tags || []).slice(0, 2),
    style: p?.style || d.style || '',
    busy: p?.busy || d.busy || '',
    tone: p?.tone || 'casual',
    share: !!p?.share,
  };
  render();
}

async function loadWarm(projectKey) {
  try {
    S.warmData = await invoke('getWarm', { tzOffsetMin, projectKey, mode: 'generate' });
    S.projectKey = S.warmData.projectKey;
  } catch (e) { S.error = String(e); }
  render();
}

async function loadProjects() {
  try { S.projects = await invoke('listProjects'); } catch (e) { S.projects = []; }
  render();
}

// ---------- header ----------
function header() {
  const tab = (id, icon, label) => `<button class="tab ${S.tab === id ? 'on' : ''}" data-action="tab" data-tab="${id}">${icon}<span>${label}</span></button>`;
  const askPrompt = S.tab === 'warm'
    ? `Warm up my meeting with the ${S.projectKey || S.wall?.projectKey || ''} team.`
    : `Who in the ${S.wall?.projectKey || ''} project works on things close to my work, and how could I start a conversation?`;
  return `<header class="top">
    <div class="brand"><div class="logo">${ICON.logo}</div><div><b>Ticket to Talk</b><span>From tickets to conversations</span></div></div>
    <nav class="tabs" aria-label="Ticket to Talk">${tab('tickets', ICON.wall, 'My Tickets &amp; Wall')}${tab('warm', ICON.warm, '1-Min Meeting Warm-Up')}</nav>
    <div class="topright">
      ${rovoOn ? `<button class="btn ghost" data-action="ask-ai" data-prompt="${esc(askPrompt)}">${ICON.spark}<span>Ask AI</span></button>` : ''}
      <button class="btn navy" aria-pressed="${S.tab === 'mycard'}" data-action="tab" data-tab="mycard">${ICON.card}<span>My AI Card</span></button>
    </div>
  </header>`;
}

// ---------- Colleague Wall ----------
function cardHTML(c, { preview = false } = {}) {
  const tags = (c.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  const deptLabel = c.dept || 'Team member';
  const meta = c.edited ? '✎ Written by them' : (c.isNew ? '🌱 New here' : 'AI draft from Jira activity');
  const isMe = S.wall && c.id === S.wall.me;
  // Wall cards are profile-card triggers (except your own card and the preview).
  const trigger = !preview && !isMe
    ? `tabindex="0" role="button" data-person="${esc(c.id)}" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(`${c.name}, ${c.dept || 'team member'}. Open profile card.`)}"`
    : '';
  return `<article class="ccard ${isMe ? 'me' : ''} ${trigger ? 'trig' : ''}" style="${deptVars(c.dept)}" ${trigger}>
    <div class="cstripe"></div>
    <div class="chead">
      <div class="cav">${initials(c.name)}</div>
      <div class="cwho"><div class="cname">${esc(c.name)}${isMe ? ' <span class="you">You</span>' : ''}</div>
        <span class="dept">${esc(deptLabel)}${c.deptGuessed ? '<i> · AI guess</i>' : ''}</span></div>
    </div>
    ${tags ? `<div class="tags">${tags}</div>` : ''}
    <div class="csec"><h4>Work style</h4><p>${esc(c.style || '…')}</p></div>
    <div class="csec"><h4>Lately</h4><p>${esc(c.busy || '…')}</p></div>
    ${c.ties ? `<div class="ties">${ICON.link}<span>${esc(c.ties.text)}</span></div>` : ''}
    <div class="cfoot"><span>${esc(meta)}</span>${isMe && !preview ? '<button class="linkbtn" data-action="my-open">Edit my card</button>' : ''}</div>
  </article>`;
}

// "12 min ago", "1 hr ago", "3 days ago" from an ISO time.
function timeAgo(iso) {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr${h > 1 ? 's' : ''} ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d > 1 ? 's' : ''} ago`;
  const mo = Math.round(d / 30);
  return `${mo} month${mo > 1 ? 's' : ''} ago`;
}

// The first sentence only: wall cards show one short line.
const oneLine = (s) => { const t = String(s || '').trim(); const m = t.match(/^.*?[.!?](\s|$)/); return (m ? m[0] : t).trim(); };

// Status pill colour from the Jira status name.
function statusPill(t) {
  const n = String(t.status || '').toLowerCase();
  const cls = t.done ? 's-done' : n.includes('review') ? 's-review' : n.includes('progress') ? 's-prog' : 's-todo';
  return `<span class="wstat ${cls}">${esc(t.status || 'To Do')}</span>`;
}

const ACT_LABEL = { created: 'Created', commented: 'Commented on', finished: 'Finished' };

// One colleague card on the wall: who they are, what they work on now and lately, and recent Jira activity.
function wallCardHTML(c) {
  const activity = (c.activity || []).slice(0, 3).map((a) => `<li><span class="adot ${esc(a.kind)}"></span>
    <span>${esc(ACT_LABEL[a.kind] || 'Updated')} <a href="/browse/${esc(a.key)}" data-issue="${esc(a.key)}" title="${esc(a.summary)}">${esc(a.key)}</a> <span class="atitle">${esc(a.summary)}</span></span>
    <span class="aago">${esc(timeAgo(a.at))}</span></li>`).join('');
  return `<article class="wcard" style="${deptVars(c.dept)}">
    <div class="wtop"><span class="dept">${esc(c.dept || 'Team member')}</span><span class="wago">Active ${esc(timeAgo(c.lastActive))}</span></div>
    <div class="wwho"><span class="cav">${initials(c.name)}</span>
      <div><div class="wname">${esc(c.name)}</div><span class="wtitle">${ICON.spark} ${esc(c.title)}</span></div></div>
    ${c.teams?.length ? `<div class="gteams" title="Atlassian teams from Teamwork Graph">${c.teams.map((t) => `<span class="gteam">${ICON.people}${esc(t)}</span>`).join('')}</div>` : ''}
    <p class="wbusy">${esc(oneLine(c.busy))}</p>
    <div class="wsec"><h5>Working on now</h5>${c.latest ? ticketRow(c.latest) : '<div class="small muted">No open ticket right now</div>'}</div>
    ${c.recentWorked ? `<div class="wsec"><h5>Recently worked on</h5>${ticketRow(c.recentWorked, timeAgo(c.recentWorked.at))}</div>` : ''}
    ${activity ? `<div class="wsec"><h5>Recent activity in Jira</h5><ul class="alist">${activity}</ul></div>` : ''}
    ${patternsHTML(c, 2)}
  </article>`;
}

function wallView() {
  if (!S.wall) return '<div class="loading">Reading your team’s recent Jira work…</div>';
  const w = S.wall;
  const depts = ['All', ...w.departments.filter((d) => w.cards.some((c) => c.id !== w.me && c.dept === d))];
  const q = S.query.trim().toLowerCase();
  // Department filter and search stack. Search covers names, titles, work and ticket keys.
  // The wall is for teammates only: your own card lives under My AI Card.
  const others = w.cards.filter((c) => c.id !== w.me);
  const shown = others.filter((c) => {
    if (S.dept !== 'All' && c.dept !== S.dept) return false;
    if (S.team !== 'All' && !(c.teams || []).includes(S.team)) return false;
    if (!q) return true;
    return [c.name, c.dept, c.title, c.busy, c.latest?.key, c.latest?.summary, ...(c.tags || []), ...(c.teams || [])].join(' ').toLowerCase().includes(q);
  });
  // Most recently active first, your own card last.
  shown.sort((a, b) => (a.id === w.me) - (b.id === w.me) || new Date(b.lastActive || 0) - new Date(a.lastActive || 0));
  const chips = depts.map((d) => `<button class="wchip ${S.dept === d ? 'on' : ''}" aria-pressed="${S.dept === d}" data-action="dept" data-dept="${esc(d)}" style="${d === 'All' ? '' : deptVars(d)}">${esc(d)}</button>`).join('');
  // Atlassian teams (Teamwork Graph) that at least one teammate belongs to. Hidden when there are none.
  const teamNames = [...new Set(others.flatMap((c) => c.teams || []))].sort();
  const teamSelect = teamNames.length
    ? `<label class="tsel">Team <select id="f-team" aria-label="Filter by Atlassian team"><option value="All">All teams</option>${teamNames.map((t) => `<option ${S.team === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`
    : '';
  return `
    <div class="wallhead2">
      <div><h2>Cross-Department Colleague Wall</h2><p>See what teammates are working on and how they like to collaborate.</p></div>
      <span class="wcount" aria-live="polite">${shown.length} colleague${shown.length === 1 ? '' : 's'}</span>
    </div>
    <section class="wtools">
      ${teamSelect}
      <div class="wchips" role="group" aria-label="Filter by department">${chips}</div>
      <label class="search">${ICON.search}<input id="q" type="search" placeholder="Search people or tickets" value="${esc(S.query)}" aria-label="Search people or tickets"/></label>
    </section>
    ${shown.length
      ? `<div class="wgrid">${shown.map(wallCardHTML).join('')}</div>`
      : '<div class="empty"><b>No colleagues match these filters.</b><br/><button class="btn navy sm" style="margin-top:12px" data-action="clear-filters">Clear filters</button></div>'}`;
}

// ---------- My card (owner editor) ----------
function previewCard() {
  const f = S.form;
  const me = S.wall?.cards.find((c) => c.id === S.wall.me) || {};
  return cardHTML({ ...me, id: S.my.me, name: S.my.name, dept: f.dept, deptGuessed: false, tags: f.tags, style: f.style, busy: f.busy, edited: f.share, isNew: false }, { preview: true });
}

function myCardPanel() {
  if (!S.my || !S.form) return '<section class="mypanel"><div class="loading">Loading your card…</div></section>';
  const f = S.form;
  const suggestions = [...new Set([...(S.my.draft.tags || []), ...TAG_IDEAS])];
  return `<section class="mypanel">
    <div class="myhead"><div><h2>My AI Card</h2><p class="muted">The AI drafted this from your Jira activity. Edit anything. Teammates see your version only when sharing is on.</p></div></div>
    ${S.my.isNew ? '<div class="note">🌱 You are new here. Add two interest tags so teammates have something to say hi about.</div>' : ''}
    <div class="mygrid">
      <div class="mypreview"><div class="small muted plabel">Preview: what teammates see</div><div id="mypreview">${previewCard()}</div></div>
      <div class="myform">
        <label class="field"><span>Department</span>
          <select id="f-dept"><option value="">Not set</option>${S.my.departments.map((d) => `<option ${f.dept === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
        <div class="field"><span>Interest tags <i>(pick up to 2)</i></span>
          <div class="tagpick">${suggestions.map((t) => `<button class="tp ${f.tags.includes(t) ? 'on' : ''}" data-action="tag" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
          <div class="addtag"><input id="f-newtag" maxlength="24" placeholder="Or type your own, e.g. 🧗 Climber"/><button class="btn outline sm" data-action="tag-add">Add</button></div></div>
        <label class="field"><span>Work style</span><textarea id="f-style" rows="2" maxlength="240">${esc(f.style)}</textarea></label>
        <label class="field"><span>What I'm busy with</span><textarea id="f-busy" rows="2" maxlength="240">${esc(f.busy)}</textarea></label>
        <div class="field"><span>Tone</span>
          <div class="seg"><button class="${f.tone === 'casual' ? 'on' : ''}" data-action="tone" data-tone="casual">😄 Casual &amp; fun</button><button class="${f.tone === 'professional' ? 'on' : ''}" data-action="tone" data-tone="professional">💼 Professional</button></div>
          <button class="btn outline sm" data-action="rewrite" ${S.rewriting ? 'disabled' : ''}>${ICON.spark}<span>${S.rewriting ? 'Rewriting…' : 'Rewrite with AI in this tone'}</span></button>
          ${S.rewriteError ? `<div class="small err">${esc(S.rewriteError)}</div>` : ''}</div>
        <div class="sharerow"><div><b>Show my card to teammates</b><div class="small muted">Off: teammates see the AI draft. On: they see your version above.</div></div>
          <button class="switch ${f.share ? 'on' : ''}" role="switch" aria-checked="${f.share}" aria-label="Show my card to teammates" data-action="share"></button></div>
        <div class="saverow"><button class="btn navy" data-action="save" ${S.saving ? 'disabled' : ''}>${S.saving ? 'Saving…' : 'Save my card'}</button>${S.saved ? '<span class="small ok">Saved ✓</span>' : ''}</div>
      </div>
    </div>
  </section>`;
}

// Update only the preview while typing, so the text box keeps focus.
function updatePreview() {
  const el = document.getElementById('mypreview');
  if (el) el.innerHTML = previewCard();
}

// ---------- My Tickets: your tickets, starter ideas, who can help ----------
// ---------- ticket filters (remembered in this browser) ----------
const DEFAULT_FILTERS = { role: 'assigned', sprint: 'current', status: ['todo', 'progress'] };
const FILTER_KEY = 't2t:ticketFilters';
function readFilters() {
  try {
    const { role, sprint, status } = JSON.parse(localStorage.getItem(FILTER_KEY) || '{}');
    return { ...DEFAULT_FILTERS, ...(role && { role }), ...(sprint && { sprint }), ...(Array.isArray(status) && status.length && { status }) };
  } catch (e) { return { ...DEFAULT_FILTERS }; }
}
function saveFilters() {
  try { localStorage.setItem(FILTER_KEY, JSON.stringify(S.filters)); } catch (e) { /* storage blocked: just not remembered */ }
}
S.filters = readFilters();
S.tmeta = { hasSprints: false };
S.fmenu = null; // which filter menu is open: 'sprint' | 'status' | 'role' | 'saved'

const ROLE_LABEL = { assigned: 'Assigned to me', reported: 'Reported by me', watching: 'Watching', any: 'Any of these' };
const SPRINT_LABEL = { current: 'Current sprint', next: 'Next sprint', backlog: 'Backlog', any: 'Any sprint' };
const STATUS_LABEL = { todo: 'To Do', progress: 'In Progress', done: 'Done' };

async function loadTickets() {
  S.ticketsLoading = true; render();
  try {
    const r = await invoke('getMyTickets', { tzOffsetMin, filters: S.filters });
    S.tickets = r.tickets;
    S.filters = { ...S.filters, ...r.filters };
    S.tmeta = { hasSprints: r.hasSprints };
    // Keep the selected ticket when it is still in the list, otherwise select the first one.
    if (!S.tickets.some((t) => t.key === S.selectedKey)) S.selectedKey = S.tickets[0]?.key || null;
  } catch (e) { S.tickets = []; }
  S.ticketsLoading = false;
  render();
  if (S.selectedKey) loadStarter(S.selectedKey);
}

function setFilters(patch) {
  S.filters = { ...S.filters, ...patch };
  saveFilters();
  loadTickets();
}

// One small dropdown button + its menu. Options: [value, label]. multi = checkboxes.
function filterButton(id, label, value, options, multi = false) {
  const open = S.fmenu === id;
  const menu = open ? `<div class="fmenu" role="${multi ? 'group' : 'listbox'}" aria-label="${esc(label)}">${options.map(([v, l]) => {
    const on = multi ? value.includes(v) : value === v;
    return `<button class="fopt ${on ? 'on' : ''}" role="${multi ? 'checkbox' : 'option'}" aria-${multi ? 'checked' : 'selected'}="${on}" data-action="fset" data-f="${id}" data-v="${esc(v)}">
      <span class="fbox ${multi ? '' : 'round'}">${on ? '✓' : ''}</span><span>${esc(l)}</span></button>`;
  }).join('')}</div>` : '';
  const shown = multi ? (value.length === options.length ? 'All' : value.map((v) => options.find((o) => o[0] === v)?.[1]).join(', ')) : options.find((o) => o[0] === value)?.[1];
  return `<div class="fwrap"><button class="fbtn ${open ? 'open' : ''}" aria-haspopup="true" aria-expanded="${open}" data-action="fmenu" data-f="${id}">
    <span class="fl">${esc(label)}:</span> <b>${esc(shown || 'Any')}</b>${ICON.chev}</button>${menu}</div>`;
}

function filterBar() {
  const f = S.filters;
  const isDefault = f.role === DEFAULT_FILTERS.role && f.sprint === DEFAULT_FILTERS.sprint && f.status.join() === DEFAULT_FILTERS.status.join();
  return `<div class="fbar">
    ${S.tmeta.hasSprints ? filterButton('sprint', 'Sprint', f.sprint, Object.entries(SPRINT_LABEL)) : ''}
    ${filterButton('status', 'Status', f.status, Object.entries(STATUS_LABEL), true)}
    ${filterButton('role', 'Role', f.role, Object.entries(ROLE_LABEL))}
    <button class="linkbtn" data-action="fclear" ${isDefault ? 'disabled' : ''}>Clear filters</button></div>`;
}

// Starter for one ticket: 'cached' first (instant), then 'generate' if the AI text was cold.
async function loadStarter(key, refresh = false) {
  if (!refresh && S.starters[key] && !S.starters[key].pending) return;
  try {
    if (!refresh) {
      S.starters[key] = await invoke('getStarter', { tzOffsetMin, issueKey: key, mode: 'cached' });
      render();
    }
    if (refresh || S.starters[key].pending) {
      S.starterBusy = true; render();
      S.starters[key] = await invoke('getStarter', { tzOffsetMin, issueKey: key, mode: refresh ? 'refresh' : 'generate' });
    }
  } catch (e) {
    S.starters[key] = { error: 'Could not load suggestions for this ticket.', ideas: [], helpers: [] };
  }
  S.starterBusy = false;
  render();
}

const cardById = (id) => S.wall?.cards.find((c) => c.id === id);
const selectedTicket = () => S.tickets?.find((t) => t.key === S.selectedKey) || null;

const statusClass = (cat) => (cat === 'done' ? 's-done' : cat === 'indeterminate' ? 's-prog' : 's-todo');

// A linked ticket row: key, title, status, and an optional note (role / when).
const ticketRow = (x, note) => `<a class="trow" href="/browse/${esc(x.key)}" data-issue="${esc(x.key)}" title="${esc(`${x.key} ${x.summary}`)}">
  ${ICON.ticket}<b>${esc(x.key)}</b><span class="tsum">${esc(x.summary)}</span>${x.status ? statusPill(x) : ''}</a>${note ? `<div class="tnote">${esc(note)}</div>` : ''}`;

// "Work patterns": only facts measured from Jira, each with what it is based on.
function patternsHTML(c, limit = 3) {
  const items = (c.habits || []).slice(0, limit);
  if (!items.length) return '';
  return `<div class="wsec"><h5>Work patterns · from Jira</h5><ul class="habits">${items.map((h) => `<li>${ICON[h.icon] || ''}<span>${esc(h.text)}${h.basis ? ` <i class="basis">(${esc(h.basis)})</i>` : ''}</span></li>`).join('')}</ul></div>`;
}

// Teamwork Graph block: their Atlassian teams, related Confluence pages, related work in other projects.
// Hidden when the graph has nothing for this person.
function graphHTML(g) {
  if (!g || (!g.teams?.length && !g.docs?.length && !g.otherProjects?.length)) return '';
  return `<div class="hsec graph"><h5>${ICON.link} Across your organization · Teamwork Graph</h5>
    ${g.teams?.length ? `<div class="gteams">${g.teams.map((t) => `<span class="gteam">${ICON.people}${esc(t)}</span>`).join('')}</div>` : ''}
    ${g.docs?.length ? `<div class="gsub">Related pages they wrote</div>${g.docs.map((d) => `<div class="gdoc">📄 ${esc(d.title)}</div>`).join('')}` : ''}
    ${g.otherProjects?.length ? `<div class="gsub">Similar work in other projects</div><div class="rlist">${g.otherProjects.map((w) => ticketRow(w, w.project)).join('')}</div>` : ''}
  </div>`;
}

// "Who can help": three compact cards in a row (avatar, name, department, one reason).
// Clicking a card opens its details in one panel under the row; clicking it again closes it.
function helpersHTML(st) {
  const hs = (st?.helpers || []).filter((h) => cardById(h.id));
  if (!hs.length) return '<div class="small muted">Looking for teammates who worked on something similar…</div>';
  const cards = hs.map((h) => {
    const c = cardById(h.id);
    const on = S.openHelper === h.id;
    return `<button class="hcard ${on ? 'on' : ''}" style="${deptVars(c.dept)}" data-action="toggle-helper" data-id="${esc(h.id)}" aria-expanded="${on}" aria-controls="hdetail">
      <span class="hcrow"><span class="cav">${initials(c.name)}</span>
        <span class="hcwho"><b>${esc(c.name)}</b><span class="dept">${esc(c.dept || 'Team member')}</span></span></span>
      <span class="wtitle">${ICON.spark} ${esc(c.title)}</span>
      <span class="hcwhy">${esc(h.help || h.reason)}</span></button>`;
  }).join('');
  const h = hs.find((x) => x.id === S.openHelper);
  let detail = '';
  if (h) {
    const c = cardById(h.id);
    const related = (h.related || []).length
      ? `<div class="hsec"><h5>Related tickets they worked on</h5>
          ${h.pastWork ? `<p class="hpast">${esc(h.pastWork)}</p>` : ''}
          <div class="rlist">${h.related.map((r) => ticketRow(r, `${r.role} · ${r.when}`)).join('')}</div></div>`
      : '';
    detail = `<div class="hdetail" id="hdetail" style="${deptVars(c.dept)}">
      <button class="iconbtn hdclose" data-action="toggle-helper" data-id="${esc(h.id)}" aria-label="Close details for ${esc(c.name)}">✕</button>
      ${related}
      ${c.latest ? `<div class="hsec"><h5>Working on now</h5>${ticketRow(c.latest)}</div>` : ''}
      ${graphHTML(h.graph)}
      ${patternsHTML(c)}
    </div>`;
  }
  return `<div class="hcards">${cards}</div>${detail}`;
}

function ticketsView() {
  if (!S.tickets) return '<div class="loading">Finding your recent tickets…</div>';
  const t = selectedTicket();
  const st = t ? S.starters[t.key] : null;
  const list = S.tickets.length
    ? S.tickets.map((x) => `<button class="tk ${x.key === S.selectedKey ? 'on' : ''}" aria-pressed="${x.key === S.selectedKey}" data-action="pick-ticket" data-key="${esc(x.key)}">
        <span class="tkrow"><span class="tkkey">${ICON.ticket}${esc(x.key)}</span><span class="stat ${statusClass(x.statusCategory)}">${esc(x.status)}</span></span>
        <span class="tktitle">${esc(x.summary)}</span></button>`).join('')
    : '<div class="fempty"><b>No tickets match these filters.</b><button class="btn navy sm" data-action="fclear">Clear filters</button></div>';

  let right = '<div class="loading">Pick a ticket.</div>';
  if (t) {
    const ideas = st?.ideas?.length
      ? `<ol class="ideas">${st.ideas.map((i) => `<li>${esc(i)}</li>`).join('')}</ol>`
      : '<div class="small muted">Thinking of a good first step…</div>';
    const helpers = helpersHTML(st);
    const note = S.starterBusy ? 'Writing AI suggestions…' : st?.error ? esc(st.error) : st?.ai ? 'AI suggestions from your Jira data' : 'Plain suggestions from your Jira data';
    // Header = the selected ticket itself (key + title); the link opens its full details in Jira.
    right = `<div class="rhead"><h2 class="rtitle"><span class="kpill">${esc(t.key)}</span><span class="rsum">${esc(t.summary)}</span></h2>
        <a class="linkbtn" href="/browse/${esc(t.key)}" data-issue="${esc(t.key)}">View details →</a>
        <button class="btn outline sm" data-action="refresh-starter" ${S.starterBusy ? 'disabled' : ''}>${ICON.refresh}<span>Refresh</span></button></div>
      <section class="ivory" aria-label="How to start ${esc(t.key)}"><h4>${ICON.spark} HOW TO START</h4>${ideas}</section>
      <section aria-label="Who can help with ${esc(t.key)}"><h4 class="lbl lblicon">${ICON.chat} WHO CAN HELP <span class="lblhint">· click a card for details</span></h4>
        <div class="helpers">${helpers || '<div class="small muted">Looking for teammates who worked on something similar…</div>'}</div></section>
      <div class="small muted">${note}</div>`;
  }
  return `<div class="workspace"><div class="wsleft"><h4 class="lbl">MY RECENT TICKETS</h4>${filterBar()}
      <div class="tklist ${S.ticketsLoading ? 'busy' : ''}" aria-busy="${!!S.ticketsLoading}">${list}</div></div><div class="wsright">${right}</div></div>
    <div class="wallwrap">${wallView()}</div>`;
}

// ---------- copying a question ----------
// Jira's app frame may block the clipboard API, so try it, then the older copy command.
// Only report "Copied" when one of them really worked; otherwise show the text to copy by hand.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    ta.remove();
    return ok;
  }
}
S.openHelper = null; // the "Who can help" card whose details are open
S.qIndex = {}; // which question is shown per helper
S.copied = {}; // per helper: 'ok' | 'manual'

// ---------- Meeting Warm-up ----------
const GAMES = {
  fact: { label: 'Fun Fact', desc: 'A light surprise about today’s attendees', icon: '✨', secs: 0 },
  guess: { label: 'Guess Who Wrote It', desc: 'An everyday Jira comment. Guess, then reveal', icon: '💬', secs: 30 },
  flash: { label: '10-Second Flash', desc: 'A quick question with three fun answers', icon: '⚡', secs: 10 },
};
const AV = ['av-a', 'av-b', 'av-c', 'av-d', 'av-e', 'av-f'];

// Facts about the people in this meeting (from real numbers) plus the AI facts whose names are all in the room.
function warmFacts() {
  const d = S.warmData;
  const ppl = d.people.filter((p) => S.warm.selected.has(p.id));
  if (!ppl.length) return [{ fact: 'Pick some attendees on the right to get facts about them.', host: '' }];
  const out = [];
  const done = ppl.reduce((s, p) => s + p.doneCount, 0);
  out.push({ fact: `${ppl.length} teammate${ppl.length > 1 ? 's are' : ' is'} here today, with ${done} issue${done === 1 ? '' : 's'} closed between you in the last two weeks.`, host: 'Quick round: what is one thing you finished that you are proud of?' });
  const owls = ppl.filter((p) => p.rhythm === 'Night owl').map((p) => firstName(p.name));
  const birds = ppl.filter((p) => p.rhythm === 'Early bird').map((p) => firstName(p.name));
  if (owls.length && birds.length) out.push({ fact: `This room has ${birds.length} early bird${birds.length > 1 ? 's' : ''} and ${owls.length} night owl${owls.length > 1 ? 's' : ''}. Someone is always awake.`, host: 'Early birds, what is your first-thing-in-the-morning ritual?' });
  const fast = ppl.filter((p) => p.replyMedianMin != null).sort((a, b) => a.replyMedianMin - b.replyMedianMin)[0];
  if (fast) out.push({ fact: `${firstName(fast.name)} usually replies to a comment within ${fast.replyMedianMin < 60 ? `${fast.replyMedianMin} minutes` : `${Math.round(fast.replyMedianMin / 60)} hours`}.`, host: `${firstName(fast.name)}, what is your secret for keeping up?` });
  const names = d.people.map((p) => p.name);
  for (const f of d.facts || []) {
    const mentioned = names.filter((n) => f.fact.includes(n) || f.fact.includes(firstName(n)));
    if (mentioned.every((n) => ppl.some((p) => p.name === n))) out.push(f);
  }
  return out;
}

function drawCard(game) {
  const w = S.warm;
  const d = S.warmData;
  w.game = game;
  w.revealed = false;
  w.timeUp = false;
  w.cardLeft = GAMES[game].secs;
  if (game === 'fact') w.card = pick(warmFacts());
  else if (game === 'flash') w.card = pick(d.prompts);
  else {
    const pool = (d.comments || []).filter((c) => w.selected.has(c.authorId));
    w.card = pool.length ? pick(pool) : { text: 'No light comments from these attendees yet. Try Fun Fact!', authorId: null };
    if (!w.card.authorId) w.cardLeft = 0;
  }
}

function initWarm() {
  const selected = S.warm?.selected || new Set(S.warmData.people.map((p) => p.id));
  S.warm = { started: false, ended: false, left: 60, selected, game: S.warm?.game || 'fact', card: null, cardLeft: 0, revealed: false, timeUp: false };
}

let timer = null;
function startWarm() {
  S.warm.started = true;
  S.warm.ended = false;
  S.warm.left = 60;
  drawCard(S.warm.game);
  clearInterval(timer);
  timer = setInterval(tick, 1000);
  render();
}

// One clock drives both the 60-second bar and the per-card timer (30 s guess, 10 s flash).
function tick() {
  const w = S.warm;
  if (!w || !w.started || w.ended || S.tab !== 'warm') return;
  w.left -= 1;
  if (w.left <= 0) { w.ended = true; clearInterval(timer); render(); return; }
  let full = false;
  if (w.cardLeft > 0) {
    w.cardLeft -= 1;
    if (w.cardLeft === 0) { w.timeUp = true; if (w.game === 'guess') w.revealed = true; full = true; }
  }
  if (full) { render(); return; }
  const bar = document.getElementById('bar');
  if (bar) bar.style.width = `${(w.left / 60) * 100}%`;
  const lt = document.getElementById('lefttext');
  if (lt) lt.textContent = `0:${pad(w.left)}`;
  const ct = document.getElementById('cardtime');
  if (ct) ct.textContent = `${w.cardLeft}s`;
}

function teamPicker() {
  const list = S.projects || [];
  const cur = list.find((p) => p.key === S.projectKey) || { key: S.projectKey || '', name: `${S.projectKey || ''} project` };
  const badge = (p) => `<span class="pk">${esc((p.key || '').slice(0, 2))}</span>`;
  const menu = S.pickOpen
    ? `<div class="pickmenu" role="listbox">${list.length ? list.map((p) => `<button class="pickitem ${p.key === cur.key ? 'on' : ''}" role="option" aria-selected="${p.key === cur.key}" data-action="pick-team" data-key="${esc(p.key)}">${badge(p)}<span>${esc(p.name)}</span>${p.key === cur.key ? '<span class="tick">✓</span>' : ''}</button>`).join('') : '<div class="small muted" style="padding:10px">Loading teams…</div>'}</div>`
    : '';
  return `<div class="picker"><button class="teampick" data-action="toggle-pick" aria-haspopup="listbox" aria-expanded="${!!S.pickOpen}">${badge(cur)}<b>${esc(S.switching ? 'Loading…' : cur.name)}</b>${ICON.chev}</button>${menu}</div>`;
}

function gameStage() {
  const w = S.warm;
  const g = GAMES[w.game];
  const c = w.card || {};
  let body = '';
  let actions = '';
  if (w.game === 'fact') {
    body = `<div class="stagetext">${esc(c.fact)}</div>${c.host ? `<div class="host">🎤 <b>Host line:</b> ${esc(c.host)}</div>` : ''}`;
  } else if (w.game === 'guess') {
    const who = S.warmData.people.find((p) => p.id === c.authorId)?.name;
    body = `<div class="stagetext">“${esc(c.text)}”</div>
      ${w.revealed && who ? `<div class="reveal">It was <b>${esc(who)}</b> on <a class="issue" data-issue="${esc(c.issue)}" href="/browse/${esc(c.issue)}">${esc(c.issue)}</a></div>` : ''}`;
    if (c.authorId && !w.revealed) actions += '<button class="sbtn coral" data-action="reveal">Reveal the author</button>';
  } else {
    body = `<div class="stagetext">${esc(c.q)}</div><div class="opts">${(c.options || []).map((o) => `<span class="opt">${esc(o)}</span>`).join('')}</div>`;
  }
  const timerChip = w.cardLeft > 0 ? `<span class="ctimer" id="cardtime">${w.cardLeft}s</span>` : (w.timeUp ? '<span class="ctimer up">Time’s up</span>' : '');
  return `<div class="stage">
    <div class="stagehead"><span class="gchip">${g.icon} ${g.label}</span>${timerChip}</div>
    ${body}
    <div class="stageact">${actions}<button class="sbtn light" data-action="another">Another one ↻</button></div>
  </div>`;
}

function warmView() {
  if (!S.warmData) return '<div class="loading">Getting today’s icebreakers ready…</div>';
  if (!S.warm) initWarm();
  const w = S.warm;
  const d = S.warmData;
  let left;
  if (!w.started || w.ended) {
    left = `<div class="hero">
      <div class="herotext">
        <span class="gchip">⏱ 60-second icebreaker</span>
        <h1>${w.ended ? 'Nice warm-up.<br>Time for the agenda.' : 'Break the ice<br>before the agenda.'}</h1>
        <p>${w.ended ? 'Run it again any time.' : 'Get the conversation going while everyone joins.'}</p>
        <button class="sbtn coral big" data-action="start" ${w.selected.size ? '' : 'disabled'}>▶ ${w.ended ? 'Run another 60 seconds' : 'Start the 60-second warm-up'}</button>
        ${w.selected.size ? '' : '<p class="small">Pick at least one attendee.</p>'}
      </div>
      <div class="bubbles" aria-hidden="true"><span class="b1">💬</span><span class="b2">☕</span><span class="b3">✨</span></div>
    </div>`;
  } else {
    left = `<div class="countdown">
      <div class="cdtrack"><div class="cdbar" id="bar" style="width:${(w.left / 60) * 100}%"></div></div>
      <span class="cdtext" id="lefttext">0:${pad(w.left)}</span>
      <button class="btn navy sm" data-action="end">End warm-up, start the meeting</button>
    </div>${gameStage()}`;
  }
  const games = `<div class="games">${Object.entries(GAMES).map(([k, x]) => `
    <button class="game ${w.game === k ? 'on' : ''}" data-action="game" data-game="${k}"><span class="gicon">${x.icon}</span><b>${x.label}</b><span>${x.desc}</span></button>`).join('')}</div>`;
  const all = d.people.length;
  const attendees = `<aside class="side">
    <div class="box">
      <div class="boxtitle">${ICON.people} Attendees</div>
      <div class="small muted">Pick a project team or select attendees one by one.</div>
      ${teamPicker()}
      <div class="selhead"><b>${w.selected.size} of ${all} selected</b>
        <button class="linkbtn" data-action="${w.selected.size === all ? 'none' : 'all'}">${w.selected.size === all ? 'Clear' : 'Import all project members'}</button></div>
      <div class="attlist">${d.people.map((p, i) => {
        const on = w.selected.has(p.id);
        return `<button class="att" data-action="att" data-id="${esc(p.id)}"><span class="av ${AV[i % AV.length]}">${initials(p.name)}</span>
          <span class="attname"><b>${esc(p.name)}</b><span>${esc(p.tag || p.rhythm)}</span></span><span class="cb ${on ? 'on' : ''}">${on ? '✓' : ''}</span></button>`;
      }).join('')}</div>
    </div>
    <div class="box"><div class="boxtitle sm">${ICON.shield} Safe to screen-share</div>
      <div class="small muted">Only light, everyday comments are used. Anything about customers, money, links, incidents or arguments is filtered out.</div></div>
  </aside>`;
  return `<div class="warmgrid"><div class="col">${left}${games}</div>${attendees}</div>`;
}

// ---------- render ----------
function render() {
  if (S.error) { app.innerHTML = `${header()}<div class="error">Something went wrong: ${esc(S.error)}</div>`; return; }
  const body = S.tab === 'tickets' ? ticketsView() : S.tab === 'warm' ? warmView() : myCardPanel();
  app.innerHTML = `${header()}<main class="main">${body}</main>`;
  if (S.focusSearch) {
    const q = document.getElementById('q');
    if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  }
}

// ---------- events ----------
app.addEventListener('click', async (e) => {
  if (S.pickOpen && !e.target.closest('.picker')) { S.pickOpen = false; render(); }
  if (S.fmenu && !e.target.closest('.fwrap')) { S.fmenu = null; render(); } // click outside closes a filter menu
  const link = e.target.closest('[data-issue]');
  if (link) { e.preventDefault(); router.navigate(`/browse/${link.dataset.issue}`); return; }
  const btn = e.target.closest('[data-action]');
  if (!btn || btn.disabled) return;
  const a = btn.dataset.action;
  const f = S.form;

  if (a === 'tab') {
    S.tab = btn.dataset.tab; S.focusSearch = false; S.saved = false; render();
    if (S.tab === 'warm' && !S.warmData) { loadWarm(); if (!S.projects) loadProjects(); }
    if (S.tab === 'mycard' && !S.my) loadMy();
  } else if (a === 'ask-ai') askAI(btn.dataset.prompt);
  // my tickets
  else if (a === 'toggle-helper') {
    // One details panel at a time: open this person, or close if already open.
    const id = btn.dataset.id;
    S.openHelper = S.openHelper === id ? null : id;
    render();
    app.querySelector(`.hcard[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  } else if (a === 'next-q') { const id = btn.dataset.id; S.qIndex[id] = (S.qIndex[id] || 0) + 1; delete S.copied[id]; render(); }
  else if (a === 'copy-q') {
    const id = btn.dataset.id;
    const h = S.starters[S.selectedKey]?.helpers?.find((x) => x.id === id);
    const qs = h?.questions?.length ? h.questions : [h?.opener].filter(Boolean);
    const text = qs[(S.qIndex[id] || 0) % Math.max(1, qs.length)] || '';
    S.copied[id] = (await copyText(text)) ? 'ok' : 'manual';
    render();
    if (S.copied[id] === 'manual') document.getElementById(`man-${id}`)?.select();
  } else if (a === 'pick-ticket') {
    S.selectedKey = btn.dataset.key; S.qIndex = {}; S.copied = {}; S.openHelper = null; render();
    loadStarter(S.selectedKey);
  } else if (a === 'refresh-starter') loadStarter(S.selectedKey, true);
  // ticket filters
  else if (a === 'fmenu') { S.fmenu = S.fmenu === btn.dataset.f ? null : btn.dataset.f; render(); }
  else if (a === 'fset') {
    const id = btn.dataset.f; const v = btn.dataset.v;
    if (id === 'status') {
      // Multi-select: toggle, but never allow an empty selection.
      const cur = S.filters.status;
      const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
      if (next.length) setFilters({ status: ['todo', 'progress', 'done'].filter((x) => next.includes(x)) });
    } else {
      S.fmenu = null;
      setFilters({ [id]: v });
    }
  } else if (a === 'fclear') { S.fmenu = null; S.filters = { ...DEFAULT_FILTERS }; saveFilters(); loadTickets(); }
  // wall
  else if (a === 'dept') { S.dept = btn.dataset.dept; S.focusSearch = false; render(); }
  else if (a === 'clear-filters') { S.dept = 'All'; S.team = 'All'; S.query = ''; S.focusSearch = false; render(); }
  else if (a === 'refresh-ai') refreshAI();
  // my card
  else if (a === 'my-open') {
    S.tab = 'mycard'; S.saved = false; S.focusSearch = false; render();
    if (!S.my) loadMy();
  } else if (a === 'tag') {
    const t = btn.dataset.tag;
    f.tags = f.tags.includes(t) ? f.tags.filter((x) => x !== t) : [...f.tags, t].slice(-2);
    S.saved = false; render();
  } else if (a === 'tag-add') {
    const v = (document.getElementById('f-newtag')?.value || '').trim();
    if (v && !f.tags.includes(v)) f.tags = [...f.tags, v].slice(-2);
    S.saved = false; render();
  } else if (a === 'tone') { f.tone = btn.dataset.tone; S.saved = false; render(); }
  else if (a === 'rewrite') {
    S.rewriting = true; S.rewriteError = null; render();
    try {
      const r = await invoke('rewriteMyCard', { tzOffsetMin, tone: f.tone });
      if (r.error) S.rewriteError = r.error; else { f.style = r.style || f.style; f.busy = r.busy || f.busy; }
    } catch (err) { S.rewriteError = 'AI is not available right now.'; }
    S.rewriting = false; S.saved = false; render();
  } else if (a === 'share') { f.share = !f.share; S.saved = false; render(); }
  else if (a === 'save') {
    S.saving = true; render();
    try {
      const r = await invoke('saveMyCard', f);
      S.my = { ...S.my, profile: r.profile };
      S.saved = true;
      loadWall('cached'); // teammates' view of your card changed
    } catch (err) { S.rewriteError = 'Could not save. Please try again.'; }
    S.saving = false; render();
  }
  // warm-up
  else if (a === 'start') startWarm();
  else if (a === 'end') { S.warm.ended = true; clearInterval(timer); render(); }
  else if (a === 'game') {
    if (S.warm.started && !S.warm.ended) drawCard(btn.dataset.game); else S.warm.game = btn.dataset.game;
    render();
  } else if (a === 'another') { drawCard(S.warm.game); render(); }
  else if (a === 'reveal') { S.warm.revealed = true; S.warm.cardLeft = 0; render(); }
  else if (a === 'att') {
    const id = btn.dataset.id;
    if (S.warm.selected.has(id)) S.warm.selected.delete(id); else S.warm.selected.add(id);
    render();
  } else if (a === 'all') { S.warm.selected = new Set(S.warmData.people.map((p) => p.id)); render(); }
  else if (a === 'none') { S.warm.selected = new Set(); render(); }
  else if (a === 'toggle-pick') { S.pickOpen = !S.pickOpen; render(); if (S.pickOpen && !S.projects) loadProjects(); }
  else if (a === 'pick-team') {
    S.pickOpen = false;
    const key = btn.dataset.key;
    if (key === S.projectKey) { render(); return; }
    S.switching = true; render();
    clearInterval(timer);
    const keepGame = S.warm?.game;
    S.warm = null;
    await loadWarm(key);
    initWarm();
    if (keepGame) S.warm.game = keepGame;
    S.switching = false; render();
  }
});

// Typing: update state without re-rendering the whole page (keeps the cursor where it is).
app.addEventListener('input', (e) => {
  const id = e.target.id;
  if (id === 'q') { S.query = e.target.value; S.focusSearch = true; render(); return; }
  if (!S.form) return;
  if (id === 'f-style') S.form.style = e.target.value;
  else if (id === 'f-busy') S.form.busy = e.target.value;
  else return;
  S.saved = false;
  updatePreview();
});
app.addEventListener('change', (e) => {
  if (e.target.id === 'f-team') { S.team = e.target.value; S.focusSearch = false; render(); return; }
  if (e.target.id === 'f-dept' && S.form) { S.form.dept = e.target.value; S.saved = false; render(); }
});
app.addEventListener('keydown', (e) => {
  if (e.target.id === 'f-newtag' && e.key === 'Enter') { e.preventDefault(); app.querySelector('[data-action="tag-add"]')?.click(); }
});

// Esc closes an open filter menu and puts focus back on its button.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !S.fmenu) return;
  const id = S.fmenu; S.fmenu = null; render();
  app.querySelector(`.fbtn[data-f="${id}"]`)?.focus();
});

// ---------- start ----------
view.theme.enable().catch(() => {});
render();
loadWall('cached');
loadTickets();
