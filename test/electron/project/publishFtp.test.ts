// Goal: a custom host that deploys by FTP uploads exactly the build folder into the named server folder, refuses
// before pushing when it has no login for that server, and never lets the login reach a tracked file, another
// server or a message; it deletes only files it uploaded earlier, and trusts only the certificate chosen. Method: the real publisher on a temporary Git project with a local bare remote, a build script
// that writes `dist/`, a stand-in for the computer's encryption, and a plain-FTP server on 127.0.0.1 that records every
// login it is offered. The parsers are driven directly for their refusals.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { DesktopPublisher } from '#dist/electron/project/publisher.js';
import { PUBLISH_TEMPORARY_SEAMS } from '#dist/electron/project/publishTemporary.js';
import { DEFAULT_PUBLISH_CONFIG, parseCustomHosting, type CustomHosting } from '#dist/shared/properties/publishConfig.js';
import { ftpLoginLink, maskDeployLink, parseDeployLinkState, parseFtpLogin } from '#dist/shared/properties/publishDeployLink.js';
import { fakeLinkStore, filesUnder, finished, publishSite, write } from '../../helpers/publishSite.ts';
import { fakeFtpServer } from '../../helpers/fakeFtpServer.ts';
import { certificateName, deployFtp } from '#dist/electron/project/publishFtpDeploy.js';
import { FTP_FILE_LIST, parseFileList, staleFiles } from '#dist/electron/project/publishFtpCleanup.js';
import { isFtpMaskFor, trustedFtpLoginLink } from '#dist/shared/properties/publishDeployLink.js';
import type { FtpServer } from '#dist/shared/properties/publishConfig.js';

const PASSWORD = 'p@ss:w/rd SECRET%42';
const USERNAME = 'deploy@example.test';
const BUILD = `const fs = require('node:fs');
fs.mkdirSync('dist/assets', { recursive: true });
fs.writeFileSync('dist/index.html', '<h1>Home</h1>');
fs.writeFileSync('dist/assets/site.css', 'body{}');`;

function ftpHosting(port: number, remoteDirectory = '/public_html'): CustomHosting {
  return { deploy: 'ftp', protocol: 'ftp', host: '127.0.0.1', port, remoteDirectory };
}

async function ftpServer(context: TestContext, password: string) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-ftp-server-'));
  context.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return fakeFtpServer(context, folder, { username: USERNAME, password });
}

async function ftpSite(context: TestContext, port: number) {
  return publishSite(context, {
    publish: { ...DEFAULT_PUBLISH_CONFIG, customHosting: ftpHosting(port) },
    files: { 'package.json': JSON.stringify({ scripts: { build: 'node build.cjs' } }), 'build.cjs': BUILD },
  });
}

test('the settings file takes a server, port, protocol and folder, and refuses a login or a path that escapes', () => {
  assert.deepEqual(parseCustomHosting({ deploy: 'ftp', protocol: 'ftps', host: 'FTP.Example.com', port: 21, remoteDirectory: '/public_html/' }), {
    deploy: 'ftp',
    protocol: 'ftps',
    host: 'ftp.example.com',
    port: 21,
    remoteDirectory: '/public_html',
  });
  const valid = { deploy: 'ftp', protocol: 'ftps', host: 'ftp.example.com', port: 21, remoteDirectory: '/' };
  for (const bad of [
    { ...valid, protocol: 'sftp' },
    { ...valid, host: 'ftp://ftp.example.com' },
    { ...valid, host: 'user@ftp.example.com' },
    { ...valid, host: '' },
    { ...valid, port: 0 },
    { ...valid, port: 65_536 },
    { ...valid, port: '21' },
    { ...valid, remoteDirectory: 'public_html' },
    { ...valid, remoteDirectory: '/site/../etc' },
    { ...valid, password: 'secret' },
    { ...valid, username: 'someone' },
  ]) {
    assert.throws(() => parseCustomHosting(bad), JSON.stringify(bad));
  }
});

