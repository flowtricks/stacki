// Goal: every link a person can paste for the "Google Sheet or CSV link" source becomes exactly one address Stacki
// and the site's loader fetch, or a refusal with the right reason. Google Sheets links in each shape Sheets hands
// out (address bar, Share, Publish to web, multi-account, an existing export) become that sheet's CSV export, with
// the tab kept and every tracking parameter dropped; any other public https link is a CSV link; userinfo tricks,
// lookalike hosts, local and private addresses, other schemes and over-long links are refused.
// Method: a table of known-good links with the address each must become, and a table of known-bad links with the
// problem each must give, run through the shipped parser from dist. The source descriptor parser is checked to take
// what the parser makes and refuse what it refuses.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isGoogleLink, parseSheetLink, SHEET_LINK_LIMITS, sheetTabOf } from '#dist/shared/properties/cmsSources/sheet/sheetLink.js';
import { parseSourceConfig } from '#dist/shared/properties/cmsSources/sourceConfig.js';

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd';
const PUB = '2PACX-1vQ0123456789abcdefABCDEF_-0123456789abcdefABCDEF';
const SHEET = `https://docs.google.com/spreadsheets/d/${ID}`;
const PUBLISHED = `https://docs.google.com/spreadsheets/d/e/${PUB}`;

test('Google Sheets links in every shape become the sheet’s CSV export, keeping the tab', () => {
  const cases: readonly (readonly [string, string, string, string | undefined])[] = [
    [`${SHEET}/edit`, `${SHEET}/export?format=csv`, `${SHEET}/edit`, undefined],
    [`${SHEET}/edit#gid=0`, `${SHEET}/export?format=csv&gid=0`, `${SHEET}/edit#gid=0`, '0'],
    [`${SHEET}/edit?usp=sharing`, `${SHEET}/export?format=csv`, `${SHEET}/edit`, undefined],
    [`${SHEET}/edit?usp=sharing&ouid=1234&rtpof=true&sd=true`, `${SHEET}/export?format=csv`, `${SHEET}/edit`, undefined],
    [`${SHEET}/edit?gid=123456789#gid=123456789`, `${SHEET}/export?format=csv&gid=123456789`, `${SHEET}/edit#gid=123456789`, '123456789'],
    [`${SHEET}/edit?resourcekey=abc#gid=42`, `${SHEET}/export?format=csv&gid=42`, `${SHEET}/edit#gid=42`, '42'],
    [`${SHEET}`, `${SHEET}/export?format=csv`, `${SHEET}/edit`, undefined],
    [`${SHEET}/`, `${SHEET}/export?format=csv`, `${SHEET}/edit`, undefined],
    [`${SHEET}/view`, `${SHEET}/export?format=csv`, `${SHEET}/edit`, undefined],
    [`${SHEET}/htmlview#gid=7`, `${SHEET}/export?format=csv&gid=7`, `${SHEET}/edit#gid=7`, '7'],
    [`${SHEET}/export?format=xlsx&gid=5`, `${SHEET}/export?format=csv&gid=5`, `${SHEET}/edit#gid=5`, '5'],
    [`${SHEET}/export?format=csv&gid=5`, `${SHEET}/export?format=csv&gid=5`, `${SHEET}/edit#gid=5`, '5'],
    [`https://docs.google.com/spreadsheets/u/1/d/${ID}/edit#gid=3`, `${SHEET}/export?format=csv&gid=3`, `${SHEET}/edit#gid=3`, '3'],
    [`  ${SHEET}/edit#gid=9  `, `${SHEET}/export?format=csv&gid=9`, `${SHEET}/edit#gid=9`, '9'],
    [`https://DOCS.Google.com/spreadsheets/d/${ID}/edit`, `${SHEET}/export?format=csv`, `${SHEET}/edit`, undefined],
    [`https://docs.google.com:443/spreadsheets/d/${ID}/edit`, `${SHEET}/export?format=csv`, `${SHEET}/edit`, undefined],
  ];
  for (const [input, exportUrl, openUrl, tab] of cases) {
    const parsed = parseSheetLink(input);
    assert.ok(parsed.ok, input);
    assert.equal(parsed.value.kind, 'google-sheet', input);
    assert.equal(parsed.value.exportUrl, exportUrl, input);
    assert.equal(parsed.value.openUrl, openUrl, input);
    assert.equal(sheetTabOf(parsed.value), tab, input);
    assert.ok(isGoogleLink(parsed.value));
    // Parsing the address it makes gives the same address: what the loader stores reads back unchanged.
    const again = parseSheetLink(parsed.value.exportUrl);
    assert.ok(again.ok);
    assert.equal(again.value.exportUrl, exportUrl, `${input} is stable`);
  }
});

