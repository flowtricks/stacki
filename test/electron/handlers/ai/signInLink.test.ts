// Goal: the sign-in page Stacki opens for an agent's CLI is always the whole address the CLI printed, never a piece
// of it (issue 123: a page cut before `redirect_uri` loaded, took the person's email, and then failed with "missing
// redirect_uri parameter"), and never an address off the agent's own hosts.
// Methodology: the pure reader on recorded-style outputs: Claude Code's OSC 8 link plus visible text (2.1.322's long
// OAuth request and 2.1.332's short link), Codex's plain line, the same outputs wrapped at 120 columns, cut at every
// point, with CRLF line ends, behind other addresses, and in bulk; then the address check and the terminal-code
// stripper it reads through. The end-to-end path (AgentSetup opening the page) is in agentSetup.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSignInLink, readSignInLink, SIGN_IN_LINK_LIMITS } from '#dist/electron/handlers/ai/signInLink.js';
import { stripTerminalCodes } from '#dist/electron/handlers/ai/terminalText.js';

const CLAUDE_HOSTS = ['claude.ai', 'claude.com', 'anthropic.com', 'console.anthropic.com', 'platform.claude.com'];
const CODEX_HOSTS = ['auth.openai.com', 'chatgpt.com', 'openai.com'];

/** Claude Code 2.1.322's page, with stand-in challenge and state. */
const CLAUDE_PAGE =
  'https://claude.com/cai/oauth/authorize?code=true&client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e&response_type=code' +
  '&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&scope=org%3Acreate_api_key+user%3Aprofile' +
  '&code_challenge=CHALLENGE&code_challenge_method=S256&state=STATE';
/** Claude Code 2.1.332's short link: no OAuth parameters of its own. */
const CLAUDE_SHORT_PAGE = 'https://claude.ai/oauth/authorize?z-GgRjj9NrR5BOMYbG4upHkimihq70UJh6hfjVqpakGxk';
const CODEX_PAGE =
  'https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_abc&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback' +
  '&scope=openid+profile&code_challenge=C&code_challenge_method=S256&state=S';

/** How Claude Code prints a page: OSC 8 link around the visible address, then the code prompt. */
const claudePrinted = (page: string) =>
  `Opening browser to sign in…\r\nIf the browser didn't open, visit: \x1b]8;;${page}\x07\x1b[94m${page}\x1b[39m\x1b]8;;\x07\r\nPaste code here if prompted > \x1b[?25h`;

const wrapped = (text: string, columns: number, indent: string) => {
  const lines: string[] = [];
  for (let start = 0; start < text.length; start += columns - indent.length) {
    lines.push(`${start === 0 ? '' : indent}${text.slice(start, start + columns - indent.length)}`);
  }
  return lines.join('\n');
};

test('a whole page on one line is read, from the OSC 8 link or the text', () => {
  assert.deepEqual(readSignInLink(claudePrinted(CLAUDE_PAGE), CLAUDE_HOSTS, 'ongoing'), { kind: 'link', url: CLAUDE_PAGE });
  assert.deepEqual(readSignInLink(claudePrinted(CLAUDE_SHORT_PAGE), CLAUDE_HOSTS, 'ongoing'), { kind: 'link', url: CLAUDE_SHORT_PAGE });
  assert.deepEqual(readSignInLink(`Open ${CODEX_PAGE} to sign in.\n`, CODEX_HOSTS, 'ongoing'), { kind: 'link', url: CODEX_PAGE });
  assert.deepEqual(readSignInLink(`go to ${CLAUDE_SHORT_PAGE}). then come back`, CLAUDE_HOSTS, 'ongoing'), { kind: 'link', url: CLAUDE_SHORT_PAGE });
  assert.deepEqual(
    readSignInLink(`visit:\r\n${CODEX_PAGE}\r\n\r\n`, CODEX_HOSTS, 'ongoing'),
    { kind: 'link', url: CODEX_PAGE },
    'CRLF and a blank line end it',
  );
});

test('an OSC 8 link alone is read, its visible text being anything', () => {
  assert.deepEqual(readSignInLink(`\x1b]8;id=1;${CLAUDE_PAGE}\x1b\\Sign in\x1b]8;;\x1b\\`, CLAUDE_HOSTS, 'ongoing'), { kind: 'link', url: CLAUDE_PAGE });
});

