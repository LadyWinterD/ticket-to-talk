// Backend for Ticket to Talk.
//
// Every Jira read uses api.asUser(), so Jira itself checks permissions: a person only ever sees
// issues (and AI text built from issues) that they are allowed to see.
// Identity always comes from req.context.accountId, which Forge sets. It is never read from
// the browser payload, so nobody can edit someone else's card.

import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { computeTeam } from './team';
import { teamAI, rewriteOwn, DEPARTMENTS } from './ai';
import { getProfile, getProfiles, saveProfile, buildCard } from './cards';
import { graphContext, teamsFor } from './graph';
import { myTickets, starterFor, projectHasSprints } from './starter';

const resolver = new Resolver();

// Browser time-zone offset in minutes (same sign as Date#getTimezoneOffset), for "most active" hours.
// Only whole minutes between -14 h and +14 h are accepted; anything else becomes 0 (UTC).
const tzOf = (req) => {
  const n = Math.round(Number(req.payload?.tzOffsetMin));
  return Number.isFinite(n) && Math.abs(n) <= 840 ? n : 0;
};

// A project key from the browser is only a choice of view; Jira still checks access because we read asUser().
const projectKeyFrom = (req) => {
  const k = String(req.payload?.projectKey || '').toUpperCase();
  return /^[A-Z][A-Z0-9_]{1,19}$/.test(k) ? k : req.context.extension.project.key;
};

// 'cached' = instant (never waits for the model), 'generate' = fill a cold cache, 'refresh' = always regenerate.
const modeFrom = (req) => (['cached', 'generate', 'refresh'].includes(req.payload?.mode) ? req.payload.mode : 'cached');

const aiStatus = (ai) => ({ on: !!ai.ai, pending: !!ai.pending, error: ai.error || null, cachedAt: ai.cachedAt || null });

// A placeholder person for someone who appears on an issue but has no recent activity we can read.
const stubPerson = (u) => ({
  id: u.accountId, name: u.displayName, rhythm: 'Not enough data', speed: 'Not enough data',
  peakHour: null, replyMedianMin: null, recent: [], working: [], isNew: true,
});

// Build every card for one project, as seen by the signed-in user.
async function cardsFor(req, projectKey, mode, extraUsers = []) {
  const viewerId = req.context.accountId;
  const team = await computeTeam(projectKey, tzOf(req), viewerId);
  const ai = await teamAI(team, viewerId, mode);
  const people = [...team.people];
  for (const u of extraUsers) if (u && !people.some((p) => p.id === u.accountId)) people.push(stubPerson(u));
  const profiles = await getProfiles(people.map((p) => p.id));
  const mine = profiles[viewerId] || (await getProfile(viewerId));
  const viewerDept = (mine?.share && mine.dept) || ai.people?.[viewerId]?.dept || '';
  const cards = people.map((person) => buildCard({ person, ai, profile: profiles[person.id], team, viewerId, viewerDept }));
  return { team, ai, cards, viewerId, mine };
}

// ---------- Colleague Wall ----------
resolver.define('getWall', async (req) => {
  const projectKey = projectKeyFrom(req);
  const { cards, ai, viewerId } = await cardsFor(req, projectKey, modeFrom(req));
  // Atlassian teams from Teamwork Graph (same source as "Who can help"), empty when unavailable.
  const teams = await teamsFor(cards.filter((c) => c.id !== viewerId).map((c) => c.id), viewerId);
  const withTeams = cards.map((c) => ({ ...c, teams: teams[c.id] || [] }));
  return { projectKey, cards: withTeams, me: viewerId, departments: DEPARTMENTS, ai: aiStatus(ai) };
});

// ---------- My Tickets: the signed-in user's recent issues in this project ----------
resolver.define('getMyTickets', async (req) => {
  const projectKey = projectKeyFrom(req);
  // Does this project use sprints? (Kanban projects do not, so the Sprint filter is hidden.)
  const hasSprints = await projectHasSprints(projectKey);
  const { savedId, ...filters } = req.payload?.filters || {}; // saved Jira filters are not used
  const r = await myTickets(projectKey, filters, hasSprints);
  return { projectKey, hasSprints, ...r };
});

// Issue keys from the browser are validated, and the issue itself is read asUser().
const issueKeyFrom = (req) => {
  const k = String(req.payload?.issueKey || '').toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,19}-\d{1,9}$/.test(k)) throw new Error('Bad issue key');
  return k;
};

