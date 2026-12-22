// "Get unstuck" logic: for one Jira issue, suggest how to start and who to ask.
//
// Steps:
//   1. Read the issue as the signed-in user (asUser), so Jira checks access.
//   2. Find teammates who touched similar issues (word overlap between issue summaries),
//      plus anyone already commenting on this issue.
//   3. Ask the Atlassian-hosted LLM for three starter ideas and one opener per helper,
//      written to match each helper's habits. Cached for 6 hours per issue and viewer.
//   4. If the model is unavailable, use plain templates built from the same facts.

import api, { route } from '@forge/api';
import { chat, list } from '@forge/llm';
import { kvs } from '@forge/kvs';

const DAY = 86400000;
const TTL = 6 * 3600000;

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'this', 'that', 'when', 'after', 'before', 'fix', 'add', 'update', 'issue', 'task', 'bug', 'story', 'new', 'make', 'use', 'not', 'are', 'our', 'all']);

/** Lower-case meaningful words of a summary, without numbers like "#12". */
export function words(s) {
  return String(s || '').toLowerCase().replace(/#\d+/g, ' ').split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w))
    // Light plural handling so "alerts" matches "alert" and "webhooks" matches "webhook".
    .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

const adfText = (n) => {
  if (!n) return '';
  if (typeof n === 'string') return n;
  if (n.type === 'text') return n.text || '';
  return (n.content || []).map(adfText).join(' ').trim();
};

const ago = (iso) => {
  const d = Math.max(0, Math.round((Date.now() - new Date(iso)) / DAY));
  if (d === 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return `${Math.round(d / 30)} months ago`;
};

export const hourText = (h) => (h == null ? null : `${((h + 11) % 12) + 1} ${h < 12 ? 'AM' : 'PM'}`);
export const firstName = (n) => String(n || '').split(/[\s.+@]+/)[0];

// ---------- My Tickets filters ----------
// Every value from the browser is checked against these lists, so nothing free-form reaches JQL.
const ROLE_JQL = {
  assigned: 'assignee = currentUser()',
  reported: 'reporter = currentUser()',
  watching: 'watcher = currentUser()',
  any: '(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser())',
};
const SPRINT_JQL = { current: 'sprint in openSprints()', next: 'sprint in futureSprints()', backlog: 'sprint is EMPTY', any: '' };
const STATUS_CATS = { todo: 'new', progress: 'indeterminate', done: 'done' }; // Jira status categories

export const DEFAULT_FILTERS = { role: 'assigned', sprint: 'current', status: ['todo', 'progress'] };

export function cleanFilters(f = {}) {
  const status = Array.isArray(f.status) ? f.status.filter((s) => STATUS_CATS[s]) : DEFAULT_FILTERS.status;
  return {
    role: ROLE_JQL[f.role] ? f.role : DEFAULT_FILTERS.role,
    sprint: f.sprint in SPRINT_JQL ? f.sprint : DEFAULT_FILTERS.sprint,
    status: status.length ? [...new Set(status)] : DEFAULT_FILTERS.status,
  };
}

async function searchJql(jql, max, fields = 'summary,status,issuetype,updated') {
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql?jql=${jql}&fields=${fields}&maxResults=${max}`);
  if (!res.ok) throw new Error(`Jira search failed: ${res.status}`);
  return (await res.json()).issues || [];
}

/** Does this project use sprints at all? (Kanban projects do not; then the Sprint filter is hidden.) */
export async function projectHasSprints(projectKey) {
  try {
    return (await searchJql(`project = "${projectKey}" AND sprint is not EMPTY`, 1, 'key')).length > 0;
  } catch (e) {
    return false; // no sprint field on this site
  }
}

/** The signed-in user's tickets in this project, filtered by role, sprint and status. */
export async function myTickets(projectKey, rawFilters, hasSprints) {
  const f = cleanFilters(rawFilters);
  const parts = [`project = "${projectKey}"`, ROLE_JQL[f.role]];
  if (hasSprints && SPRINT_JQL[f.sprint]) parts.push(SPRINT_JQL[f.sprint]);
  if (f.status.length < 3) parts.push(`statusCategory in (${f.status.map((s) => STATUS_CATS[s]).join(', ')})`);
  const jql = `${parts.join(' AND ')} ORDER BY updated DESC`;
  const issues = await searchJql(jql, 20);
  return {
    filters: f,
    tickets: issues.map((it) => ({
      key: it.key,
      summary: it.fields.summary,
      status: it.fields.status?.name || '',
      statusCategory: it.fields.status?.statusCategory?.key || '',
      type: it.fields.issuetype?.name || 'Issue',
    })),
  };
}

/** Rank teammates for one issue. Returns up to 3 helpers with a concrete reason. */
function rankHelpers(team, issue, viewerId) {
  const target = new Set(words(issue.summary));
  const commenters = new Set(issue.commentAuthors);
  const scored = [];
  for (const p of team.people) {
    if (p.id === viewerId) continue;
    // Every past ticket of theirs that shares words with this one, best match first.
    const matches = [];
    for (const t of p.touchedIssues || []) {
      if (t.key === issue.key) continue;
      const overlap = words(t.summary).filter((w) => target.has(w)).length;
      if (overlap) matches.push({ t, overlap });
    }
    matches.sort((x, y) => y.overlap - x.overlap || new Date(y.t.updated) - new Date(x.t.updated));
    const best = matches[0] || null;
    // Their role on each related ticket, from the issue links built in team.js.
    const roleOn = (key) => {
      const l = team.links.find((x) => x.key === key);
      if (!l) return 'Worked on';
      if (l.assigneeId === p.id) return 'Assignee';
      if (l.reporterId === p.id) return 'Reporter';
      return 'Commented';
    };
    const related = matches.slice(0, 3).map(({ t }) => ({ key: t.key, summary: t.summary, status: t.status, done: !!t.done, updated: t.updated, role: roleOn(t.key), when: ago(t.updated) }));
    const onIssue = commenters.has(p.id) || issue.reporterId === p.id;
    const score = (best?.overlap || 0) * 2 + (onIssue ? 3 : 0) + (best?.t.done ? 1 : 0);
    if (!score) continue;
    let reason;
    if (best) {
      reason = `${best.t.done ? 'Finished' : 'Is working on'} a similar ticket, ${best.t.key} “${best.t.summary}”, ${ago(best.t.updated)}.`;
    } else if (issue.reporterId === p.id) {
      reason = 'Reported this ticket, so knows what “done” should look like.';
    } else {
      reason = 'Already commented on this ticket.';
    }
    scored.push({ person: p, score, reason, similar: best?.t || null, onIssue, related });
  }
  scored.sort((a, b) => b.score - a.score);
  // Not enough matches? Fill with the most active teammates so the panel is never empty.
  if (scored.length < 3) {
    const extra = team.people
      .filter((p) => p.id !== viewerId && !scored.some((s) => s.person.id === p.id))
      .sort((a, b) => (b.comments7d || 0) - (a.comments7d || 0))
      .slice(0, 3 - scored.length)
      .map((p) => ({ person: p, score: 0, reason: p.recent?.[0] ? `Works close by, lately on “${p.recent[0].summary}”.` : 'Active in this project and happy to help.', similar: null, onIssue: false, related: [] }));
    scored.push(...extra);
  }
  return scored.slice(0, 3);
}

// ---------- plain templates (no AI) ----------

/**
 * Three concrete work questions you could ask this person about the issue.
 * Each one stands alone (names the ticket), so it can be copied and pasted as-is.
 */
export function fallbackQuestions(person, issue, similar) {
  const first = firstName(person.name);
  const theirs = person.working?.[0];
  if (similar) {
    return [
      `Hi ${first}, on ${issue.key}: when you did ${similar.key}, what was the trickiest part I should watch for?`,
      `Hi ${first}, is there a doc, test or past ticket you would read before starting ${issue.key}?`,
      theirs && theirs.key !== issue.key
        ? `Hi ${first}, could ${issue.key} affect what you are doing on ${theirs.key}? I want to avoid surprises.`
        : `Hi ${first}, who else should I check with before I change anything for ${issue.key}?`,
    ];
  }
  return [
    `Hi ${first}, on ${issue.key} (${issue.summary}): what would you check first if you picked it up?`,
    `Hi ${first}, is there a doc or past ticket I should read before starting ${issue.key}?`,
    theirs && theirs.key !== issue.key
      ? `Hi ${first}, does ${issue.key} touch anything you are working on in ${theirs.key}?`
      : `Hi ${first}, who else should I loop in on ${issue.key}?`,
  ];
}
export const fallbackOpener = (person, issue, similar) => fallbackQuestions(person, issue, similar)[0];

function fallbackIdeas(issue, helpers) {
  const ideas = [];
  const sim = helpers.find((h) => h.similar);
  if (sim) ideas.push(`Read ${sim.similar.key} “${sim.similar.summary}” first. ${firstName(sim.person.name)} worked on it.`);
  if (issue.description) ideas.push('List the acceptance criteria from the description before you change anything.');
  else ideas.push('Write down what “done” means and confirm it with the reporter.');
  ideas.push('Post a two-line plan as a comment, so others can spot gaps early.');
  if (ideas.length < 3) ideas.push('Try the smallest case first and share what you find.');
  return ideas.slice(0, 3);
}

// ---------- AI ----------

async function pickModel() {
  try {
    const { models } = await list();
    const active = models.filter((m) => m.status === 'active');
    return (active.find((m) => m.class === 'haiku') || active[0])?.model;
  } catch (e) {
    return 'claude-haiku-4-5';
  }
}

const SYSTEM = [
  'You help someone get started on a Jira ticket by explaining which teammate can help and exactly why.',
  'Use ONLY the data given. Never invent issues, facts or experience. Never use he/she; use first names.',
  '',
  'ideas: exactly 3 short, concrete first steps for THIS ticket (max 16 words each). Mention a related issue key when useful.',
  '',
  'help: for each helper id, 1-2 sentences (max 40 words). Explain the SPECIFIC link between this person and the',
  'current ticket: which of their tickets (name the key) dealt with the same part, problem or users, what they',
  'learned or decided there (use their comments when given), and what the user should ask them about.',
  'Every helper must get a different text. No generic phrases like "can tell you what tripped them up",',
  '"knows the background" or "happy to help". No praise.',
  'Good: "Alice added the 5-second auth timeout in KAN-54. Ask how she picked the timeout and which retry was safe for mobile."',
  '',
  'pastWork: for each helper id, one sentence (max 30 words) summarising what their related tickets were about,',
  'in plain words, naming 1-2 issue keys. Use "" when they have no related tickets.',
  '',
  'Reply with ONE valid JSON object and nothing else: {"ideas":["","",""],"help":{"<id>":""},"pastWork":{"<id>":""}}',
].join('\n');

const textOf = (res) => {
  const content = res.choices?.[0]?.message?.content;
  return Array.isArray(content) ? content.map((c) => c.text || '').join('') : String(content || '');
};
const parseJson = (text) => JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));

async function aiStarter(issue, helpers) {
  const payload = JSON.stringify({
    ticket: { key: issue.key, type: issue.type, summary: issue.summary, status: issue.status, description: issue.description.slice(0, 900), recentComments: issue.comments.slice(-4) },
    helpers: helpers.map((h) => ({
      id: h.person.id, name: h.person.name, why: h.reason,
      onThisTicket: h.onIssue,
      relatedTickets: h.related.map((r) => `${r.key} "${r.summary}" (${r.role}, ${r.status}, ${r.when})`),
      theirCommentsOnRelated: (h.person.recentComments || []).filter((c) => h.related.some((r) => r.key === c.key)).map((c) => `${c.key}: ${c.text}`).slice(0, 3),
      currentWork: (h.person.working || []).slice(0, 2).map((w) => `${w.key} ${w.summary}`),
    })),
  });
  const messages = [{ role: 'system', content: SYSTEM }, { role: 'user', content: payload }];
  const model = await pickModel();
  let text = textOf(await chat({ model, max_completion_tokens: 1800, messages }));
  try {
    return parseJson(text);
  } catch (e) {
    // Broken or cut-off JSON: ask once more for the same answer as strict JSON.
    console.error('Starter AI returned invalid JSON, retrying once');
    text = textOf(await chat({
      model,
      max_completion_tokens: 1800,
      messages: [...messages, { role: 'assistant', content: text.slice(0, 4000) }, { role: 'user', content: 'That was not valid JSON. Reply again with only the JSON object, keep each text short.' }],
    }));
    return parseJson(text);
  }
}

/** Read the issue we are helping with. */
async function readIssue(issueKey) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,status,issuetype,description,reporter,assignee,comment`);
  if (!res.ok) throw new Error(`Jira issue read failed: ${res.status}`);
  const f = (await res.json()).fields;
  const comments = (f.comment?.comments || []);
  return {
    key: issueKey,
    summary: f.summary,
    status: f.status?.name || '',
    type: f.issuetype?.name || 'Issue',
    description: adfText(f.description).slice(0, 2000),
    reporterId: f.reporter?.accountId || null,
    assigneeId: f.assignee?.accountId || null,
    commentAuthors: comments.map((c) => c.author?.accountId).filter(Boolean),
    comments: comments.map((c) => adfText(c.body).slice(0, 200)).filter(Boolean),
    commentsBy: comments.map((c) => ({ id: c.author?.accountId, text: adfText(c.body).slice(0, 200) })).filter((c) => c.id && c.text),
  };
}

/**
 * How this person can help, in one or two sentences, from facts only:
 * which ticket links them, what part overlaps with the current ticket, and what to ask.
 */
function plainHelp(h, issue, first) {
  const mine = new Set(words(issue.summary));
  if (h.similar) {
    const shared = [...new Set(words(h.similar.summary).filter((w) => mine.has(w)))].slice(0, 2);
    const topic = shared.length ? shared.join(' and ') : 'the same area';
    const said = (h.person.recentComments || []).find((c) => c.key === h.similar.key);
    const ask = h.similar.done ? `Ask what worked for the ${topic} part and what to avoid.` : `Check that your change to ${topic} will not clash with theirs.`;
    return `${first} ${h.similar.done ? 'finished' : 'is working on'} ${h.similar.key} “${h.similar.summary}”, which also dealt with ${topic}.${said ? ` ${first} noted: “${said.text.slice(0, 80)}”.` : ''} ${ask}`;
  }
  const theirComment = issue.commentsBy.find((c) => c.id === h.person.id);
  if (theirComment) return `${first} already commented here: “${theirComment.text.slice(0, 90)}”. Follow up on that first.`;
  if (issue.reporterId === h.person.id) return `${first} reported this ticket. Ask what “done” should look like and who is affected.`;
  const w = h.person.working?.[0];
  return w ? `${first} is working on ${w.key} “${w.summary}” nearby. Ask if your change could affect it.` : `${first} is active in this project and can point you to the right person.`;
}

/**
 * Starter ideas + up to 3 helpers (each with reason and opener) for one issue.
 * mode: 'cached' (instant, plain text if no AI yet), 'generate' (fill cache), 'refresh' (always regenerate).
 */
export async function starterFor(team, issueKey, viewerId, mode = 'generate') {
  const key = `starter5:${issueKey}:${viewerId}`; // v5: specific "how they can help", JSON retry
  const issue = await readIssue(issueKey);
  const helpers = rankHelpers(team, issue, viewerId);
  const base = {
    issue: { key: issue.key, summary: issue.summary, status: issue.status, type: issue.type },
    ideas: fallbackIdeas(issue, helpers),
    helpers: helpers.map((h) => {
      const questions = fallbackQuestions(h.person, issue, h.similar);
      const first = firstName(h.person.name);
      return {
        id: h.person.id,
        reason: h.reason,
        related: h.related,
        // Plain version built from the real link; the AI replaces it with a better-written one when it can.
        help: plainHelp(h, issue, first),
        pastWork: h.related.length
          ? `Worked on ${h.related.length} related ticket${h.related.length > 1 ? 's' : ''}, most recently ${h.related[0].key} (${h.related[0].when}).`
          : '',
        questions,
        opener: questions[0],
      };
    }),
    ai: false,
  };

  const hit = await kvs.get(key).catch(() => null);
  const sameHelpers = hit && hit.data.helpers.map((h) => h.id).join() === base.helpers.map((h) => h.id).join();
  if (hit && sameHelpers && mode !== 'refresh' && (mode === 'cached' || Date.now() - hit.at < TTL)) return hit.data;
  if (mode === 'cached') return { ...base, pending: true };

  try {
    const out = await aiStarter(issue, helpers);
    const ideas = Array.isArray(out.ideas) ? out.ideas.filter((s) => typeof s === 'string' && s.trim()).slice(0, 3) : [];
    const data = {
      ...base,
      ideas: ideas.length === 3 ? ideas.map((s) => s.slice(0, 160)) : base.ideas,
      helpers: base.helpers.map((h) => {
        const qs = Array.isArray(out.questions?.[h.id]) ? out.questions[h.id].filter((q) => typeof q === 'string' && q.trim()).map((q) => q.slice(0, 240)) : [];
        const questions = qs.length === 3 ? qs : h.questions;
        const help = typeof out.help?.[h.id] === 'string' && out.help[h.id].trim() ? out.help[h.id].slice(0, 260) : h.help;
        const past = typeof out.pastWork?.[h.id] === 'string' ? out.pastWork[h.id].slice(0, 220) : null;
        return { ...h, questions, opener: questions[0], help, pastWork: h.related.length && past ? past : h.pastWork };
      }),
      ai: true,
    };
    await kvs.set(key, { at: Date.now(), data }, { ttl: { value: 6, unit: 'HOURS' } }).catch(() => {});
    return data;
  } catch (e) {
    console.error('Starter AI failed', e?.context?.responseText || String(e));
    return { ...base, error: 'AI is not available right now. Showing plain suggestions.' };
  }
}