test('“Publish to web” links become the published CSV, with the tab when one is named', () => {
  const cases: readonly (readonly [string, string, string])[] = [
    [`${PUBLISHED}/pubhtml`, `${PUBLISHED}/pub?output=csv`, `${PUBLISHED}/pubhtml`],
    [`${PUBLISHED}/pub?output=csv`, `${PUBLISHED}/pub?output=csv`, `${PUBLISHED}/pubhtml`],
    [`${PUBLISHED}/pub?output=tsv`, `${PUBLISHED}/pub?output=csv`, `${PUBLISHED}/pubhtml`],
    [`${PUBLISHED}/pub?gid=0&single=true&output=csv`, `${PUBLISHED}/pub?gid=0&single=true&output=csv`, `${PUBLISHED}/pubhtml?gid=0&single=true`],
    [`${PUBLISHED}/pubhtml?gid=17&single=true`, `${PUBLISHED}/pub?gid=17&single=true&output=csv`, `${PUBLISHED}/pubhtml?gid=17&single=true`],
  ];
  for (const [input, exportUrl, openUrl] of cases) {
    const parsed = parseSheetLink(input);
    assert.ok(parsed.ok, input);
    assert.equal(parsed.value.kind, 'google-published', input);
    assert.equal(parsed.value.exportUrl, exportUrl, input);
    assert.equal(parsed.value.openUrl, openUrl, input);
    const again = parseSheetLink(parsed.value.exportUrl);
    assert.ok(again.ok);
    assert.equal(again.value.exportUrl, exportUrl, `${input} is stable`);
  }
});

test('any other public https link is a CSV link: its path and query kept, its fragment dropped', () => {
  const cases: readonly (readonly [string, string, string])[] = [
    ['https://data.example.com/team.csv', 'https://data.example.com/team.csv', 'data.example.com'],
    ['https://data.example.com/export?format=csv&token=abc#top', 'https://data.example.com/export?format=csv&token=abc', 'data.example.com'],
    ['https://data.example.com:8443/a.csv', 'https://data.example.com:8443/a.csv', 'data.example.com'],
    ['https://raw.githubusercontent.com/org/repo/main/data.csv', 'https://raw.githubusercontent.com/org/repo/main/data.csv', 'raw.githubusercontent.com'],
    ['https://bücher.de/liste.csv', 'https://xn--bcher-kva.de/liste.csv', 'xn--bcher-kva.de'],
  ];
  for (const [input, exportUrl, host] of cases) {
    const parsed = parseSheetLink(input);
    assert.ok(parsed.ok, input);
    assert.equal(parsed.value.kind, 'csv-link', input);
    assert.equal(parsed.value.exportUrl, exportUrl, input);
    assert.equal(parsed.value.openUrl, exportUrl, input);
    assert.ok(parsed.value.kind === 'csv-link' && parsed.value.host === host, input);
    assert.equal(isGoogleLink(parsed.value), false);
  }
});