// ---------- Starter ideas + who can help, for one issue ----------
resolver.define('getStarter', async (req) => {
  const projectKey = projectKeyFrom(req);
  const viewerId = req.context.accountId;
  const team = await computeTeam(projectKey, tzOf(req), viewerId);
  const st = await starterFor(team, issueKeyFrom(req), viewerId, modeFrom(req));
  // Teamwork Graph: teams, Confluence docs and cross-project work of each helper (empty when unavailable).
  const graph = await graphContext(st.helpers.map((h) => h.id), st.issue, viewerId);
  return { ...st, helpers: st.helpers.map((h) => ({ ...h, graph: graph[h.id] })) };
});

// ---------- My card ----------
resolver.define('getMyCard', async (req) => {
  const projectKey = projectKeyFrom(req);
  const { team, ai, viewerId, mine, cards } = await cardsFor(req, projectKey, modeFrom(req));
  const draft = ai.people?.[viewerId] || { style: '', busy: '', tags: [], dept: '' };
  const me = team.people.find((p) => p.id === viewerId);
  return {
    me: viewerId,
    name: me?.name || cards.find((c) => c.id === viewerId)?.name || 'You',
    isNew: !me || me.isNew,
    departments: DEPARTMENTS,
    draft, // what the AI suggests
    profile: mine, // what the owner saved (may be null)
    ai: aiStatus(ai),
  };
});

resolver.define('saveMyCard', async (req) => {
  const profile = await saveProfile(req.context.accountId, req.payload || {});
  return { profile };
});

resolver.define('rewriteMyCard', async (req) => {
  const projectKey = projectKeyFrom(req);
  const team = await computeTeam(projectKey, tzOf(req), req.context.accountId);
  const me = team.people.find((p) => p.id === req.context.accountId) || stubPerson({ accountId: req.context.accountId, displayName: 'You' });
  try {
    return await rewriteOwn(me, req.payload?.tone);
  } catch (e) {
    console.error('Rewrite failed', e?.context?.responseText || String(e));
    return { error: 'AI is not available right now. You can still edit the text yourself.' };
  }
});

// ---------- Issue view: "Get Unstuck" = Ticket Starter + profile cards of the helpers ----------
resolver.define('getIssueStarter', async (req) => {
  const { issue, project } = req.context.extension;
  const viewerId = req.context.accountId;
  const mode = modeFrom(req);
  const team = await computeTeam(project.key, tzOf(req), viewerId);
  const starter = await starterFor(team, issue.key, viewerId, mode);
  const { cards } = await cardsFor(req, project.key, mode === 'refresh' ? 'generate' : mode);
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  return { ...starter, projectKey: project.key, cards: starter.helpers.map((h) => byId[h.id]).filter(Boolean) };
});

// ---------- Issue sidebar mini card ----------
resolver.define('getIssueCards', async (req) => {
  const { issue, project } = req.context.extension;
  const viewerId = req.context.accountId;
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issue.key}?fields=assignee,reporter,summary,comment`);
  if (!res.ok) throw new Error(`Jira issue read failed: ${res.status}`);
  const f = (await res.json()).fields;

  // Who to show first: the assignee, unless that is you; then the reporter.
  const assignee = f.assignee || null;
  const reporter = f.reporter || null;
  const primary = assignee && assignee.accountId !== viewerId ? assignee : (reporter && reporter.accountId !== viewerId ? reporter : assignee || reporter);

  // Everyone on the issue, for the avatar switcher. You go last, so others come first.
  const seen = new Map();
  for (const u of [primary, assignee, reporter, ...(f.comment?.comments || []).map((c) => c.author)]) {
    if (u?.accountId && !seen.has(u.accountId)) seen.set(u.accountId, u);
  }
  const users = [...seen.values()].sort((a, b) => (a.accountId === viewerId) - (b.accountId === viewerId));
  if (!users.length) return { issueKey: issue.key, projectKey: project.key, cards: [], primaryId: null, ai: { on: false } };

  const { cards, ai } = await cardsFor(req, project.key, modeFrom(req), users);
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  const roles = (id) => [assignee?.accountId === id && 'Assignee', reporter?.accountId === id && 'Reporter', !(assignee?.accountId === id || reporter?.accountId === id) && 'Commenter'].filter(Boolean).join(' · ');
  return {
    issueKey: issue.key,
    projectKey: project.key,
    primaryId: primary?.accountId || users[0].accountId,
    cards: users.map((u) => ({ ...byId[u.accountId], role: roles(u.accountId) })).filter((c) => c.id),
    ai: aiStatus(ai),
  };
});

// ---------- Meeting Warm-up ----------
resolver.define('getWarm', async (req) => {
  const projectKey = projectKeyFrom(req);
  const viewerId = req.context.accountId;
  const team = await computeTeam(projectKey, tzOf(req), viewerId);
  const ai = await teamAI(team, viewerId, modeFrom(req));
  return {
    projectKey,
    people: team.people.map((p) => ({
      id: p.id, name: p.name, rhythm: p.rhythm, doneCount: p.doneCount, replyMedianMin: p.replyMedianMin,
      comments7d: p.comments7d, tag: ai.people?.[p.id]?.tags?.[0] || null,
    })),
    facts: ai.facts,
    comments: ai.safeComments,
    prompts: ai.prompts,
    ai: aiStatus(ai),
  };
});

// Project teams for the attendee picker: every Jira project this user can browse.
resolver.define('listProjects', async () => {
  const res = await api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=50&orderBy=name`);
  if (!res.ok) throw new Error(`Jira project list failed: ${res.status}`);
  const body = await res.json();
  return (body.values || []).map((p) => ({ key: p.key, name: p.name }));
});

