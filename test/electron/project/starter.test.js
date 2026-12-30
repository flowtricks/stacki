// Starting a site from a starter.
//
//   node test/electron/project/starter.test.js
//
// The files come from the framework's own scaffolder — `npm create
// lumos@latest my-site` — so what is checked here is the command it is run
// with, and what is true of the folder afterwards: the site's name on the
// package, and a history that is the user's rather than the framework's.
// Keeping the starter's history would put somebody else's commits under their
// first one and leave a remote pointing at a repository they cannot push to,
// which is the remote "publish to GitHub" would then find and refuse.
//
// npm here is a script rather than npm: this is about the command and the
// folder, and a test that downloads a scaffolder is a test that fails when
// somebody else's server does.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createStarter, startSiteHistory, STARTERS } = require('#dist/electron/project/starter.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const git = (cwd, args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });

// A stand-in for `npm`: writes down the arguments it was given, then scaffolds
// what the real one would leave behind — under the starter's own name, since
// naming the site after its folder is the app's promise to keep.
const fakeNpm = (root, name, body) => {
  const script = path.join(root, `${name}.js`);
  fs.writeFileSync(
    script,
    `#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
fs.appendFileSync(
  ${JSON.stringify(path.join(root, 'calls.txt'))},
  process.argv.slice(2).join(' ') + '\\n',
);
const dir = path.join(process.cwd(), process.argv[4]);
${body}
`,
    { mode: 0o755 },
  );
  if (process.platform !== 'win32') {
    return script;
  }
  const command = path.join(root, `${name}.cmd`);
  fs.writeFileSync(command, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
  return command;
};

const SCAFFOLD = `
fs.mkdirSync(path.join(dir, 'src', 'pages'), { recursive: true });
fs.writeFileSync(
  path.join(dir, 'package.json'),
  JSON.stringify(
    { name: 'lumos-for-astro', version: '0.0.1', dependencies: { astro: '^7.1.4' } },
    null,
    2
  )
);
fs.writeFileSync(path.join(dir, 'src', 'pages', 'index.astro'), '<h1>Hi</h1>\\n');
fs.writeFileSync(path.join(dir, 'astro.config.mjs'), 'export default {}\\n');
console.log('Ready.');
`;

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-starter-'));
  const emptyGitConfig = path.join(root, 'empty-git-config');
  fs.writeFileSync(emptyGitConfig, '');
  // Match a first-time Windows installation: Git exists, but no author has
  // ever been configured. Stacki must still leave the starter with a commit.
  process.env.GIT_CONFIG_GLOBAL = emptyGitConfig;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  delete process.env.GIT_AUTHOR_NAME;
  delete process.env.GIT_AUTHOR_EMAIL;
  delete process.env.GIT_COMMITTER_NAME;
  delete process.env.GIT_COMMITTER_EMAIL;
  const npm = fakeNpm(root, 'npm-ok', SCAFFOLD);
  const calls = () => fs.readFileSync(path.join(root, 'calls.txt'), 'utf8').trim().split('\n');

  const parent = path.join(root, 'sites');
  fs.mkdirSync(parent);

  // --- the starter this app ships with ---------------------------------------
  check('Lumos is a starter', !!STARTERS.lumos);
  check("started with the framework's own scaffolder", STARTERS.lumos.create === 'lumos@latest', STARTERS.lumos.create);

  // --- a site ----------------------------------------------------------------
  const log = [];
  const result = await createStarter({
    program: npm,
    parentPath: parent,
    name: 'my-site',
    onLog: (text) => log.push(text),
  });
  const directory = path.join(parent, 'my-site');
  check('the site lands in the folder it was named for', result.projectPath === directory, result.projectPath);
  check('with the starter in it', fs.existsSync(path.join(directory, 'src', 'pages', 'index.astro')));
  check('and its config', fs.existsSync(path.join(directory, 'astro.config.mjs')));

  // The command, as the framework documents it.
  check(
    'it runs npm create lumos@latest, in the chosen folder, under the chosen name',
    calls()[0] === 'create lumos@latest my-site --yes -- --no-install',
    calls()[0],
  );
  check('the log says what it ran', log.join('').includes('> npm create lumos@latest my-site'), log.join(''));

  // Bun runs the scaffolder with its own `create`, which takes no `--yes` and no `--` separator.
  const bunLog = [];
  await createStarter({ program: npm, manager: 'bun', parentPath: parent, name: 'bun-site', onLog: (text) => bunLog.push(text) });
  check('with Bun chosen, it runs bun create without npm-only flags', calls().at(-1) === 'create lumos@latest bun-site --no-install', calls().at(-1));
  // The same with pnpm, so a computer with pnpm and no npm can make a site, and the site's README names pnpm's commands.
  const pnpmLog = [];
  await createStarter({ program: npm, manager: 'pnpm', parentPath: parent, name: 'pnpm-site', onLog: (text) => pnpmLog.push(text) });
  check('with pnpm chosen, it runs pnpm create without npm-only flags', calls().at(-1) === 'create lumos@latest pnpm-site --no-install', calls().at(-1));
  check('and the log names pnpm', pnpmLog.join('').includes('> pnpm create lumos@latest pnpm-site'), pnpmLog.join(''));
  check('and the log names bun', bunLog.join('').includes('> bun create lumos@latest bun-site'), bunLog.join(''));
  check('and shows what it said', log.join('').includes('Ready.'), log.join(''));

  // The package is the site now.
  const pkg = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  check('the package takes the site name', pkg.name === 'my-site', pkg.name);
  check('and keeps everything else', pkg.dependencies?.astro === '^7.1.4');

  // The history is theirs, started by the caller once the install is done.
  check('creating leaves the history to the caller', !fs.existsSync(path.join(directory, '.git')));
  await startSiteHistory(directory, 'Lumos', (text) => log.push(text));
  check('it is a git repository', fs.existsSync(path.join(directory, '.git')));
  const commits = git(directory, ['rev-list', '--count', 'HEAD']).trim();
  check('starting at one commit', commits === '1', `${commits} commits`);
  check(
    'named after what it started from',
    /Start my-site from Lumos/.test(git(directory, ['log', '-1', '--pretty=%s'])),
    git(directory, ['log', '-1', '--pretty=%s']).trim(),
  );
  let remotes = '';
  try {
    remotes = git(directory, ['remote']).trim();
  } catch {
    remotes = '';
  }
  check('and no remote pointing at the starter', remotes === '', remotes);

  // --- what it refuses -------------------------------------------------------
  const refuses = async (options) => {
    try {
      await createStarter({ program: npm, parentPath: parent, ...options });
      return '';
    } catch (error) {
      return error.message;
    }
  };
  check('a folder that exists is refused', !!(await refuses({ name: 'my-site' })));
  check('and says so plainly', /already exists/.test(await refuses({ name: 'my-site' })), await refuses({ name: 'my-site' }));
  check('an empty name is refused', /Give the site a name/.test(await refuses({ name: '  ' })));
  check(
    'a name that is not a folder name is refused',
    /letters, numbers/.test(await refuses({ name: 'my site/../etc' })),
    await refuses({ name: 'my site/../etc' }),
  );
  check(
    'a name a scaffolder would read as an option is refused',
    /starting with a dash/.test(await refuses({ name: '--help' })),
    await refuses({ name: '--help' }),
  );
  check('a starter nobody has heard of is refused', /not a starter/.test(await refuses({ starter: 'nope', name: 'x' })));
  check('and so is a folder that is not there', /Choose where/.test(await refuses({ parentPath: path.join(root, 'nowhere'), name: 'x' })));
  check('a refused name never reaches the command line (only the npm, Bun and pnpm sites ran)', calls().length === 3, calls().join(' | '));

  // A scaffolder that fails is a site that was not made, said out loud.
  {
    const broken = fakeNpm(root, 'npm-fails', `console.error('E404 not found'); process.exit(1);`);
    let message = '';
    try {
      await createStarter({ program: broken, parentPath: parent, name: 'doomed' });
    } catch (error) {
      message = error.message;
    }
    check('a scaffolder that fails fails the site', !!message, 'it returned as though it worked');
    check('with what it printed', /E404 not found/.test(message), message);
  }

  // A scaffolder with no npm behind it says so in the terms the user can act on.
  {
    let message = '';
    try {
      await createStarter({
        program: path.join(root, 'nowhere', 'npm'),
        parentPath: parent,
        name: 'nonpm',
      });
    } catch (error) {
      message = error.message;
    }
    check('a missing npm is said in terms of what to install', /npm could not be found\. Install Node\.js/.test(message), message);
  }

  // A scaffolder that starts a history of its own keeps it: its first commit is
  // already the site's, and a second one over the top says nothing.
  {
    const withGit = fakeNpm(
      root,
      'npm-git',
      `${SCAFFOLD}
const { execFileSync } = require('child_process');
const g = (...a) => execFileSync('git', a, { cwd: dir });
g('init', '-b', 'main');
g('add', '-A');
g('-c', 'user.email=t@t', '-c', 'user.name=T',
  'commit', '-m', 'Initial commit from the scaffolder');
`,
    );
    const own = await createStarter({ program: withGit, parentPath: parent, name: 'has-history' });
    await startSiteHistory(own.projectPath, 'Lumos');
    check(
      "the scaffolder's own first commit is left alone",
      /Initial commit from the scaffolder/.test(git(own.projectPath, ['log', '-1', '--pretty=%s'])),
      git(own.projectPath, ['log', '-1', '--pretty=%s']).trim(),
    );
    check('and is still the only one', git(own.projectPath, ['rev-list', '--count', 'HEAD']).trim() === '1');
  }

  // A second site from the same starter is a second site, not a conflict.
  const second = await createStarter({ program: npm, parentPath: parent, name: 'another-site' });
  check('a second site is made alongside the first', fs.existsSync(second.projectPath));
  check('with its own name', JSON.parse(fs.readFileSync(path.join(second.projectPath, 'package.json'), 'utf8')).name === 'another-site');

  removeFolder(root);

  if (failures.length) {
    console.error(`\nstarter: ${failures.length} failed, ${checked - failures.length} passed\n`);
    console.error(failures.join('\n') + '\n');
    process.exit(1);
  }
  console.log(`starter: ${checked} passed`);
})();
