// Makes seed/issues.csv for Jira CSV import. Run: node make-csv.js
const fs = require("fs");

const people = [
  { name: "alice", email: "emma.l+alice@outlook.co.nz", peak: [9, 11], speed: "fast", style: "short" },
  { name: "chris", email: "emma.l+chris@outlook.co.nz", peak: [22, 24], speed: "slow", style: "long" },
  { name: "geoge", email: "emma.l+geoge@outlook.co.nz", peak: [14, 17], speed: "fast", style: "emoji" },
  { name: "jimmy", email: "emma.l+jimmy@outlook.co.nz", peak: [8, 10], speed: "slow", style: "short" },
  { name: "tom", email: "emma.l+tom@outlook.co.nz", peak: [16, 19], speed: "fast", style: "long" },
];
const topics = [
  "Payment gateway retry", "Checkout page bug", "Login timeout",
  "Search index rebuild", "Email template fix", "Report export slow",
  "Mobile layout glitch", "Cache lock race", "API rate limit", "Dark mode colors",
];
const comments = {
  short: ["Done.", "Looking.", "Fixed, please check.", "Blocked by API."],
  long: ["I traced this to the lock order. Two workers wait on each other, so I added a timeout and a retry. Please test on staging.",
         "Long night, but the root cause is the stale cache key. I will write a note in the wiki."],
  emoji: ["Found it! :tada:", "Ugh, again :sweat_smile:", "Shipped :rocket:"],
};
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[rnd(0, arr.length - 1)];
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const fmt = (d) => {
  let h = d.getHours(); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12;
  return `${String(d.getDate()).padStart(2, "0")}/${MON[d.getMonth()]}/${String(d.getFullYear()).slice(2)} ${h}:${String(d.getMinutes()).padStart(2, "0")} ${ap}`;
};
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;

const rows = [];
const now = new Date();
for (let i = 0; i < 60; i++) {
  const p = pick(people), r = pick(people);
  const created = new Date(now); created.setDate(now.getDate() - rnd(1, 90));
  created.setHours(rnd(p.peak[0], Math.min(p.peak[1], 23)), rnd(0, 59));
  const replyMin = p.speed === "fast" ? rnd(3, 20) : rnd(60, 400);
  const c1 = new Date(created.getTime() + replyMin * 60000);
  const done = Math.random() < 0.7;
  const resolved = done ? new Date(c1.getTime() + rnd(1, 72) * 3600000) : null;
  const last = new Date(c1.getTime() + rnd(91, 180) * 60000);
  const cm = (who, d) => q(`${fmt(d)};${who.email};${pick(comments[who.style])}`);
  rows.push([
    q(`${pick(topics)} #${i + 1}`), "Task", done ? "Done" : "In Progress",
    q(p.email), q(r.email), q(fmt(created)), q(fmt(resolved || last)),
    cm(p, c1), cm(r, new Date(c1.getTime() + rnd(5, 90) * 60000)),
  ].join(","));
}
const head = "Summary,Issue Type,Status,Assignee,Reporter,Created,Updated,Comment,Comment";
fs.writeFileSync(__dirname + "/issues.csv", [head, ...rows].join("\n"));
console.log("wrote issues.csv:", rows.length, "rows");