test('bad links are refused with the reason the toast gives', () => {
  const cases: readonly (readonly [string, string])[] = [
    ['', 'empty'],
    ['   ', 'empty'],
    ['not a link', 'not-a-link'],
    ['docs.google.com/spreadsheets/d/x', 'not-a-link'],
    [`http://docs.google.com/spreadsheets/d/${ID}/edit`, 'not-https'],
    ['ftp://example.com/a.csv', 'not-https'],
    ['file:///etc/passwd', 'not-https'],
    ['javascript:alert(1)', 'not-https'],
    ['data:text/csv,a,b', 'not-https'],
    // Userinfo tricks: the real host is after the @.
    [`https://docs.google.com@attacker.net/spreadsheets/d/${ID}/edit`, 'credentials'],
    [`https://user:pass@docs.google.com/spreadsheets/d/${ID}/edit`, 'credentials'],
    ['https://@data.example.com/a.csv', 'credentials'],
    ['https://user@data.example.com/a.csv', 'credentials'],
    // This computer, local and private networks, cloud metadata, low ports.
    ['https://localhost/a.csv', 'private-address'],
    ['https://127.0.0.1/a.csv', 'private-address'],
    ['https://2130706433/a.csv', 'private-address'],
    ['https://[::1]/a.csv', 'private-address'],
    ['https://192.168.1.10/a.csv', 'private-address'],
    ['https://10.0.0.5/a.csv', 'private-address'],
    ['https://169.254.169.254/latest/meta-data', 'private-address'],
    ['https://metadata.google.internal/computeMetadata/v1/', 'private-address'],
    ['https://printer.local/a.csv', 'private-address'],
    ['https://data.example.com:22/a.csv', 'private-address'],
    // Lookalikes of docs.google.com carrying a Sheets path.
    [`https://docs.google.com.attacker.net/spreadsheets/d/${ID}/edit`, 'lookalike'],
    [`https://docs-google.com/spreadsheets/d/${ID}/edit`, 'lookalike'],
    [`https://docs.goog1e.com/spreadsheets/d/${ID}/edit`, 'lookalike'],
    [`https://sheets.google.com/spreadsheets/d/${ID}/edit`, 'lookalike'],
    [`https://xn--dcs-google-e6a.com/spreadsheets/d/${ID}/edit`, 'lookalike'],
    // Google, but not a sheet; or a Sheets address Stacki does not know.
    [`https://docs.google.com/document/d/${ID}/edit`, 'not-a-sheet'],
    [`https://docs.google.com/forms/d/${ID}/viewform`, 'not-a-sheet'],
    ['https://docs.google.com/', 'not-a-sheet'],
    ['https://docs.google.com/spreadsheets/', 'unknown-sheet-link'],
    ['https://docs.google.com/spreadsheets/d/short/edit', 'unknown-sheet-link'],
    [`https://docs.google.com/spreadsheets/d/${ID}/gviz/tq?tqx=out:csv`, 'unknown-sheet-link'],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit/extra`, 'unknown-sheet-link'],
    [`https://docs.google.com/spreadsheets/d/${'x'.repeat(129)}/edit`, 'unknown-sheet-link'],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=abc`, 'unknown-sheet-link'],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=12345678901`, 'unknown-sheet-link'],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit?gid=1#gid=2`, 'unknown-sheet-link'],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit?gid=1&gid=2`, 'unknown-sheet-link'],
    [`https://docs.google.com:8443/spreadsheets/d/${ID}/edit`, 'unknown-sheet-link'],
    [`https://docs.google.com/spreadsheets/d/${ID}/edit\u0000`, 'not-a-link'],
    [`https://docs.google.com/spreadsheets/d/${ID}/ed it`, 'not-a-link'],
    [`https://docs.google.com/spreadsheets/d/e/${PUB}/edit`, 'unknown-sheet-link'],
    // Too long: the source descriptor's own bound.
    [`https://data.example.com/${'a'.repeat(SHEET_LINK_LIMITS.linkCharsMax)}.csv`, 'too-long'],
  ];
  for (const [input, problem] of cases) {
    const parsed = parseSheetLink(input);
    assert.equal(parsed.ok, false, `${input} is refused`);
    assert.ok(!parsed.ok && parsed.error === problem, `${input}: expected ${problem}, got ${parsed.ok ? 'ok' : parsed.error}`);
  }
});

test('the source descriptor takes what the parser makes and refuses what it refuses', () => {
  const good = parseSourceConfig({ stacki: 1, kind: 'sheet-link', url: `${SHEET}/export?format=csv&gid=0`, idColumn: 'slug' });
  assert.ok(good.ok);
  assert.deepEqual(good.value, {
    kind: 'sheet-link',
    url: `${SHEET}/export?format=csv&gid=0`,
    idColumn: 'slug',
    delimiter: 'comma',
    header: 'first-row',
    snapshot: undefined,
  });
  const full = parseSourceConfig({
    stacki: 1,
    kind: 'sheet-link',
    url: 'https://data.example.com/a.csv',
    idColumn: 'id',
    delimiter: 'semicolon',
    header: 'none',
    snapshot: 'src/data/team.snapshot.csv',
  });
  assert.ok(full.ok && full.value.kind === 'sheet-link' && full.value.snapshot === 'src/data/team.snapshot.csv');
  const bad = [
    { url: 'http://data.example.com/a.csv' },
    { url: 'https://127.0.0.1/a.csv' },
    { url: `https://docs.google.com.attacker.net/spreadsheets/d/${ID}/edit` },
    { url: 'https://data.example.com/a.csv', delimiter: 'space' },
    { url: 'https://data.example.com/a.csv', header: 'second-row' },
    { url: 'https://data.example.com/a.csv', snapshot: '../outside.csv' },
    { url: 'https://data.example.com/a.csv', snapshot: '/etc/passwd.csv' },
    { url: 'https://data.example.com/a.csv', snapshot: 'src/data/team.json' },
    { url: 'https://data.example.com/a.csv', snapshot: 'src\\data\\team.csv' },
  ];
  for (const fields of bad) {
    const parsed = parseSourceConfig({ stacki: 1, kind: 'sheet-link', idColumn: 'slug', ...fields });
    assert.equal(parsed.ok, false, JSON.stringify(fields));
  }
});
