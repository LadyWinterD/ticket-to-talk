// Makes seed/emma.csv: 8 issues for Emma, some shared with Alice. Run: node make-emma.js
const fs = require("fs");

const EMMA = "emma.l@outlook.co.nz";
const others = ["alice", "alice", "alice", "tom", "chris", "jimmy", "geoge", "alice"].map((n) => `emma.l+${n}@outlook.co.nz`);
const topics = [
  "Plan Q1 release checklist", "Onboarding guide for new devs", "Fix flaky checkout test",
  "Review payment retry design", "Sprint demo slides", "Clean up stale feature flags",
  "Customer feedback triage", "Write incident review for login outage",
];
const emmaSays = [
  "On it after lunch.", "Draft is ready, please take a look.", "Good catch, I updated the doc.",
  "Let's pair on this tomorrow at 1pm?", "Merged. Thanks for the quick review!",
];
const otherSays = ["Looks good to me.", "Left a few notes.", "Thanks Emma!", "Can we add one more test?"];

const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[rnd(0, arr.length - 1)];
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const fmt = (d) => {
  let h = d.getHours(); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12;
  return `${String(d.getDate()).padStart(2, "0")}/${MON[d.getMonth()]}/${String(d.getFullYear()).slice(2)} ${h}:${String(d.getMinutes()).padStart(2, "0")} ${ap}`;
};
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;

const now = new Date();
const rows = topics.map((summary, i) => {
  const other = others[i];
  const created = new Date(now);
  created.setDate(now.getDate() - rnd(1, 30));
  created.setHours(rnd(12, 15), rnd(0, 59)); // Emma: lunchtime person
  const emmaReply = new Date(created.getTime() + rnd(25, 70) * 60000); // steady replier
  const otherReply = new Date(emmaReply.getTime() + rnd(10, 120) * 60000);
  const done = i < 5;
  const updated = done ? new Date(otherReply.getTime() + rnd(2, 48) * 3600000) : otherReply;
  const type = i % 3 === 0 ? "Story" : "Task";
  return [
    q(summary), type, done ? "Done" : "In Progress", q(EMMA), q(other),
    q(fmt(created)), q(fmt(updated > now ? now : updated)),
    q(`${fmt(emmaReply)};${EMMA};${pick(emmaSays)}`),
    q(`${fmt(otherReply)};${other};${pick(otherSays)}`),
  ].join(",");
});
const head = "Summary,Issue Type,Status,Assignee,Reporter,Created,Updated,Comment,Comment";
fs.writeFileSync(__dirname + "/emma.csv", [head, ...rows].join("\n"));
console.log("wrote emma.csv:", rows.length, "rows");