test('a login survives any character in its password, and its mask shows the server alone', () => {
  const link = ftpLoginLink({ protocol: 'ftps', host: 'ftp.example.com', port: 2121 }, USERNAME, PASSWORD);
  const login = parseFtpLogin(link);
  assert.deepEqual(login.ok ? login.value : login.error, { protocol: 'ftps', host: 'ftp.example.com', port: 2121, username: USERNAME, password: PASSWORD });
  const mask = maskDeployLink(link);
  assert.equal(mask, 'ftps://ftp.example.com:2121/••••••••');
  assert.deepEqual(parseDeployLinkState({ kind: 'saved', mask }), { kind: 'saved', mask });
  // A producer that answered with the login itself is refused before a screen draws it.
  assert.throws(() => parseDeployLinkState({ kind: 'saved', mask: link }));
  for (const bad of ['ftp://ftp.example.com/', 'ftp://user:pw@ftp.example.com/folder', 'sftp://user:pw@ftp.example.com/', 'https://user:pw@host/']) {
    assert.equal(parseFtpLogin(bad).ok, false, bad);
  }
});

test('an FTP publish builds, pushes, then uploads the build folder into the server folder', async (context) => {
  const server = await ftpServer(context, PASSWORD);
  const site = await ftpSite(context, server.port);
  const store = fakeLinkStore(site.userData);
  assert.equal((await store.save(site.root, ftpLoginLink({ protocol: 'ftp', host: '127.0.0.1', port: server.port }, USERNAME, PASSWORD))).ok, true);
  write(site.root, 'page.txt', 'Edit');
  const publisher = new DesktopPublisher(PUBLISH_TEMPORARY_SEAMS, { deployLinks: store });
  publisher.start(site.root, 'all', 'Update');
  assert.deepEqual(await finished(publisher, site.root), { kind: 'done', github: true, hosting: true, handoff: 'ftp' });
  assert.equal(fs.readFileSync(path.join(server.root, 'public_html', 'index.html'), 'utf8'), '<h1>Home</h1>');
  assert.equal(fs.readFileSync(path.join(server.root, 'public_html', 'assets', 'site.css'), 'utf8'), 'body{}');
  assert.deepEqual(server.logins, [{ username: USERNAME, password: PASSWORD }]);
  // The password never reaches the project, its history or the published settings.
  for (const file of filesUnder(site.root, ['node_modules'])) {
    assert.equal(fs.readFileSync(file).includes('SECRET'), false, file);
  }
});

test('no login, or one saved for another server, stops before pushing and reaches no server', async (context) => {
  const server = await ftpServer(context, PASSWORD);
  const site = await ftpSite(context, server.port);
  const store = fakeLinkStore(site.userData);
  const publisher = new DesktopPublisher(PUBLISH_TEMPORARY_SEAMS, { deployLinks: store });
  const before = await site.refs();
  const refused = async (key: string) => {
    write(site.root, 'page.txt', `Edit ${Math.random()}`);
    publisher.start(site.root, 'all', 'Update');
    const state = await finished(publisher, site.root);
    assert.equal(state.kind === 'failed' ? state.messageRef?.key : state.kind, key);
    assert.equal(await site.refs(), before);
  };
  await refused('publish.custom.ftp.loginMissing');
  // Saved for this port, then the committed settings point at another: the login must not follow them.
  await store.save(site.root, ftpLoginLink({ protocol: 'ftp', host: '127.0.0.1', port: server.port + 1 }, USERNAME, PASSWORD));
  await refused('publish.custom.ftp.loginOtherServer');
  await store.save(site.root, 'https://api.host.example/deploy_hooks/abc');
  await refused('publish.custom.ftp.loginMissing');
  assert.deepEqual(server.logins, []);
});

test('a refused password keeps the push and says the login was refused, never what it was', async (context) => {
  const server = await ftpServer(context, 'other');
  const site = await ftpSite(context, server.port);
  const store = fakeLinkStore(site.userData);
  await store.save(site.root, ftpLoginLink({ protocol: 'ftp', host: '127.0.0.1', port: server.port }, USERNAME, PASSWORD));
  write(site.root, 'page.txt', 'Edit');
  const publisher = new DesktopPublisher(PUBLISH_TEMPORARY_SEAMS, { deployLinks: store });
  publisher.start(site.root, 'all', 'Update');
  const state = await finished(publisher, site.root);
  assert.equal(state.kind, 'failed');
  assert.equal(state.kind === 'failed' ? state.messageRef?.key : '', 'publish.custom.ftp.loginRefused');
  assert.equal(state.kind === 'failed' ? state.github : undefined, true);
  assert.equal(JSON.stringify(state).includes('SECRET'), false);
  assert.deepEqual(filesUnder(server.root), []);
});