test('a page wrapped by line breaks at 120 columns, indented or not, is joined back whole', () => {
  for (const indent of ['', '  ', '\t']) {
    const printed = `If the browser didn't open, visit:\n${wrapped(CLAUDE_PAGE, 120, indent)}\nPaste code here if prompted > `;
    assert.deepEqual(readSignInLink(printed, CLAUDE_HOSTS, 'ongoing'), { kind: 'link', url: CLAUDE_PAGE }, `indent ${JSON.stringify(indent)}`);
    assert.deepEqual(readSignInLink(printed.replaceAll('\n', '\r\n'), CLAUDE_HOSTS, 'ongoing'), { kind: 'link', url: CLAUDE_PAGE }, 'CRLF');
  }
  // The OSC 8 link is whole even where the visible text wraps.
  const linked = `\x1b]8;;${CLAUDE_PAGE}\x07${wrapped(CLAUDE_PAGE, 120, '')}\x1b]8;;\x07\nPaste code`;
  assert.deepEqual(readSignInLink(linked, CLAUDE_HOSTS, 'ongoing'), { kind: 'link', url: CLAUDE_PAGE });
});

test('a page cut at any point by a terminal read is never read as a link while more may come', () => {
  for (const [label, printed, page, hosts] of [
    ['claude OSC 8', claudePrinted(CLAUDE_PAGE), CLAUDE_PAGE, CLAUDE_HOSTS],
    ['claude short link', claudePrinted(CLAUDE_SHORT_PAGE), CLAUDE_SHORT_PAGE, CLAUDE_HOSTS],
    ['claude wrapped', `visit:\n${wrapped(CLAUDE_PAGE, 120, '  ')}\nPaste code here if prompted > `, CLAUDE_PAGE, CLAUDE_HOSTS],
    ['codex', `navigate to this URL to authenticate:\n\n${CODEX_PAGE}\n\nOn a remote machine? `, CODEX_PAGE, CODEX_HOSTS],
  ] as const) {
    for (let cut = 0; cut <= printed.length; cut++) {
      const reading = readSignInLink(printed.slice(0, cut), hosts, 'ongoing');
      if (reading.kind === 'link') {
        assert.equal(reading.url, page, `${label}: only the whole page, cut at ${cut}`);
      }
    }
    assert.deepEqual(readSignInLink(printed, hosts, 'ongoing'), { kind: 'link', url: page }, `${label}: whole once all of it is printed`);
  }
});

test('an OAuth request missing a parameter it needs is never a link, even when the CLI has gone quiet', () => {
  const cut = CLAUDE_PAGE.slice(0, CLAUDE_PAGE.indexOf('&redirect_uri') + 1); // `…response_type=code&`: issue 123's page.
  assert.deepEqual(readSignInLink(`visit: ${cut}\nPaste code here if prompted > `, CLAUDE_HOSTS, 'ongoing'), { kind: 'pending' });
  assert.deepEqual(readSignInLink(`visit: ${cut}\nPaste code here if prompted > `, CLAUDE_HOSTS, 'quiet'), { kind: 'pending' });
  assert.deepEqual(readSignInLink(`\x1b]8;;${cut}\x07x\x1b]8;;\x07`, CLAUDE_HOSTS, 'quiet'), { kind: 'pending' }, 'an OSC 8 link too');
  for (const name of ['client_id', 'response_type', 'redirect_uri', 'code_challenge', 'state']) {
    const without = new URL(CLAUDE_PAGE);
    without.searchParams.delete(name);
    assert.deepEqual(checkSignInLink(without.href, CLAUDE_HOSTS), { kind: 'partial' }, `without ${name}`);
    without.searchParams.set(name, '');
    assert.deepEqual(checkSignInLink(without.href, CLAUDE_HOSTS), { kind: 'partial' }, `with an empty ${name}`);
  }
  assert.deepEqual(checkSignInLink('https://claude.com/cai/oauth/authorize?code=true&', CLAUDE_HOSTS), { kind: 'partial' });
});

test('an address that ends the output waits; once the CLI is quiet it is read as printed', () => {
  const printed = `Visit this page to sign in:\n${CLAUDE_PAGE}`;
  assert.deepEqual(readSignInLink(printed, CLAUDE_HOSTS, 'ongoing'), { kind: 'pending' });
  assert.deepEqual(readSignInLink(`${printed}\n`, CLAUDE_HOSTS, 'ongoing'), { kind: 'pending' }, 'a line break alone may be a wrap');
  assert.deepEqual(readSignInLink(`${printed}\n`, CLAUDE_HOSTS, 'quiet'), { kind: 'link', url: CLAUDE_PAGE });
  assert.deepEqual(readSignInLink('waiting for the browser…', CLAUDE_HOSTS, 'quiet'), { kind: 'none' });
});

