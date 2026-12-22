import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';

const DAY = 86400000;

// Turn Jira rich text (ADF) into plain text.
const adfText = (n) => {
  if (!n) return '';
  if (typeof n === 'string') return n;
  if (n.type === 'text') return n.text || '';
  return (n.content || []).map(adfText).join(' ').trim();
};

const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

async function loadIssues(projectKey) {
  const recent = await searchIssues(`project = "${projectKey}" AND created >= -90d ORDER BY created DESC`);
  if (recent.length >= 10) return recent;
  // Quiet or older project (for example a pre-filled demo site): use the most recently updated issues instead.
  const latest = await searchIssues(`project = "${projectKey}" ORDER BY updated DESC`, 3);
  return latest.length > recent.length ? latest : recent;
}

async function searchIssues(jql, maxPages = 5) {
  const issues = [];
  let token = '';
  for (let page = 0; page < maxPages; page++) {
    // route`` URL-encodes every value, so each query parameter is passed as its own value
    // (gluing "&nextPageToken=..." into one value would be encoded into the JQL and break page 2).
    const params = new URLSearchParams({
      jql, fields: 'summary,status,issuetype,assignee,reporter,created,updated,resolutiondate,comment', maxResults: '100',
    });
    if (token) params.set('nextPageToken', token);
    const url = route`/rest/api/3/search/jql?${params}`;
    const res = await api.asUser().requestJira(url);
    if (!res.ok) throw new Error(`Jira search failed: ${res.status}`);
    const body = await res.json();
    issues.push(...(body.issues || []));
    if (!body.nextPageToken) break;
    token = body.nextPageToken;
  }
  return issues;
}

const isNight = (h) => h >= 21 || h < 4;

// Cache per viewer, project and time zone for 5 minutes. The viewer is part of the key because
// Jira results depend on what that person may see, so one person's cache never serves another.
const TEAM_TTL = 5 * 60000;
const inflight = new Map(); // same invocation asking twice shares one Jira read

export async function computeTeam(projectKey, tz, viewerId = 'anon') {
  const key = `team5:${projectKey}:${tz}:${viewerId}`; // v5: real reply times, active window
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    try {
      const hit = await kvs.get(key);
      if (hit && Date.now() - hit.at < TEAM_TTL) return hit.team;
    } catch (e) { /* cache miss */ }
    const team = await buildTeam(projectKey, tz);
    try { await kvs.set(key, { at: Date.now(), team }, { ttl: { value: 1, unit: 'HOURS' } }); } catch (e) { /* too big or storage busy: skip caching */ }
    return team;
  })();
  inflight.set(key, job);
  try { return await job; } finally { inflight.delete(key); }
}