export const handler = resolver.getDefinitions();

// ---------- Rovo actions (used by the agent, the get-unstuck skill, and the MCP server) ----------
// Actions run as the user who asked, so Jira only returns what that person may see.

/** Who is asking: their account id and time zone, read from Jira as that user. */
async function whoAmI() {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
    if (res.ok) return await res.json();
  } catch (e) { /* fall through */ }
  return null;
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,19}-\d{1,9}$/;

/** Action: starter ideas + who can help for one ticket (same data as the app page). */
export async function ticketStarterAction(payload) {
  const issueKey = String(payload.issueKey || payload.context?.jira?.issueKey || '').trim().toUpperCase();
  if (!ISSUE_KEY.test(issueKey)) return { error: 'Please give a Jira issue key, for example PAY-12.' };
  const me = await whoAmI();
  const team = await computeTeam(issueKey.split('-')[0], tzOffsetFor(me?.timeZone || 'UTC'), me?.accountId);
  const st = await starterFor(team, issueKey, me?.accountId, 'generate');
  const byId = Object.fromEntries(team.people.map((p) => [p.id, p]));
  return {
    ticket: st.issue,
    howToStart: st.ideas,
    whoCanHelp: st.helpers.map((h) => ({
      name: byId[h.id]?.name,
      why: h.reason,
      howTheyCanHelp: h.help,
      relatedTickets: (h.related || []).map((r) => ({ key: r.key, summary: r.summary, status: r.status, theirRole: r.role, when: r.when })),
      workingOnNow: (byId[h.id]?.working || []).slice(0, 2).map((w) => ({ key: w.key, summary: w.summary, status: w.status })),
    })),
    note: 'Everything comes from Jira issues and comments the asking user can see. Pronouns are unknown: use names or they/them.',
  };
}

/** Action: one colleague's profile (current and recent work, activity, measured work patterns). */
export async function colleagueProfileAction(payload) {
  const projectKey = String(payload.projectKey || payload.context?.jira?.projectKey || '').trim().toUpperCase();
  const name = String(payload.colleague || '').trim().toLowerCase();
  if (!/^[A-Z][A-Z0-9_]{1,19}$/.test(projectKey) || !name) return { error: 'Please give a project key and a colleague name.' };
  const me = await whoAmI();
  const team = await computeTeam(projectKey, tzOffsetFor(me?.timeZone || 'UTC'), me?.accountId);
  const p = team.people.find((x) => x.name.toLowerCase().includes(name));
  if (!p) return { error: `No one called "${payload.colleague}" has recent activity in ${projectKey}.`, people: team.people.map((x) => x.name) };
  const profiles = await getProfiles([p.id]);
  const card = buildCard({ person: p, ai: await teamAI(team, me?.accountId, 'cached'), profile: profiles[p.id], team, viewerId: me?.accountId, viewerDept: '' });
  return {
    name: card.name,
    department: card.dept || null,
    workStyleTitle: card.title,
    workingOnNow: card.latest,
    recentlyWorkedOn: card.recentWorked,
    recentActivity: card.activity,
    workPatterns: card.habits.map((h) => `${h.text} (${h.basis})`),
    connectionToYou: card.ties?.text || null,
    timeZone: me?.timeZone || 'UTC',
  };
}

