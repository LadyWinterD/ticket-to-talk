---
name: get-unstuck
description: Help someone who just picked up or is stuck on a Jira ticket. Find how to start, which teammates have done similar work and why, and write one specific question they can send. Use for "where do I start", "who should I ask", or "who knows about this ticket".
allowed-tools: get-ticket-starter get-colleague-profile draft-help-opener
---

# Get unstuck on a Jira ticket

All three tools read Jira as the person asking, so they only return what that person can see.
Never invent issues, people, numbers or experience. Quote issue keys exactly.
Pronouns are unknown: use first names or they/them, never he/she.

## Steps

1. **Find the ticket.** You need an issue key like `PAY-12`. If the user did not give one and you are on an issue page, use that issue. Otherwise ask for it.
2. **Call `get-ticket-starter`** with `issueKey`.
   - `howToStart`: give these as a short numbered list.
   - `whoCanHelp`: for each person (at most three), write one line with their name, the related ticket key and what it covered (`relatedTickets`), and what to ask them (`howTheyCanHelp`).
   - If `whoCanHelp` is empty, say no teammate has related work yet and suggest asking the ticket reporter.
3. **If the user asks about one person**, call `get-colleague-profile` with `projectKey` (the part of the issue key before the dash) and `colleague`.
   - Share their current ticket, recent activity and `workPatterns`. Work patterns are measured counts; keep the numbers in brackets so the user can see how solid they are.
4. **If the user wants a message**, call `draft-help-opener` with `issueKey` and `colleague`.
   - Write ONE question, 15-35 words, that names the ticket key and the related ticket, and asks something the person can answer from that work.
   - If `measuredHabits.mostActiveFrom` is set, you may suggest sending it in that hour.
   - Do not add flattery ("great job"), meeting requests, or "hope you are well". The user copies and sends it; nothing is sent automatically.

## Errors

- `error` in a result: tell the user plainly what is missing (for example the issue key) and ask for it.
- An unknown colleague name: the profile tool returns the `people` it knows; offer those names.
