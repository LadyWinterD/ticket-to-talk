// Quick logic tests for the security-sensitive helpers. Run: node test/logic.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { route } = require('@forge/api/out/safeUrl.js');

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('PASS', name); };

// 1. Pagination URL: the token is its own query parameter and the JQL stays intact.
ok('pagination url', () => {
  const p = new URLSearchParams({ jql: 'project = "PAY" ORDER BY created DESC', maxResults: '100' });
  p.set('nextPageToken', 'abc&x=1');
  const u = new URL('https://x' + route`/rest/api/3/search/jql?${p}`.value);
  assert.equal(u.searchParams.get('jql'), 'project = "PAY" ORDER BY created DESC');
  assert.equal(u.searchParams.get('nextPageToken'), 'abc&x=1');
});

// The old form glued "&nextPageToken=" into one value, which route`` encoded into the JQL.
ok('old pagination form was broken', () => {
  const jql = 'project = "PAY"';
  const u = new URL('https://x' + route`/rest/api/3/search/jql?jql=${jql}&maxResults=100${'&nextPageToken=abc'}`.value);
  assert.equal(u.searchParams.get('nextPageToken'), null);
});

// 2. route`` refuses path manipulation in path values.
ok('path traversal blocked', () => assert.throws(() => route`/rest/api/3/issue/${'../../admin'}`));

// 3. Key validation used before anything reaches JQL.
const PK = /^[A-Z][A-Z0-9_]{1,19}$/;
const IK = /^[A-Z][A-Z0-9_]{1,19}-\d{1,9}$/;
ok('project key rejects JQL injection', () => {
  for (const k of ['PAY" OR project != "X', 'PAY)', '', 'A', 'P'.repeat(21)]) assert.equal(PK.test(k), false, k);
  assert.ok(PK.test('PAY'));
});
ok('issue key rejects junk', () => {
  for (const k of ['PAY-1 OR 1=1', 'PAY-', '../PAY-1', 'PAY-1234567890']) assert.equal(IK.test(k), false, k);
  assert.ok(IK.test('PAY-12'));
});

// 4. Time-zone offset clamp (same code as tzOf in src/resolvers/index.js).
const tzOf = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && Math.abs(n) <= 840 ? n : 0; };
ok('tz clamp', () => {
  assert.equal(tzOf('abc'), 0);
  assert.equal(tzOf(1e9), 0);
  assert.equal(tzOf(-780), -780);
  assert.equal(tzOf(undefined), 0);
});

// 5. HTML escaping used by the project page (same code as esc in static/team/src/main.js).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
ok('esc blocks XSS', () => assert.ok(!/[<>"']/.test(esc('<img src=x onerror="alert(1)">\''))));

console.log(`\n${pass} tests passed`);