/** Action: facts for writing a help message to one colleague about one ticket. */
export async function helpOpenerAction(payload) {
  const issueKey = String(payload.issueKey || '').trim().toUpperCase();
  const name = String(payload.colleague || '').trim().toLowerCase();
  if (!ISSUE_KEY.test(issueKey) || !name) return { error: 'Please give an issue key and a colleague name.' };
  const me = await whoAmI();
  const team = await computeTeam(issueKey.split('-')[0], tzOffsetFor(me?.timeZone || 'UTC'), me?.accountId);
  const p = team.people.find((x) => x.name.toLowerCase().includes(name));
  if (!p) return { error: `No one called "${payload.colleague}" has recent activity in this project.` };
  const st = await starterFor(team, issueKey, me?.accountId, 'cached');
  const h = st.helpers.find((x) => x.id === p.id);
  return {
    ticket: st.issue,
    colleague: p.name,
    sharedContext: h ? { why: h.reason, howTheyCanHelp: h.help, relatedTickets: h.related } : null,
    theirCurrentWork: (p.working || []).slice(0, 2).map((w) => `${w.key} ${w.summary}`),
    measuredHabits: { mostActiveFrom: p.activeFrom, usualReplyMinutes: p.replyToOthersMin },
    draftIdeas: h?.questions || [],
    rules: 'Write one short, specific work question that names the ticket key. No flattery. Never he/she. Do not send it; the user copies it.',
  };
}

// ---------- Rovo action (used by the "Ticket to Talk" Rovo agent) ----------

// Minutes to add to local time to get UTC (same sign as Date#getTimezoneOffset).
function tzOffsetFor(timeZone) {
  try {
    const d = new Date();
    const local = new Date(d.toLocaleString('en-US', { timeZone }));
    const utcNow = new Date(d.toLocaleString('en-US', { timeZone: 'UTC' }));
    return Math.round((utcNow - local) / 60000);
  } catch (e) {
    return 0;
  }
}

const STOP = new Set(['the', 'and', 'for', 'with', 'who', 'should', 'ask', 'about', 'bug', 'issue', 'issues', 'team', 'what', 'how', 'can', 'help', 'from', 'this', 'that']);

export async function teamAction(payload) {
  const projectKey = String(payload.projectKey || payload.context?.jira?.projectKey || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,19}$/.test(projectKey)) return { error: 'Please tell me the Jira project key, for example KAN.' };

  // Use the asking user's own time zone so "most active" hours make sense to them.
  let me = null;
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
    if (res.ok) me = await res.json();
  } catch (e) { /* fall back to UTC */ }
  const timeZone = me?.timeZone || 'UTC';
  const team = await computeTeam(projectKey, tzOffsetFor(timeZone), me?.accountId);

  const names = String(payload.people || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  const people = names.length
    ? team.people.filter((p) => names.some((n) => p.name.toLowerCase().includes(n)))
    : team.people.filter((p) => p.id !== me?.accountId);
  const words = String(payload.topic || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
  const matches = (it) => words.length && words.some((w) => it.summary.toLowerCase().includes(w));

  const out = people.map((p) => {
    const relevant = p.touchedIssues.filter(matches).slice(0, 4);
    const shared = me ? team.links.filter((l) => l.ids.includes(p.id) && l.ids.includes(me.accountId)) : [];
    return {
      name: p.name,
      rhythm: p.rhythm,
      mostActiveLocalHour: p.peakHour,
      speed: p.speed,
      medianReplyMinutes: p.replyMedianMin,
      workingOn: p.working.map(({ key, summary, type, status }) => ({ key, summary, type, status })),
      recentlyDone: p.doneList.slice(0, 3),
      relevantToTopic: relevant.map(({ key, summary, type, status }) => ({ key, summary, type, status })),
      recentComments: p.recentComments,
      sharedIssuesWithYou: shared.slice(0, 3).map((l) => ({ key: l.key, summary: l.summary })),
      commentsThisWeek: p.comments7d,
    };
  });
  // Most relevant people first when a topic was given.
  if (words.length) out.sort((a, b) => b.relevantToTopic.length - a.relevantToTopic.length);

  return {
    projectKey,
    askingUser: me?.displayName || null,
    timeZone,
    topic: payload.topic || null,
    note: `Hours are in ${timeZone}. Everything comes from Jira issues and comments from the last 90 days. ` +
      'Pronouns are unknown: use names or they/them. Write openers yourself from this data.',
    facts: team.facts,
    people: out,
  };
}
