# Ticket to Talk

**From tickets to conversations.** A Forge app for Jira Cloud that helps you get unstuck on a ticket and get to know your teammates, using real Jira activity.

Built for Atlassian Codegeist 2026.

## Features
- **Ticket starter**: pick one of your tickets and get three first steps, plus three teammates who worked on similar tickets and why they can help.
- **Colleague Wall**: what each teammate works on now, recent Jira activity, Atlassian teams and work patterns measured from Jira (with sample sizes).
- **Get Unstuck panel**: the same help inside the Jira issue view.
- **1-Min Meeting Warm-Up**: fun facts and 10-second prompts built from the team's real work.
- **Rovo**: an agent, a `get-unstuck` skill and four actions, also exposed as MCP tools.
- **Teamwork Graph**: each person's Atlassian teams and similar work in other projects.

## Privacy
All Jira reads run as the signed-in user (`asUser()`), so people only see what they can already open. Caches expire within 6 hours. No data leaves Atlassian. See [PRIVACY.md](PRIVACY.md) and [TERMS.md](TERMS.md).

## Project layout
| Path | What it is |
|---|---|
| `app/manifest.yml` | Forge modules, Rovo agent, skill, MCP server, scopes |
| `app/src/resolvers/` | Backend: Jira reads, AI text, Teamwork Graph, Rovo actions |
| `app/src/frontend/issue.jsx` | Issue view panel (UI Kit) |
| `app/static/team/` | Project page (Custom UI) |
| `app/skills/get-unstuck/` | Rovo skill |
| `app/test/` | Logic tests |
| `seed/` | Scripts and CSV files for demo Jira data |

## Run it yourself
```sh
npm install -g @forge/cli
cd app
npm install
npm run build:team
forge register          # gives the app your own app id
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira -e development
node test/logic.test.mjs
```

To load demo data, import `seed/demo.csv` into a Jira project with **Settings > System > External system import > CSV**.

## License
MIT. See [LICENSE](LICENSE).