async function buildTeam(projectKey, tz) {
  const localHour = (iso) => new Date(new Date(iso).getTime() - tz * 60000).getUTCHours();
  const issues = await loadIssues(projectKey);
  const now = Date.now();

  const people = {};
  const get = (u) => {
    if (!u) return null;
    return (people[u.accountId] ||= {
      id: u.accountId, name: u.displayName, avatar: u.avatarUrls?.['48x48'],
      assigned: [], done14: [], commented: new Map(), replyMins: [],
      hours: new Array(24).fill(0), comments: 0, comments7d: 0, lastActive: 0,
    });
  };
  const seen = (p, iso) => { const t = new Date(iso).getTime(); if (t > p.lastActive) p.lastActive = t; };

  const publicComments = [];
  const links = []; // who touched which issue, for match reports

  for (const it of issues) {
    const f = it.fields;
    // One compact record per issue. "updated" lets us pick the last 2-4 weeks of work per person.
    const item = { key: it.key, summary: f.summary, type: f.issuetype?.name || 'Issue', status: f.status?.name, done: f.status?.statusCategory?.key === 'done', updated: f.updated };
    const a = get(f.assignee);
    const r = get(f.reporter);
    if (r) { r.hours[localHour(f.created)]++; seen(r, f.created); }
    // Recent Jira activity per person, shown on the colleague wall: created / commented / finished.
    const ev = (p, kind, at) => { if (p && at) (p.events ||= []).push({ kind, key: it.key, summary: f.summary, at }); };
    ev(r, 'created', f.created);
    const touched = new Set([a?.id, r?.id].filter(Boolean));
    const commentAuthors = [];
    if (a) {
      a.assigned.push(item);
      // CSV import leaves resolutiondate empty, so fall back to "updated" for Done issues.
      const doneAt = f.resolutiondate || (item.done ? f.updated : null);
      if (doneAt && now - new Date(doneAt) < 14 * DAY) a.done14.push({ ...item, at: doneAt });
      if (doneAt) ev(a, 'finished', doneAt);
    }
    let firstOwn = true;
    // Real reply time: someone else comments, then this person answers on the same issue.
    const ordered = [...(f.comment?.comments || [])].sort((x, y) => new Date(x.created) - new Date(y.created));
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1]; const cur = ordered[i];
      const who = cur.author?.accountId;
      if (!who || who === prev.author?.accountId) continue;
      const mins = (new Date(cur.created) - new Date(prev.created)) / 60000;
      if (mins >= 0 && mins <= 7 * 24 * 60) (get(cur.author).replyGaps ||= []).push(mins);
    }
    for (const c of f.comment?.comments || []) {
      const p = get(c.author);
      if (!p) continue;
      p.comments++;
      ev(p, 'commented', c.created);
      if (now - new Date(c.created) < 7 * DAY) p.comments7d++;
      p.commented.set(item.key, item);
      seen(p, c.created);
      touched.add(p.id);
      commentAuthors.push(p.id);
      p.hours[localHour(c.created)]++;
      const text = adfText(c.body).trim();
      // Candidates for "Who wrote it?". They are screened for safety later (rules + AI) before anyone sees them.
      if (text.length > 12) publicComments.push({ text: text.slice(0, 220), authorId: p.id, issue: it.key, at: c.created });
      if (text) (p.said ||= []).push({ key: it.key, summary: f.summary, text: text.slice(0, 160), at: c.created });
      if (a && p.id === a.id && firstOwn) {
        firstOwn = false;
        const mins = (new Date(c.created) - new Date(f.created)) / 60000;
        if (mins >= 0) a.replyMins.push(mins);
      }
    }
    links.push({ key: it.key, summary: f.summary, type: item.type, ids: [...touched], assigneeId: a?.id || null, reporterId: r?.id || null, commentAuthors });
  }

  const list = Object.values(people).map((p) => {
    const peak = p.hours.indexOf(Math.max(...p.hours));
    const activity = p.hours.reduce((s, x) => s + x, 0);
    // The 3-hour window with the most activity (ticket creation + comments), e.g. 9-12.
    let activeFrom = null; let bestSum = 0;
    for (let h = 0; h < 24; h++) {
      const sum = p.hours[h] + p.hours[(h + 1) % 24] + p.hours[(h + 2) % 24];
      if (sum > bestSum) { bestSum = sum; activeFrom = h; }
    }
    const replyToOthers = median(p.replyGaps || []);
    const med = median(p.replyMins);
    const rhythm = activity < 3 ? 'Not enough data'
      : peak < 10 ? 'Early bird' : isNight(peak) ? 'Night owl' : 'Daytime worker';
    const speed = med === null ? 'Not enough data'
      : med < 30 ? 'Quick replier' : med < 180 ? 'Steady replier' : 'Slow-burn replier';
    const done14 = [...p.done14].sort((x, y) => new Date(y.at) - new Date(x.at));
    // Open (not Done) tickets assigned to them, most recently updated first.
    const working = p.assigned.filter((x) => !x.done).sort((x, y) => new Date(y.updated) - new Date(x.updated)).slice(0, 3);
    const latestDone = done14[0];
    // Every issue this person assigned, reported or commented on, newest update first.
    const touchedIssues = [...new Map([...p.assigned, ...p.commented.values()].map((x) => [x.key, x])).values()]
      .sort((x, y) => new Date(y.updated) - new Date(x.updated));
    const recent28 = touchedIssues.filter((x) => now - new Date(x.updated) < 28 * DAY);
    const opener = latestDone
      ? { before: 'Saw you finished ', key: latestDone.key, after: ` "${latestDone.summary}". Nice work!` }
      : working[0] ? { before: 'How is ', key: working[0].key, after: ` "${working[0].summary}" going?` }
        : { before: 'What are you working on this week?', key: null, after: '' };
    return {
      id: p.id, name: p.name, avatar: p.avatar,
      working,
      doneCount: done14.length,
      doneList: done14.map(({ at, ...x }) => x),
      lastDone: latestDone ? { type: latestDone.type, daysAgo: Math.floor((now - new Date(latestDone.at)) / DAY) } : null,
      commentedList: [...p.commented.values()].slice(0, 20),
      issueCount: p.assigned.length,
      peakHour: activity < 3 ? null : peak,
      rhythm, speed,
      replyMedianMin: med === null ? null : Math.round(med),
      opener: `${opener.before}${opener.key || ''}${opener.after}`,
      openerParts: opener,
      comments: p.comments,
      comments7d: p.comments7d,
      // Facts for the "Work patterns" list. Each is null when there is too little data.
      activeFrom: activity >= 4 ? activeFrom : null,
      activitySamples: activity,
      replyToOthersMin: (p.replyGaps || []).length >= 2 ? Math.round(replyToOthers) : null,
      replySamples: (p.replyGaps || []).length,
      lastActive: p.lastActive ? new Date(p.lastActive).toISOString() : null,
      recentComments: (p.said || []).sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 3).map(({ at, ...x }) => x),
      touchedIssues,
      // Work from the last 4 weeks (newest first). Quiet people fall back to their 5 latest issues,
      // so a card is never empty just because the sprint was slow.
      recent: recent28.length ? recent28.slice(0, 8) : touchedIssues.slice(0, 5),
      isNew: touchedIssues.length < 2, // "Exploring the team" default card
      // Latest 4 things they did in Jira (one entry per issue, newest first).
      activity: [...(p.events || [])].sort((x, y) => new Date(y.at) - new Date(x.at))
        .filter((e, i, arr) => arr.findIndex((z) => z.key === e.key) === i).slice(0, 4),
    };
  });

  // Team facts, computed from real numbers only.
  const facts = [];
  const byDone = [...list].sort((a, b) => b.doneCount - a.doneCount)[0];
  if (byDone && byDone.doneCount > 0) facts.push(`${byDone.name} finished ${byDone.doneCount} issue(s) in the last 14 days. Most on the team.`);
  const fast = list.filter((p) => p.replyMedianMin !== null).sort((a, b) => a.replyMedianMin - b.replyMedianMin)[0];
  if (fast) facts.push(`${fast.name} usually answers within ${fast.replyMedianMin} min.`);
  const owl = list.find((p) => p.peakHour !== null && isNight(p.peakHour));
  if (owl) facts.push(`${owl.name} is most active around ${owl.peakHour}:00.`);
  facts.push(`This project has ${issues.length} issue(s) in the last 90 days.`);

  // A little "pace" context for the 10-second prompts (busy week? just shipped?).
  const pace = {
    doneLast14Days: list.reduce((s, p) => s + p.doneCount, 0),
    openNow: list.reduce((s, p) => s + p.working.length, 0),
    weekday: new Date(now - tz * 60000).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
  };

  return {
    projectKey, people: list, facts, pace,
    comments: publicComments.sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 80), links,
    hoursById: Object.fromEntries(Object.values(people).map((p) => [p.id, p.hours])),
  };
}
