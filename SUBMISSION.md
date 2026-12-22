# Ticket to Talk — From tickets to conversations

## Short summary
Stuck on a Jira ticket? Ticket to Talk shows how to start, which teammates have done similar work and why, and gives you a 1-minute meeting warm-up. Built on Forge and Rovo; your data stays in Atlassian.

## The problem
In hybrid teams, Jira is full of issue keys and faceless avatars. When you pick up a ticket, you rarely know who already solved something similar, or how to start the conversation, especially across departments.

## The solution
Ticket to Talk turns everyday Jira activity into human context, inside Jira and Rovo.

## Features
**Ticket starter (project page)**
- Pick one of your tickets (filter by Sprint, Status, Role).
- Three concrete first steps for that ticket.
- Three teammates who can help, each with the related tickets they worked on, what they are doing now, and a specific reason to ask them.

**Colleague Wall (project page)**
- Every teammate's current ticket, recently worked ticket, recent Jira activity and Atlassian teams.
- Work patterns measured from Jira, each with its sample size (active hours, usual reply time, tickets finished).
- Filter by team and department, search by name or ticket.
- My AI Card: review and edit your own card; teammates see your version only when you turn sharing on.

**Get Unstuck (issue view)**
- The same first steps and helpers inside any Jira issue.

**1-Min Meeting Warm-Up**
- Fun facts, "Who wrote it?" and 10-second prompts built from the team's real work. Comments are screened twice (rules, then AI) before anyone sees them.

**Rovo**
- `Ticket to Talk` agent: "I just picked up PAY-1. How do I start and who should I ask?"
- `get-unstuck` skill and four actions, also exposed as an MCP server.

**Teamwork Graph**
- Each helper's Atlassian teams and similar work in other projects.

## Privacy and safety
- Every Jira and Teamwork Graph read runs as the signed-in user (`asUser`).
- Caches expire within 6 hours. No data leaves Atlassian. No performance rankings.

## Technology
Forge `jira:projectPage` (Custom UI), `jira:issueContext` (UI Kit), `rovo:agent`, `rovo:skill`, `rovo:mcp`, `action`, Forge LLMs, Forge KVS, Teamwork Graph. Runs on Atlassian.

## Category and bonus
- Category: Apps for Business Teams
- Bonus: Best Agents (Rovo)

## Testing instructions (for judges)
1. Install with the link below on a Jira site. No credentials needed.
2. Open any project → **Ticket to Talk** in the sidebar.
3. Open any issue → **Get Unstuck** in the issue view.
4. Empty project? Import `seed/demo.csv` from the repo (Jira Settings → System → External system import → CSV).

Installation link: <TODO>
Demo video: <TODO>
Code: https://github.com/LadyWinterD/ticket-to-talk
