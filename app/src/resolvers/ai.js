// AI layer for Ticket to Talk.
//
// One batched call to the Atlassian-hosted LLM (Forge LLMs, Claude) per project and viewer
// writes everything the UI needs:
//   - per person: a 1-2 sentence work style, a 1-2 sentence "what they're busy with" in plain
//     English, 2-3 short tags, and a department guess,
//   - for the warm-up: fun facts (each with a host line), the safe comments for "Who wrote it?",
//     and 10-second prompts with three playful answer options.
// Results are cached for 6 hours in Forge KVS, so opening a card is fast. When the model is not
// available, every field falls back to a plain template built from the same Jira numbers, so the
// app never shows an empty card.

import { chat, list } from '@forge/llm';
import { kvs } from '@forge/kvs';

const AI_TTL = 6 * 3600000;
export const DEPARTMENTS = ['Engineering', 'Design', 'Product', 'Marketing', 'Sales', 'Support', 'Legal', 'Finance', 'People', 'Operations'];

// ---------- small helpers ----------

// Pick the fastest active model (Haiku class). Fall back to a known name if listing fails.
async function pickModel() {
  try {
    const { models } = await list();
    const active = models.filter((m) => m.status === 'active');
    return (active.find((m) => m.class === 'haiku') || active[0])?.model;
  } catch (e) {
    return 'claude-haiku-4-5';
  }
}

// The model answers with text; pull the first {...} block out of it and parse it.
function parseJson(text) {
  const s = String(text || '');
  return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
}

function textOf(res) {
  const content = res.choices?.[0]?.message?.content;
  return Array.isArray(content) ? content.map((c) => c.text || '').join('') : content;
}

