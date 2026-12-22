// Teamwork Graph context for "Who can help".
//
// The Jira search in team.js only sees one project. Teamwork Graph connects people to their teams,
// their Confluence pages and their Jira work across ALL projects. For each suggested helper we read,
// with Atlassian's curated (ready-made) queries:
//   - atlassianUserInTeams     -> which Atlassian teams they belong to
//   - atlassianUserContent     -> Confluence pages they created in the last 90 days
//   - atlassianUserWorkItems   -> Jira work they own or updated, in any project
// and keep the pages and work items whose titles share words with the current ticket.
//
// Every call runs as the signed-in user (asUser), so results are permission-filtered by Atlassian.
// A missing scope or empty graph simply returns nothing; the app works without it.
// Results are cached for 30 minutes per helper and viewer.

import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { words } from './starter';

const TTL = 30 * 60000;
const userAri = (accountId) => `ari:cloud:identity::user/${accountId}`;

const Q_TEAMS = `query t2t_userTeams($userId: ID!) {
  atlassianUserInTeams(userId: $userId, first: 5) { edges { node { ... on AtlassianTeam { id displayName } } } }
}`;
const Q_PAGES = `query t2t_userPages($userId: ID!) {
  atlassianUserContent(userId: $userId, roles: [CREATED], since: "P90D", first: 25) { edges { node { __typename ... on ConfluencePage { id title } } } }
}`;
const Q_WORK = `query t2t_userWork($userId: ID!) {
  atlassianUserWorkItems(userId: $userId, roles: [ASSIGNED, UPDATED], since: "P90D", first: 25) { edges { node { ... on JiraWorkItem { id } } } }
}`;

/** Run one curated query; return its edges' nodes, or [] on any problem. */
async function nodes(query, variables, field) {
  try {
    const res = await api.asUser().requestTeamworkGraph(query, variables);
    const json = await res.json();
    if (json.errors?.length) console.error('Teamwork Graph', field, json.errors[0]?.message);
    return (json.data?.[field]?.edges || []).map((e) => e.node).filter(Boolean);
  } catch (e) {
    console.error('Teamwork Graph call failed', field, String(e));
    return [];
  }
}

/** Turn Jira work item ARIs (…:issue/<id>) into keys and projects with one Jira search. */
async function keysFor(items) {
  const ids = items.map((n) => String(n.id).split('/').pop()).filter((x) => /^\d+$/.test(x)).slice(0, 25);
  if (!ids.length) return [];
  const jql = `id in (${ids.join(',')})`;
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql?jql=${jql}&fields=summary,status,project&maxResults=25`);
  if (!res.ok) return [];
  return ((await res.json()).issues || []).map((it) => ({
    key: it.key, summary: it.fields.summary, status: it.fields.status?.name || '', project: it.fields.project?.name || it.key.split('-')[0],
  }));
}

const overlaps = (title, target) => words(title).some((w) => target.has(w));

/**
 * Atlassian team names for one person (max 3), cached 30 minutes per person and viewer.
 * Shared by the Colleague Wall and "Who can help", so both always show the same teams.
 */
async function teamsOf(accountId, viewerId) {
  const key = `twt1:${accountId}:${viewerId}`;
  const hit = await kvs.get(key).catch(() => null);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const list = (await nodes(Q_TEAMS, { userId: userAri(accountId) }, 'atlassianUserInTeams'))
    .map((t) => t.displayName).filter(Boolean).slice(0, 3);
  await kvs.set(key, { at: Date.now(), data: list }, { ttl: { value: 1, unit: 'HOURS' } }).catch(() => {});
  return list;
}

/** Team names for many people at once: { accountId: [names] }. Never throws. */
export async function teamsFor(accountIds, viewerId) {
  const out = {};
  await Promise.all(accountIds.map(async (id) => {
    try { out[id] = await teamsOf(id, viewerId); } catch (e) { out[id] = []; }
  }));
  return out;
}

/** Graph context for one helper, relative to the current ticket. */
async function forPerson(accountId, issue, viewerId) {
  const key = `twg3:${accountId}:${issue.key}:${viewerId}`; // v3: teams shared with the wall
  const hit = await kvs.get(key).catch(() => null);
  if (hit && Date.now() - hit.at < TTL) return hit.data;

  const vars = { userId: userAri(accountId) };
  // Confluence pages (Q_PAGES) are not queried: the app is Jira-only, so it holds no Confluence scope.
  const [teams, work] = await Promise.all([
    teamsOf(accountId, viewerId),
    nodes(Q_WORK, vars, 'atlassianUserWorkItems'),
  ]);
  const pages = [];
  const target = new Set(words(issue.summary));
  const project = issue.key.split('-')[0];
  // JiraWorkItem only gives an id here, so read key + summary from Jira, then keep similar work outside this project.
  const otherWork = (await keysFor(work))
    .filter((w) => !w.key.startsWith(`${project}-`) && overlaps(w.summary, target)).slice(0, 3);

  const data = {
    teams,
    docs: pages.filter((p) => p.__typename === 'ConfluencePage' && overlaps(p.title, target)).map((p) => ({ title: p.title })).slice(0, 3),
    otherProjects: otherWork,
  };
  await kvs.set(key, { at: Date.now(), data }, { ttl: { value: 1, unit: 'HOURS' } }).catch(() => {});
  return data;
}

/** Graph context for each helper id. Never throws. */
export async function graphContext(helperIds, issue, viewerId) {
  const out = {};
  await Promise.all(helperIds.map(async (id) => {
    try { out[id] = await forPerson(id, issue, viewerId); } catch (e) { out[id] = { teams: [], docs: [], otherProjects: [] }; }
  }));
  return out;
}
