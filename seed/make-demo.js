// Demo data for Ticket to Talk: one payments team, six people, tickets that really relate.
// Run: node make-demo.js  ->  demo.csv (import into a NEW Jira project, see README below).
//
// The story:
//   Emma (you, Product) owns 4 open tickets. For each one, a teammate has done similar work before,
//   so "Who can help" finds a real person with real related tickets:
//     Checkout payment timeout on mobile  -> Alice (Engineering) fixed "Payment auth timeout retry"
//                                          -> Jimmy (Support) collected the timeout reports
//                                          -> George (Design) redesigned the checkout error screen
//     Mobile receipt layout breaks...      -> George designed the small-screen receipt
//                                          -> Jimmy gathered receipt screenshots
//     Webhook retry alerts are too noisy   -> Chris (Engineering) built the retry worker + alerts
//     Release notes for faster checkout    -> Tom (Marketing) ran the checkout launch plan
//   Each person has a clear rhythm (Alice mornings, Chris late nights, Jimmy early, George and
//   Tom afternoons) and replies at a typical speed, so "Work patterns" have something to show.
//   Recent comments are from the last 1-2 days, so "Active 2 hrs ago" and activity look alive.

const fs = require('fs');

const P = {
  emma: 'emma.l@outlook.co.nz',
  alice: 'emma.l+alice@outlook.co.nz',
  chris: 'emma.l+chris@outlook.co.nz',
  george: 'emma.l+geoge@outlook.co.nz',
  jimmy: 'emma.l+jimmy@outlook.co.nz',
  tom: 'emma.l+tom@outlook.co.nz',
};