test('only https on the agent’s own hosts, without a user name, is ever a page', () => {
  const ended = (text: string) => readSignInLink(`${text} next`, CLAUDE_HOSTS, 'ongoing');
  assert.deepEqual(ended('https://claude.ai.evil.com/x'), { kind: 'none' }, 'a lookalike host');
  assert.deepEqual(ended('https://evil.example.com/oauth/authorize?client_id=x'), { kind: 'none' }, 'another host');
  assert.deepEqual(ended('https://user:pass@claude.ai/x'), { kind: 'none' }, 'user info');
  assert.deepEqual(ended('https://user@claude.ai/x'), { kind: 'none' }, 'a user name alone');
  assert.deepEqual(ended('http://claude.ai/x'), { kind: 'none' }, 'never plain http');
  assert.deepEqual(readSignInLink('\x1b]8;;http://claude.ai/x\x07x\x1b]8;;\x07 next', CLAUDE_HOSTS, 'ongoing'), { kind: 'none' }, 'nor as an OSC 8 link');
  assert.deepEqual(
    ended('https://console.anthropic.com/oauth'),
    { kind: 'link', url: 'https://console.anthropic.com/oauth' },
    'a sub-domain of an allowed host',
  );
});

test('of two pages the first allowed one wins; refused addresses before it are skipped', () => {
  const other = 'https://claude.ai/other';
  assert.deepEqual(readSignInLink(`https://evil.example.com/a ${CLAUDE_SHORT_PAGE} ${other} done`, CLAUDE_HOSTS, 'ongoing'), {
    kind: 'link',
    url: CLAUDE_SHORT_PAGE,
  });
  assert.deepEqual(readSignInLink(`https://claude.com/cai/oauth/authorize?code=true&client_id=x then ${other} done`, CLAUDE_HOSTS, 'ongoing'), {
    kind: 'link',
    url: other,
  });
});

test('huge output is read within its bounds', () => {
  const noise = 'x'.repeat(SIGN_IN_LINK_LIMITS.outputCharsMax * 2);
  assert.deepEqual(readSignInLink(`${noise}${claudePrinted(CLAUDE_PAGE)}`, CLAUDE_HOSTS, 'ongoing'), { kind: 'link', url: CLAUDE_PAGE }, 'the end is read');
  assert.deepEqual(readSignInLink(`${claudePrinted(CLAUDE_PAGE)}${noise}`, CLAUDE_HOSTS, 'ongoing'), { kind: 'none' }, 'only the end');
  const tooLong = `https://claude.ai/x?${'a'.repeat(SIGN_IN_LINK_LIMITS.urlCharsMax)}`;
  assert.deepEqual(checkSignInLink(tooLong, CLAUDE_HOSTS), { kind: 'refused' }, 'an address past the bound');
  const many = Array.from({ length: SIGN_IN_LINK_LIMITS.candidatesMax + 5 }, (_, index) => `https://evil.example.com/${index}`).join(' ');
  assert.deepEqual(
    readSignInLink(`${many} ${CLAUDE_SHORT_PAGE} done`, CLAUDE_HOSTS, 'ongoing'),
    { kind: 'none' },
    'addresses past the bound are not looked at',
  );
  const lines = `visit: https://claude.com/cai/oauth/authorize?code=true\n${'abc\n'.repeat(SIGN_IN_LINK_LIMITS.wrappedLinesMax * 4)}done now`;
  assert.deepEqual(readSignInLink(lines, CLAUDE_HOSTS, 'quiet'), { kind: 'pending' }, 'wrapped lines are joined up to their bound');
});

test('terminal codes are stripped, including a sequence still open at the end', () => {
  assert.equal(stripTerminalCodes('\x1b[2K\x1b[1mBold\x1b[0m\x1b]0;title\x07'), 'Bold');
  assert.equal(stripTerminalCodes('visit: \x1b]8;;https://claude.ai/oauth/authorize?code=tr'), 'visit: ', 'an open OSC 8 link');
  assert.equal(stripTerminalCodes('visit: \x1b]8;;https://claude.ai/x\x1b'), 'visit: ', 'an OSC whose ST is half there');
  assert.equal(stripTerminalCodes('blue \x1b[9'), 'blue ', 'an open colour');
  assert.equal(stripTerminalCodes('end \x1b'), 'end ', 'a lone escape');
  assert.equal(stripTerminalCodes(`\x1b]8;;${CLAUDE_PAGE}\x07\x1b[94mtext\x1b[39m\x1b]8;;\x07`), 'text', 'a finished link');
});
