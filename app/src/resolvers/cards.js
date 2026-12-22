// Colleague cards: merge three sources into the one card the UI shows.
//   1. Jira numbers (team.js)        -> rhythm, recent work, shared issues
//   2. AI text (ai.js)               -> style, busy, tags, department guess
//   3. The owner's own edits (KVS)   -> only used once the owner turns "Share" on
// The owner is always in control: their saved text replaces the AI draft for everyone,
// and nothing they type is shown until they choose to share it.

import { kvs } from '@forge/kvs';
import { DEPARTMENTS } from './ai';

const profileKey = (accountId) => `profile:${accountId}`;
const clean = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

export async function getProfile(accountId) {
  return (await kvs.get(profileKey(accountId)).catch(() => null)) || null;
}

export async function getProfiles(ids) {
  const rows = await Promise.all(ids.map((id) => getProfile(id)));
  return Object.fromEntries(ids.map((id, i) => [id, rows[i]]));
}

// Validate everything that comes from the browser before storing it.
export async function saveProfile(accountId, input) {
  const tags = (Array.isArray(input.tags) ? input.tags : [])
    .map((t) => clean(t, 28)).filter(Boolean).slice(0, 2);
  const profile = {
    dept: DEPARTMENTS.includes(input.dept) ? input.dept : '',
    tags,
    style: clean(input.style, 240),
    busy: clean(input.busy, 240),
    tone: input.tone === 'professional' ? 'professional' : 'casual',
    share: !!input.share,
    updatedAt: Date.now(),
  };
  await kvs.set(profileKey(accountId), profile);
  return profile;
}

// One sentence on how the viewer and this person are connected in Jira, without issue keys.
export function tiesBetween(team, viewerId, person, viewerDept, personDept) {
  if (!viewerId || person.id === viewerId) return { text: 'This is you. Teammates see this card.', kind: 'self' };
  const both = team.links.filter((l) => l.ids.includes(viewerId) && l.ids.includes(person.id));
  const handoff = both.find((l) => (l.reporterId === viewerId && l.assigneeId === person.id) || (l.reporterId === person.id && l.assigneeId === viewerId));
  if (handoff) {
    const fromYou = handoff.reporterId === viewerId;
    return { text: fromYou ? `You handed them “${handoff.summary}”.` : `They passed “${handoff.summary}” to you.`, kind: 'handoff', count: both.length };
  }
  const commented = both.find((l) => l.commentAuthors.includes(viewerId) && l.commentAuthors.includes(person.id));
  if (commented) return { text: `You both commented on “${commented.summary}”.`, kind: 'comments', count: both.length };
  if (both.length) return { text: `You have both worked on “${both[0].summary}”.`, kind: 'shared', count: both.length };
  if (viewerDept && personDept && viewerDept !== personDept) {
    return { text: `${viewerDept} meets ${personDept}: ask what a normal day looks like on their side.`, kind: 'dept' };
  }
  return { text: 'You have not crossed paths in Jira yet. A perfect time for a first hello.', kind: 'none' };
}

const hourText = (h) => `${((h + 11) % 12) + 1} ${h < 12 ? 'AM' : 'PM'}`;

// Work patterns: only facts measured from Jira, each with how many data points it is based on.
// No guesses about how someone "likes" to be asked.
function habitsOf(p) {
  const out = [];
  if (p.activeFrom != null) {
    out.push({ icon: 'clock', text: `Most active ${hourText(p.activeFrom)}–${hourText((p.activeFrom + 3) % 24)}`, basis: `${p.activitySamples} comments and tickets` });
  }
  if (p.replyToOthersMin != null) {
    const m = p.replyToOthersMin;
    const t = m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
    out.push({ icon: 'chat', text: `Usually answers a comment within ${t}`, basis: `${p.replySamples} replies` });
  }
  if (p.doneCount) out.push({ icon: 'check', text: `Finished ${p.doneCount} ticket${p.doneCount > 1 ? 's' : ''} in the last 2 weeks`, basis: 'Done tickets' });
  else if (p.comments7d) out.push({ icon: 'check', text: `Commented ${p.comments7d} time${p.comments7d > 1 ? 's' : ''} this week`, basis: 'comments' });
  return out.slice(0, 3);
}

function currentTicket(person) {
  const byUpdated = (a, b) => new Date(b.updated || 0) - new Date(a.updated || 0);
  const t = [...(person.working || [])].sort(byUpdated)[0]
    || [...(person.touchedIssues || [])].filter((x) => !x.done).sort(byUpdated)[0];
  return t ? { key: t.key, summary: t.summary, status: t.status, done: false } : null;
}

function recentTicket(person) {
  const cur = currentTicket(person);
  const t = [...(person.touchedIssues || [])].sort((a, b) => new Date(b.updated || 0) - new Date(a.updated || 0))
    .find((x) => x.key !== cur?.key);
  return t ? { key: t.key, summary: t.summary, status: t.status, done: !!t.done, at: t.updated } : null;
}

// Build the card everyone sees for one person.
export function buildCard({ person, ai, profile, team, viewerId, viewerDept }) {
  const auto = ai.people?.[person.id] || { style: '', busy: '', tags: [], dept: null };
  const shared = profile?.share ? profile : null;
  const dept = shared?.dept || auto.dept || '';
  const tags = [...(shared?.tags || []), ...(auto.tags || [])].filter((t, i, a) => a.indexOf(t) === i).slice(0, 3);
  // Brand-new people get a friendly default instead of an empty card.
  const isNew = person.isNew && !shared;
  return {
    id: person.id,
    name: person.name,
    title: auto.title || 'Friendly Teammate',
    habits: habitsOf(person),
    speed: person.speed,
    dept,
    deptGuessed: !shared?.dept && !!auto.dept,
    tags: isNew && !tags.length ? ['🌱 Exploring'] : tags,
    style: shared?.style || auto.style,
    busy: isNew ? 'New here and exploring the team. Say hello!' : (shared?.busy || auto.busy),
    edited: !!shared,
    isNew,
    rhythm: person.rhythm,
    lastActive: person.lastActive || null, // for "12 min ago"
    // What they are working on now, shown at the bottom of the wall card:
    // their open (not Done) assigned ticket updated most recently; if none, an open ticket they comment on.
    latest: currentTicket(person),
    // The ticket they touched most recently, other than the one above (often a finished one).
    recentWorked: recentTicket(person),
    activity: (person.activity || []).map((e) => ({ kind: e.kind, key: e.key, summary: e.summary, at: e.at })),
    peakHour: person.peakHour,
    replyMedianMin: person.replyMedianMin,
    ties: tiesBetween(team, viewerId, person, viewerDept, dept),
  };
}