const NOW = new Date();
// A time `days` ago at a given local hour and minute.
function at(days, hour, min = 0) {
  const d = new Date(NOW);
  d.setDate(d.getDate() - days);
  d.setHours(hour, min, 0, 0);
  return d > NOW ? new Date(NOW.getTime() - 15 * 60000) : d;
}
// `mins` after a date.
const plus = (d, mins) => new Date(d.getTime() + mins * 60000);

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (d) => {
  let h = d.getHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${String(d.getDate()).padStart(2, '0')}/${MON[d.getMonth()]}/${String(d.getFullYear()).slice(2)} ${h}:${String(d.getMinutes()).padStart(2, '0')} ${ap}`;
};
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;

// Each issue: summary, type, status, priority, assignee, reporter, created, description, labels,
// comments [[who, date, text]]. Updated = the last comment, or doneAt for Done issues.
const I = [];
function issue(o) { I.push(o); return o; }

// ---------------- Emma (you) ----------------
{
  const c = at(6, 13, 10);
  issue({ s: 'Checkout payment timeout on mobile', t: 'Bug', st: 'In Progress', pr: 'High', a: 'emma', r: 'jimmy', c,
    d: 'Shoppers on mobile see a spinner that never ends after entering card details. Happens at peak times. Goal: no checkout waits longer than 5 seconds, and a clear retry message when the payment provider is slow.',
    l: 'checkout payments mobile',
    cm: [['jimmy', plus(c, 40), 'Three shoppers reported this since Monday, all on mobile, all at lunch time.'],
      ['emma', plus(c, 95), 'Thanks Jimmy. I will start with the payment timeout settings.'],
      ['alice', at(1, 10, 5), 'Looks a lot like the auth timeout we fixed before. Happy to walk you through it.'],
      ['emma', at(1, 13, 20), 'That would be great, I will grab you after lunch tomorrow.']] });
}
{
  const c = at(3, 12, 30);
  issue({ s: 'Mobile receipt layout breaks on small screens', t: 'Bug', st: 'To Do', pr: 'Medium', a: 'emma', r: 'george', c,
    d: 'On 320px wide phones, long store names push the receipt total off screen. Large text makes it worse.',
    l: 'receipt mobile design',
    cm: [['george', plus(c, 70), 'Attached a quick mock of how the receipt should wrap on small screens.']] });
}
{
  const c = at(8, 12, 45);
  issue({ s: 'Webhook retry alerts are too noisy', t: 'Task', st: 'In Progress', pr: 'High', a: 'emma', r: 'chris', c,
    d: 'One failing webhook can raise dozens of alerts. We want one alert per event, and only when a person needs to step in.',
    l: 'webhooks alerts',
    cm: [['chris', at(7, 22, 15), 'The retry worker fires an alert on every attempt. Grouping by event id should fix most of it.'],
      ['emma', at(7, 13, 5), 'Makes sense. What counts as "needs a person"? After the last retry?'],
      ['chris', at(6, 23, 40), 'Yes, after the fifth retry fails. Before that it usually recovers on its own.']] });
}
{
  const c = at(2, 13, 30);
  issue({ s: 'Release notes for faster checkout', t: 'Task', st: 'To Do', pr: 'Medium', a: 'emma', r: 'tom', c,
    d: 'Write the customer-facing release notes for the faster checkout. Keep it short and friendly.',
    l: 'release checkout',
    cm: [['tom', plus(c, 150), 'I can share the tone we used for the checkout redesign launch.']] });
}
{
  const c = at(12, 12, 0);
  issue({ s: 'Plan Q1 payments roadmap', t: 'Story', st: 'Done', pr: 'Medium', a: 'emma', r: 'emma', c, done: at(9, 14, 0),
    d: 'Agree the top three payment goals for Q1 with Engineering, Design and Support.', l: 'roadmap',
    cm: [['alice', plus(c, 60 * 22), 'Engineering vote: timeouts first, then failover.'],
      ['jimmy', at(11, 8, 10), 'Support vote: clearer error messages. They drive most of our tickets.']] });
}

// ---------------- Alice (Engineering, mornings, quick replies) ----------------
{
  const c = at(38, 9, 20);
  issue({ s: 'Payment auth timeout retry', t: 'Bug', st: 'Done', pr: 'High', a: 'alice', r: 'jimmy', c, done: at(22, 11, 0),
    d: 'Payment auth calls hang for up to 30 seconds. Add a 5 second timeout and one safe retry.', l: 'payments checkout',
    cm: [['jimmy', plus(c, 30), 'Customers say the card step just spins. Mostly at lunch.'],
      ['alice', plus(c, 42), 'Found it! The auth call has no timeout at all.'],
      ['george', at(30, 14, 10), 'Can the retry show a calm message instead of the spinner?'],
      ['alice', at(29, 9, 35), 'Yes, I will send an event the UI can use. Shipping this before my coffee goes cold.']] });
}
{
  const c = at(20, 9, 50);
  issue({ s: 'Reduce checkout API latency at peak times', t: 'Story', st: 'Done', pr: 'High', a: 'alice', r: 'emma', c, done: at(13, 10, 30),
    d: 'Cache the shipping options and cut one database call from checkout.', l: 'checkout performance',
    cm: [['emma', plus(c, 200), 'Is a 2 second p95 realistic for single-item checkout?'],
      ['alice', plus(c, 215), 'Yes for single items. Multi-item needs the cache too.'],
      ['alice', at(14, 10, 0), 'Small change, big relief: p95 went from 4.1s to 1.8s in staging.']] });
}
{
  const c = at(4, 9, 15);
  issue({ s: 'Payment provider failover', t: 'Story', st: 'In Progress', pr: 'High', a: 'alice', r: 'emma', c,
    d: 'If the main payment provider is slow, switch to the backup automatically.', l: 'payments',
    cm: [['chris', at(3, 22, 50), 'The webhook side will need to accept events from both providers.'],
      ['alice', at(2, 9, 10), 'Good point, adding that to the plan.'],
      ['alice', at(0, 10, 20), 'Failover works in staging. Testing the switch-back now.']] });
}
{
  const c = at(26, 10, 5);
  issue({ s: 'Card validation error messages', t: 'Task', st: 'Done', pr: 'Medium', a: 'alice', r: 'george', c, done: at(18, 11, 30),
    d: 'Show the exact field that is wrong instead of a generic error.', l: 'checkout errors',
    cm: [['george', plus(c, 240), 'Here are the six messages from the design review.'],
      ['alice', plus(c, 255), 'All six are in. The expiry date one was sneaky.']] });
}
{
  const c = at(1, 9, 40);
  issue({ s: 'Checkout load test in staging', t: 'Task', st: 'To Do', pr: 'Medium', a: 'alice', r: 'alice', c,
    d: 'Run a 10x traffic load test on checkout before the release.', l: 'checkout performance', cm: [] });
}

// ---------------- Chris (Engineering, late nights, slow-burn replies) ----------------
{
  const c = at(45, 21, 30);
  issue({ s: 'Webhook retry worker', t: 'Story', st: 'Done', pr: 'High', a: 'chris', r: 'emma', c, done: at(33, 23, 0),
    d: 'Retry failed partner webhooks up to five times with backoff, never lose an event.', l: 'webhooks',
    cm: [['emma', at(44, 13, 0), 'What happens after the fifth failure?'],
      ['chris', at(43, 22, 40), 'It goes to a dead letter queue so nothing is lost.'],
      ['chris', at(34, 23, 15), 'Rolled out. Zero lost events this week.']] });
}
{
  const c = at(25, 22, 10);
  issue({ s: 'Alert on failed payment webhooks', t: 'Task', st: 'Done', pr: 'Medium', a: 'chris', r: 'jimmy', c, done: at(19, 23, 30),
    d: 'Page the on-call engineer when payment webhooks keep failing.', l: 'webhooks alerts',
    cm: [['jimmy', at(24, 8, 5), 'Merchants noticed missing payment updates before we did.'],
      ['chris', at(23, 21, 50), 'Alert is live. It may be a bit chatty at first.']] });
}
{
  const c = at(5, 22, 0);
  issue({ s: 'Webhook dead letter queue dashboard', t: 'Task', st: 'In Progress', pr: 'Medium', a: 'chris', r: 'chris', c,
    d: 'A simple dashboard to see and replay events in the dead letter queue.', l: 'webhooks',
    cm: [['chris', at(1, 23, 20), 'Replay button works. Night shift is the best shift.']] });
}
{
  const c = at(16, 21, 45);
  issue({ s: 'Mobile payment crash logging', t: 'Bug', st: 'Done', pr: 'Medium', a: 'chris', r: 'alice', c, done: at(12, 22, 30),
    d: 'Log enough detail to understand payment crashes on mobile.', l: 'mobile payments',
    cm: [['alice', at(15, 9, 30), 'We only see "error" in the logs today.'],
      ['chris', at(14, 22, 5), 'Added device, app version and step. Much easier to read now.']] });
}

// ---------------- George (Design, afternoons) ----------------
{
  const c = at(32, 14, 0);
  issue({ s: 'Checkout error screen redesign', t: 'Story', st: 'Done', pr: 'High', a: 'george', r: 'emma', c, done: at(21, 16, 0),
    d: 'Replace the endless spinner with a clear message and a retry button.', l: 'checkout design errors',
    cm: [['emma', plus(c, 60), 'Support says shoppers do not know if they were charged.'],
      ['george', plus(c, 130), 'The new screen says that first: "You have not been charged."'],
      ['jimmy', at(27, 8, 20), 'Love this. It answers the top question we get.']] });
}
{
  const c = at(36, 15, 10);
  issue({ s: 'Mobile receipt design for small screens', t: 'Task', st: 'Done', pr: 'Medium', a: 'george', r: 'jimmy', c, done: at(28, 15, 30),
    d: 'Receipt that wraps nicely on 320px screens and with large text.', l: 'receipt mobile design',
    cm: [['jimmy', at(35, 8, 0), 'Some receipts cut off the total on older phones.'],
      ['george', at(35, 14, 45), 'Long store names were the problem. New layout wraps them.']] });
}
{
  const c = at(6, 14, 20);
  issue({ s: 'Design system: error state tokens', t: 'Task', st: 'In Progress', pr: 'Medium', a: 'george', r: 'george', c,
    d: 'One set of colours and icons for every error state.', l: 'design',
    cm: [['george', at(0, 15, 40), 'Pixel-perfect is a lifestyle. Tokens are almost ready.']] });
}
{
  const c = at(18, 13, 30);
  issue({ s: 'Payment success animation', t: 'Task', st: 'Done', pr: 'Low', a: 'george', r: 'tom', c, done: at(15, 16, 10),
    d: 'A short, calm success animation after payment.', l: 'design payments',
    cm: [['tom', plus(c, 120), 'Something we can use in the launch video too?'],
      ['george', plus(c, 190), 'Yes, exporting a version for video.']] });
}

// ---------------- Jimmy (Support, early mornings, quick replies) ----------------
{
  const c = at(16, 7, 40);
  issue({ s: 'Collect checkout timeout reports from support', t: 'Task', st: 'Done', pr: 'High', a: 'jimmy', r: 'emma', c, done: at(13, 8, 30),
    d: 'Group the support tickets about checkout timeouts so Engineering can see the pattern.', l: 'support checkout',
    cm: [['emma', plus(c, 330), 'Could you add which phone and time of day?'],
      ['jimmy', plus(c, 345), 'Done. 80 percent are mobile, most between 12 and 2 PM.']] });
}
{
  const c = at(3, 7, 30);
  issue({ s: 'Help center article: payment failed', t: 'Task', st: 'In Progress', pr: 'Medium', a: 'jimmy', r: 'jimmy', c,
    d: 'Plain-language help article for "my payment failed".', l: 'support docs',
    cm: [['george', at(2, 14, 5), 'Happy to add the new error screen images.'],
      ['jimmy', at(1, 7, 45), 'Yes please! Early bird gets the screenshots.']] });
}
{
  const c = at(24, 8, 0);
  issue({ s: 'Support macro for webhook delays', t: 'Task', st: 'Done', pr: 'Low', a: 'jimmy', r: 'chris', c, done: at(20, 8, 15),
    d: 'A ready reply for merchants asking about late payment updates.', l: 'support webhooks',
    cm: [['chris', at(23, 22, 30), 'Updates can take up to 30 minutes when we retry.'],
      ['jimmy', at(23, 7, 50), 'Perfect, that goes straight into the macro.']] });
}
{
  const c = at(37, 7, 55);
  issue({ s: 'Receipt screenshots from shoppers', t: 'Task', st: 'Done', pr: 'Low', a: 'jimmy', r: 'george', c, done: at(34, 8, 10),
    d: 'Collect real screenshots of broken receipts.', l: 'support receipt',
    cm: [['george', plus(c, 380), 'Even two or three examples help a lot.'],
      ['jimmy', plus(c, 400), 'Sent five, with phone models.']] });
}

// ---------------- Tom (Marketing, late afternoons) ----------------
{
  const c = at(40, 16, 0);
  issue({ s: 'Launch plan for checkout redesign', t: 'Story', st: 'Done', pr: 'Medium', a: 'tom', r: 'emma', c, done: at(20, 17, 0),
    d: 'Email, blog post and in-app banner for the checkout redesign.', l: 'release checkout marketing',
    cm: [['emma', plus(c, 120), 'Can we lead with "faster" rather than "new"?'],
      ['tom', plus(c, 200), 'Agreed. Faster is what people feel.']] });
}
{
  const c = at(4, 15, 30);
  issue({ s: 'Release email for faster checkout', t: 'Task', st: 'In Progress', pr: 'Medium', a: 'tom', r: 'tom', c,
    d: 'Customer email announcing the faster checkout.', l: 'release marketing',
    cm: [['tom', at(0, 16, 45), 'Draft subject line: "Checkout, now in a blink." Thoughts welcome.']] });
}
{
  const c = at(28, 16, 20);
  issue({ s: 'Blog post: safer payments', t: 'Task', st: 'Done', pr: 'Low', a: 'tom', r: 'alice', c, done: at(24, 17, 30),
    d: 'Explain the new payment safety checks in plain words.', l: 'marketing payments',
    cm: [['alice', at(27, 9, 40), 'Happy to fact-check the technical bits.'],
      ['tom', at(27, 16, 10), 'Thanks! Sent you the draft.']] });
}
{
  const c = at(2, 16, 0);
  issue({ s: 'Onboarding webinar for merchants', t: 'Task', st: 'To Do', pr: 'Low', a: 'tom', r: 'jimmy', c,
    d: 'A 20-minute webinar on setting up payments.', l: 'marketing onboarding', cm: [] });
}

// ---------------- write CSV ----------------
const MAXC = 4;
const head = ['Summary', 'Issue Type', 'Status', 'Priority', 'Assignee', 'Reporter', 'Created', 'Updated', 'Description', 'Labels', ...Array(MAXC).fill('Comment')];
const rows = I.map((x) => {
  const last = x.cm.length ? x.cm[x.cm.length - 1][1] : x.c;
  const updated = x.done && x.done > last ? x.done : last;
  const comments = x.cm.slice(0, MAXC).map(([who, d, text]) => q(`${fmt(d)};${P[who]};${text}`));
  while (comments.length < MAXC) comments.push('');
  return [q(x.s), x.t, x.st, x.pr, q(P[x.a]), q(P[x.r]), q(fmt(x.c)), q(fmt(updated)), q(x.d), q(x.l), ...comments].join(',');
});
fs.writeFileSync(`${__dirname}/demo.csv`, [head.join(','), ...rows].join('\n'));
console.log(`wrote demo.csv: ${rows.length} issues`);