test('a deploy link publish never sends a saved FTP login as a request', async (context) => {
  const site = await publishSite(context, { publish: { ...DEFAULT_PUBLISH_CONFIG, customHosting: { deploy: 'link' } } });
  const store = fakeLinkStore(site.userData);
  await store.save(site.root, ftpLoginLink({ protocol: 'ftps', host: 'ftp.example.com', port: 21 }, USERNAME, PASSWORD));
  const link = await store.linkToSend(site.root);
  assert.equal(link.ok ? link.value : link.error.messageRef?.key, 'publish.custom.link.missing');
});

test('a certificate for another name is named, so the person can type it; a wildcard or junk is not', () => {
  const mismatch = (subjectaltname: unknown) => Object.assign(new Error('mismatch'), { code: 'ERR_TLS_CERT_ALTNAME_INVALID', cert: { subjectaltname } });
  assert.equal(certificateName(mismatch('DNS:Host.Example.com, DNS:other.example.com')), 'host.example.com');
  assert.equal(certificateName(mismatch('DNS:*.example.com, DNS:ftp.example.com')), 'ftp.example.com');
  assert.equal(certificateName(mismatch('DNS:*.example.com')), undefined);
  assert.equal(certificateName(mismatch('IP Address:10.0.0.1')), undefined);
  assert.equal(certificateName(mismatch('DNS:<script>.example.com')), undefined);
  assert.equal(certificateName(mismatch(42)), undefined);
  assert.equal(certificateName(new Error('no certificate')), undefined);
});

test('only files an earlier publish uploaded and the build dropped are stale', () => {
  assert.deepEqual(staleFiles(['index.html', 'old/page.html', 'About.html'], ['index.html', 'about.html']), ['old/page.html']);
  // An empty build deletes nothing, and a list from the server cannot point outside the folder.
  assert.deepEqual(staleFiles(['index.html'], []), []);
  const hostile = JSON.stringify({ version: 1, files: ['ok.html', '../etc/passwd', '/root', 'a/../../b', 'a\\b', 7, FTP_FILE_LIST] });
  assert.deepEqual(parseFileList(hostile), ['ok.html']);
  assert.deepEqual(parseFileList('not json'), []);
});

test('removing deleted files takes only what Stacki uploaded, and only when asked', async (context) => {
  const server = await ftpServer(context, PASSWORD);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-ftp-site-'));
  context.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  write(server.root, 'mail/inbox.txt', 'not Stacki’s');
  const keep: FtpServer = { protocol: 'ftp', host: '127.0.0.1', port: server.port, remoteDirectory: '/' };
  const login = { protocol: 'ftp', host: '127.0.0.1', port: server.port, username: USERNAME, password: PASSWORD } as const;
  const publish = async (settings: FtpServer) => assert.equal((await deployFtp(folder, settings, login)).ok, true);
  const there = (name: string) => fs.existsSync(path.join(server.root, name));
  write(folder, 'dist/index.html', 'home');
  write(folder, 'dist/blog/post.html', 'post');
  await publish(keep);
  fs.rmSync(path.join(folder, 'dist', 'blog'), { recursive: true });
  await publish(keep);
  assert.equal(there('blog/post.html'), true);
  // Turned on later, it still knows the file an earlier publish left behind, and removes the folder it empties.
  await publish({ ...keep, removeDeletedFiles: true });
  assert.equal(there('blog'), false);
  assert.equal(there('index.html'), true);
  assert.equal(there('mail/inbox.txt'), true);
});

test('a trusted certificate is kept with the login, and a changed server makes the form ask again', () => {
  const server = { protocol: 'ftps', host: 'FTP.example.com', port: 21 } as const;
  const fingerprint = Array.from({ length: 32 }, () => 'AB').join(':');
  const login = parseFtpLogin(trustedFtpLoginLink(ftpLoginLink(server, USERNAME, PASSWORD), fingerprint));
  assert.equal(login.ok ? login.value.certificate : undefined, fingerprint);
  assert.equal(login.ok ? login.value.password : undefined, PASSWORD);
  const mask = maskDeployLink(ftpLoginLink(server, USERNAME, PASSWORD));
  assert.equal(isFtpMaskFor(mask, server), true);
  assert.equal(isFtpMaskFor(mask, { ...server, host: 'other.example.com' }), false);
  assert.equal(isFtpMaskFor(mask, { ...server, protocol: 'ftp' }), false);
});