// Remove issue keys like "KAN-12" and tidy spaces: summaries must read as plain English.
const stripKeys = (s) => String(s || '').replace(/\b[A-Z][A-Z0-9]+-\d+\b/g, '').replace(/\s*#\d+\b/g, '').replace(/\s{2,}/g, ' ').trim();
const clip = (s, n) => (String(s || '').length > n ? `${String(s).slice(0, n - 1).trim()}…` : String(s || ''));
const hourText = (h) => (h == null ? null : `${((h + 11) % 12) + 1} ${h < 12 ? 'AM' : 'PM'}`);

// ---------- "Who wrote it?" safety: first pass by rules ----------
// Anything that might be confidential, money-related, a link or credential, a customer name,
// a serious incident or an argument is dropped before the AI even sees it.
const UNSAFE = new RegExp([
  '[$€£¥]', '\\b\\d{4,}\\b', 'https?://', 'www\\.', '@\\w', // money, long numbers, links, emails/mentions
  'passw', 'secret', 'credential', 'api[ -]?key', 'login details', // credentials
  'customer', 'client', 'invoice', 'refund', 'contract', 'salary', 'pricing', 'budget', // business-sensitive
  'outage', 'incident', 'post-?mortem', 'root cause', 'sev ?\\d', '\\bp[01]\\b', 'breach', // serious incidents
  'blame', 'angry', 'annoy', 'frustrat', 'ridiculous', 'stupid', 'hate', 'wtf', 'damn', 'unacceptable', 'escalat', 'lawsuit', // conflict
].join('|'), 'i');

export function ruleSafeComments(comments) {
  return comments.filter((c) => c.text.length >= 8 && c.text.length <= 160 && !UNSAFE.test(c.text));
}

// ---------- plain fallbacks (no AI) ----------

function fallbackPerson(p) {
  const bits = [];
  if (p.peakHour != null) bits.push(`Most active around ${hourText(p.peakHour)}`);
  if (p.replyMedianMin != null) bits.push(p.replyMedianMin < 60 ? `usually replies within ${p.replyMedianMin} min` : `usually replies within ${Math.round(p.replyMedianMin / 60)} h`);
  const style = bits.length ? `${bits.join(', ')}.` : 'Still settling in. Say hi in a comment.';
  const titles = p.recent.slice(0, 2).map((x) => stripKeys(x.summary).toLowerCase()).filter(Boolean);
  const busy = titles.length ? `Lately working on ${titles.join(' and ')}.` : 'Exploring the team and the backlog.';
  const tags = [];
  if (p.rhythm === 'Early bird') tags.push('🌅 Early bird');
  if (p.rhythm === 'Night owl') tags.push('🌙 Night owl');
  if (p.rhythm === 'Daytime worker') tags.push('☀️ Daytime');
  if (p.speed === 'Quick replier') tags.push('⚡ Quick replies');
  if (p.comments7d >= 3) tags.push('💬 Comment regular');
  const title = { 'Early bird': 'Steady Early Starter', 'Night owl': 'Quiet Night Shift Hero', 'Daytime worker': 'Reliable Daytime Anchor' }[p.rhythm] || 'Friendly Teammate';
  return { title, style, busy, tags: tags.slice(0, 3), dept: null };
}

const FALLBACK_PROMPTS = [
  { q: 'Describe this week in one drink.', options: ['☕ Double espresso', '🧋 Bubble tea', '🫖 Calm green tea'] },
  { q: 'Pick a theme song for the next release.', options: ['🎸 Eye of the Tiger', '🎻 Something calm', '🥁 Countdown drums'] },
  { q: 'Your energy level right now?', options: ['🔋 Full', '🪫 Half', '😴 Ask me after coffee'] },
  { q: 'Best snack for a long review?', options: ['🍪 Cookies', '🥨 Pretzels', '🍎 An apple, honestly'] },
];

export function fallbackAI(team) {
  return {
    ai: false,
    people: Object.fromEntries(team.people.map((p) => [p.id, fallbackPerson(p)])),
    facts: team.facts.map((f) => ({ fact: f, host: '' })),
    safeComments: ruleSafeComments(team.comments).slice(0, 20),
    prompts: FALLBACK_PROMPTS,
  };
}

// ---------- the batched AI call ----------

const SYSTEM = [
  'You turn Jira work data into warm, plain-English team context for a workplace app called Ticket to Talk.',
  'Tone: real, natural, lightly witty, never cheesy. Never offensive. Never judge performance.',
  'Never mention who is slowest, who has the most bugs, or anything that could embarrass someone.',
  'Never guess private life, age, gender or health. Use names or they/them. Never he/she.',
  'Use ONLY the data given. Do not invent work.',
  'Fields:',
  '- style: 1-2 short sentences of practical collaboration tips from the patterns (active hours, reply speed, how they comment). Example: "Deep focus in the morning; fastest replies after lunch. Short, clear comments work best."',
  '- busy: 1-2 short sentences on what they work on lately, in words any department understands. NO issue keys, NO jargon, NO numbers like #12.',
  '- tags: 2-3 tags, each max 3 words with one emoji, fun but work-safe, never the person\'s name. Example: "☕ Cold brew fuel", "🧹 Friday cleanup".',
  '- title: a 2-4 word friendly work style title, no emoji, never the person\'s name. Example: "Calm Fire Extinguisher", "Pixel-Calm Diplomat".',
  `- dept: your best guess of department from the work titles, one of: ${DEPARTMENTS.join(', ')}.`,
  '- facts: 5 harmless fun facts about the team from the numbers, each max 22 words, plus a "host" line (max 16 words) a meeting host could say next.',
  '- safe: indexes of candidate comments that are light, everyday and fun to guess. Exclude anything about customers, money, links, passwords, incidents, complaints or arguments. Max 12.',
  '- prompts: 4 questions answerable in 10 seconds, tied to the team pace given, each with exactly 3 playful options (max 4 words each, one emoji each).',
  'Reply with JSON only: {"people":{"<id>":{"title":"","style":"","busy":"","tags":[""],"dept":""}},"facts":[{"fact":"","host":""}],"safe":[0],"prompts":[{"q":"","options":["","",""]}]}',
].join('\n');

async function generate(team) {
  const people = team.people.slice(0, 25).map((p) => ({
    id: p.id, name: p.name, rhythm: p.rhythm, mostActiveHour: p.peakHour, replySpeed: p.speed,
    medianReplyMinutes: p.replyMedianMin, doneLast14Days: p.doneCount, commentsThisWeek: p.comments7d,
    recentWork: p.recent.slice(0, 5).map((x) => `${x.type}: ${stripKeys(x.summary)}`),
  }));
  const candidates = ruleSafeComments(team.comments).slice(0, 30);
  const res = await chat({
    model: await pickModel(),
    max_completion_tokens: 3500,
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: JSON.stringify({ project: team.projectKey, pace: team.pace, teamFacts: team.facts, people, candidates: candidates.map((c, i) => ({ i, text: c.text })) }) },
    ],
  });
  const out = parseJson(textOf(res));
  const base = fallbackAI(team);

  // Merge AI output over the fallbacks, cleaning every field so bad output cannot break the UI.
  for (const p of team.people) {
    const a = out.people?.[p.id];
    if (!a) continue;
    base.people[p.id] = {
      title: clip(a.title, 40) || base.people[p.id].title,
      style: clip(a.style, 220) || base.people[p.id].style,
      busy: clip(stripKeys(a.busy), 220) || base.people[p.id].busy,
      tags: Array.isArray(a.tags) ? a.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => clip(t, 28)).slice(0, 3) : base.people[p.id].tags,
      dept: DEPARTMENTS.includes(a.dept) ? a.dept : null,
    };
  }
  if (Array.isArray(out.facts) && out.facts.length) {
    base.facts = out.facts.filter((f) => f && typeof f.fact === 'string').map((f) => ({ fact: clip(f.fact, 180), host: clip(f.host || '', 120) })).slice(0, 7);
  }
  if (Array.isArray(out.safe)) {
    const picked = out.safe.map((i) => candidates[i]).filter(Boolean);
    if (picked.length) base.safeComments = picked;
  }
  if (Array.isArray(out.prompts) && out.prompts.length) {
    const ok = out.prompts.filter((x) => x && typeof x.q === 'string' && Array.isArray(x.options) && x.options.length === 3);
    if (ok.length) base.prompts = ok.map((x) => ({ q: clip(x.q, 120), options: x.options.map((o) => clip(String(o), 30)) }));
  }
  base.ai = true;
  return base;
}

