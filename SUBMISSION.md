# Ticket to Talk — From tickets to conversations

## Short summary
Turn cold Jira tickets into warm human context. AI colleague cards in every issue sidebar, a cross-department colleague wall, and 1-minute meeting icebreakers. Zero awkwardness, built for hybrid teams.

## The problem
In remote and hybrid teams, Jira is full of issue keys, technical titles and faceless avatars. Across departments, people rarely know what the person on the other side of a ticket works on, how they like to communicate, or how to break the silence before a meeting.

## The solution
Ticket to Talk turns everyday Jira activity into human-friendly team context. AI translates ticket history into plain language, inside the tools people already use. No forced socialising.

## Features
**AI colleague mini card (issue sidebar)**
- Shows the assignee (or the reporter, if the assignee is you). A switcher shows everyone else on the issue.
- Department badge, 2-3 short tags, a work-style tip, what they are busy with in plain English (no issue keys or jargon), and your hidden connection: a past handoff or a ticket you both commented on.
- One click to the colleague wall, refresh the AI summary, or ask the Rovo agent for an opener.

**Colleague wall (project page)**
- Department-coloured cards for everyone in the project. Filter by department, search by name, skill or work.
- **My card:** review your AI draft, rewrite it in a casual or professional tone, edit any line, add 1-2 interest tags. Teammates see your version only when you turn sharing on.
- New teammates with little history get a friendly "Exploring the team" card.

**1-minute meeting warm-up**
- Pick a project team or attendees, start a 60-second countdown, end it any time to start the meeting.
- Fun Fact (with a host line), Guess Who Wrote It (30 s, then reveal), 10-Second Flash (with three playful answers). "Another one" on every card.

**Rovo agent "Ticket to Talk"**
- "Who should I ask about the checkout bug?", "Warm up my meeting with the KAN team". Answers use real issues, the asker's time zone, and openers tied to the question.

## Privacy and safety
- Every Jira read runs as the signed-in user (`asUser`), so no one sees issues they cannot already open.
- No performance ranking, no "slowest" or "most bugs" stats.
- Comments for the guessing game are filtered twice (rules, then AI) to drop anything about customers, money, links, passwords, incidents or arguments.
- No matchmaking, no dating, no invitations.

## How it meets the technology requirement
Built on Forge, integrated with Jira and Rovo:
- `jira:issueContext` (UI Kit) for the mini card, `jira:projectPage` (Custom UI) for the wall and warm-up.
- `rovo:agent` + `action` (Rovo bonus), and the Forge bridge `rovo.open()` "Ask AI" buttons.
- Forge LLMs (Atlassian-hosted Claude) for summaries, tags, facts and comment screening; Forge KVS for caching and owner-edited cards. Runs on Atlassian: no external services.

## Category and bonus
- Category: Apps for Business Teams
- Bonus: Best Agents (Rovo) — `rovo:agent` with a `get-team-context` action, opened from the app with `rovo.open()`.

## Testing instructions (for judges)
1. Install with the link below on a Jira site with Rovo enabled. No credentials or setup needed.
2. Open any project → **Ticket to Talk** in the project sidebar → Colleague Wall and Meeting Warm-up.
3. Open any issue → **Ticket to Talk** in the right sidebar for the mini card.
4. If AI text is slow on first open, plain summaries show first and AI text replaces them within a few seconds.

Installation link: <TODO>
Demo video: <TODO>