// Cached per project and viewer: the AI only ever sees issues this viewer may see, so its text
// is never shown to someone with less access.
// mode 'cached' never calls the model (instant); 'generate' calls it when the cache is cold or stale;
// 'refresh' always calls it (the "Refresh AI summaries" button).
export async function teamAI(team, viewerId, mode = 'generate') {
  const key = `ai6:${team.projectKey}:${viewerId}`; // v6: adds work style titles
  const hit = await kvs.get(key).catch(() => null);
  if (hit && mode !== 'refresh' && (mode === 'cached' || Date.now() - hit.at < AI_TTL)) return { ...hit.data, cachedAt: hit.at };
  if (mode === 'cached') return { ...fallbackAI(team), pending: true };
  try {
    const data = await generate(team);
    await kvs.set(key, { at: Date.now(), data }, { ttl: { value: 6, unit: 'HOURS' } }).catch(() => {});
    return { ...data, cachedAt: Date.now() };
  } catch (e) {
    console.error('AI generation failed', e?.context?.responseText || String(e));
    return { ...fallbackAI(team), error: 'AI is not available right now. Showing plain summaries.' };
  }
}

// "Rewrite in another tone" for the signed-in user's own card. Nothing is saved here:
// the owner reviews the text and presses Save.
export async function rewriteOwn(person, tone) {
  const voice = tone === 'professional'
    ? 'professional and concise, like a polished intranet bio'
    : 'casual and lightly funny, like a friendly teammate';
  const res = await chat({
    model: await pickModel(),
    max_completion_tokens: 400,
    messages: [
      { role: 'system', content: `${SYSTEM.split('\nFields:')[0]}\nWrite in a voice that is ${voice}. Reply with JSON only: {"style":"","busy":""}. style: 1-2 sentences of collaboration tips. busy: 1-2 sentences on recent work, no issue keys, no jargon.` },
      { role: 'user', content: JSON.stringify({ rhythm: person.rhythm, mostActiveHour: person.peakHour, replySpeed: person.speed, medianReplyMinutes: person.replyMedianMin, recentWork: person.recent.slice(0, 5).map((x) => stripKeys(x.summary)) }) },
    ],
  });
  const out = parseJson(textOf(res));
  return { style: clip(out.style, 220), busy: clip(stripKeys(out.busy), 220) };
}
