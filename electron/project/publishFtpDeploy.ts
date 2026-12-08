// A custom host that deploys over FTP: Stacki builds, then uploads the build folder to the server folder the settings
// name. The login (username and password) is kept sealed in the deploy link store (deployLinkStore.ts), never in the
// project, and is sent only to the server, port and protocol it was typed for, so editing the committed settings
// cannot redirect it. Files on the server are overwritten or added. They are deleted only when the settings ask, and
// only those Stacki uploaded before (publishFtpCleanup.ts).
import path from 'node:path';
import { isIP } from 'node:net';
import { TLSSocket } from 'node:tls';
import { stat } from 'node:fs/promises';
import { Client, FTPError } from 'basic-ftp';
import { assert } from '../../shared/core/assert';
import { err, ok, type Result } from '../../shared/core/result';
import { described, type Described } from '../../shared/properties/i18n/messageRef';
import { isCertificateFingerprint, parseFtpLogin, type FtpLogin } from '../../shared/properties/publishDeployLink';
import { FTP_HOST, type FtpServer } from '../../shared/properties/publishConfig';
import { astroConfigSource, outputDirectory } from './publishSiteBuild';
import { buildFiles, deleteFiles, readFileList, staleFiles, writeFileList } from './publishFtpCleanup';

export const FTP_DEPLOY_LIMITS = {
  /** How long one FTP command or transfer may stay silent. The whole upload has no deadline: a site may be any size. */
  idleTimeoutMs: 30_000,
} as const satisfies Record<string, number>;

/** The kept login, when it belongs to `server`. */
export function ftpLoginFor(server: FtpServer, secret: string): Result<FtpLogin, Described> {
  const login = parseFtpLogin(secret);
  if (!login.ok) {
    return err(described('publish.custom.ftp.loginMissing'));
  }
  if (login.value.protocol !== server.protocol) {
    return err(described('publish.custom.ftp.loginOtherServer'));
  }
  if (login.value.host !== server.host) {
    return err(described('publish.custom.ftp.loginOtherServer'));
  }
  if (login.value.port !== server.port) {
    return err(described('publish.custom.ftp.loginOtherServer'));
  }
  return login;
}

/** The folder Astro builds into, read from its config as data. */
export async function ftpBuildFolder(root: string): Promise<Result<string, Described>> {
  const directory = outputDirectory(await astroConfigSource(root));
  if (directory === undefined) {
    return err(described('publish.custom.ftp.outputUnknown'));
  }
  return ok(path.join(root, directory));
}

export async function deployFtp(root: string, server: FtpServer, login: FtpLogin): Promise<Result<undefined, Described>> {
  assert(login.host === server.host, 'An FTP login is sent only to its own server');
  const folder = await ftpBuildFolder(root);
  if (!folder.ok) {
    return folder;
  }
  const built = await stat(folder.value).then(
    (metadata) => metadata.isDirectory(),
    () => false,
  );
  if (!built) {
    return err(described('publish.custom.ftp.outputMissing'));
  }
  // A passive-mode answer naming another host is refused, so a server cannot point the upload somewhere else.
  const client = new Client(FTP_DEPLOY_LIMITS.idleTimeoutMs, { allowSeparateTransferHost: false });
  try {
    const signedIn = await signIn(client, server, login);
    if (!signedIn.ok) {
      return signedIn;
    }
    await client.ensureDir(server.remoteDirectory);
    const current = await buildFiles(folder.value);
    const previous = await readFileList(client);
    // Uploaded first and deleted after, so the live site is never missing a page it still links to.
    await client.uploadFromDir(folder.value);
    const stale = staleFiles(previous, current);
    const left = server.removeDeletedFiles === true ? await deleteFiles(client, stale) : stale;
    await writeFileList(client, [...current, ...left]);
    return ok(undefined);
  } catch (failure: unknown) {
    return err(await ftpFailure(server, failure));
  } finally {
    client.close();
  }
}

// Node refuses an IP address as the TLS server name; an IP is then checked against the certificate's IP entries.
function tlsOptions(server: FtpServer) {
  return { host: server.host, ...(isIP(server.host) === 0 ? { servername: server.host } : {}) };
}

/**
 * Connects and logs in. Normally the certificate is verified against the server name. Where the person trusted one
 * certificate, that exact one is required instead, and it is compared before the password is sent.
 */
async function signIn(client: Client, server: FtpServer, login: FtpLogin): Promise<Result<undefined, Described>> {
  const pinned = server.protocol === 'ftps' ? login.certificate : undefined;
  if (pinned === undefined) {
    await client.access({
      host: server.host,
      port: server.port,
      user: login.username,
      password: login.password,
      // Explicit TLS (AUTH TLS); plain FTP only when chosen.
      secure: server.protocol === 'ftps',
      secureOptions: { ...tlsOptions(server), rejectUnauthorized: true },
    });
    return ok(undefined);
  }
  await client.connect(server.host, server.port);
  await client.useTLS({ ...tlsOptions(server), rejectUnauthorized: false });
  const fingerprint = peerFingerprint(client.ftp.socket);
  if (fingerprint !== pinned) {
    return err(
      fingerprint === undefined ? described('publish.custom.ftp.connectionFailed') : described('publish.custom.ftp.certificateChanged', { fingerprint }),
    );
  }
  pinDataConnections(client, pinned);
  await client.sendIgnoringError('OPTS UTF8 ON');
  await client.login(login.username, login.password);
  await client.useDefaultSettings();
  return ok(undefined);
}

// Each file travels on its own connection. It must resume the checked session or show the trusted certificate.
function pinDataConnections(client: Client, pinned: string): void {
  // basic-ftp offers this one hook before a data connection is used, and replaces it with the passive mode that worked
  // after the first transfer. An accessor keeps the check around whatever mode it settles on.
  let prepare = client.prepareTransfer;
  const checked: typeof prepare = async (context) => {
    const response = await prepare(context);
    const socket = context.dataSocket;
    if (socket instanceof TLSSocket) {
      socket.prependOnceListener('secureConnect', () => {
        if (!socket.isSessionReused() && peerFingerprint(socket) !== pinned) {
          socket.destroy(new Error('The data connection showed another certificate.'));
        }
      });
    }
    return response;
  };
  Object.defineProperty(client, 'prepareTransfer', {
    configurable: true,
    get: () => checked,
    set: (next: typeof prepare) => {
      prepare = next;
    },
  });
}

function peerFingerprint(socket: unknown): string | undefined {
  if (!(socket instanceof TLSSocket)) {
    return undefined;
  }
  const fingerprint: unknown = socket.getPeerCertificate().fingerprint256;
  return isCertificateFingerprint(fingerprint) ? fingerprint : undefined;
}

/** The fingerprint of a certificate that did not verify, read on a connection of its own that sends no login. */
async function serverFingerprint(server: FtpServer): Promise<string | undefined> {
  const client = new Client(FTP_DEPLOY_LIMITS.idleTimeoutMs, { allowSeparateTransferHost: false });
  try {
    await client.connect(server.host, server.port);
    await client.useTLS({ ...tlsOptions(server), rejectUnauthorized: false });
    return peerFingerprint(client.ftp.socket);
  } catch {
    return undefined;
  } finally {
    client.close();
  }
}

/** A fixed sentence per kind of failure: a server's own words could quote the username, and are dropped. */
async function ftpFailure(server: FtpServer, failure: unknown): Promise<Described> {
  if (failure instanceof FTPError) {
    return failure.code === 530 ? described('publish.custom.ftp.loginRefused') : described('publish.custom.ftp.serverRefused', { code: String(failure.code) });
  }
  const code = failure instanceof Error && 'code' in failure ? failure.code : undefined;
  const mismatch = code === 'ERR_TLS_CERT_ALTNAME_INVALID';
  if (mismatch || (typeof code === 'string' && CERTIFICATE_ERRORS.has(code))) {
    const fingerprint = await serverFingerprint(server);
    if (fingerprint === undefined) {
      return described('publish.custom.ftp.connectionFailed');
    }
    // Shared hosting serves one certificate for the machine's own name, not the site's: name it, so the fix is one edit.
    const name = mismatch ? certificateName(failure) : undefined;
    return name === undefined
      ? described('publish.custom.ftp.certificateInvalid', { fingerprint })
      : described('publish.custom.ftp.certificateName', { name, fingerprint });
  }
  return described('publish.custom.ftp.connectionFailed');
}

// Node's codes for a certificate that does not verify: untrusted, self-signed, expired or not yet valid.
const CERTIFICATE_ERRORS: ReadonlySet<string> = new Set([
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

/** The first exact DNS name the server's certificate is for. It comes from the server, so only a valid host name is shown. */
export function certificateName(failure: unknown): string | undefined {
  if (typeof failure !== 'object' || failure === null || !('cert' in failure)) {
    return undefined;
  }
  const { cert } = failure;
  const names = typeof cert === 'object' && cert !== null && 'subjectaltname' in cert ? cert.subjectaltname : undefined;
  if (typeof names !== 'string') {
    return undefined;
  }
  // A wildcard (*.example.com) names no one server to type, so it is skipped.
  const name = names
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith('DNS:'))
    .map((entry) => entry.slice(4).toLowerCase())
    .find((entry) => FTP_HOST.test(entry));
  assert(name === undefined || !name.includes('*'), 'A certificate name shown is one server, not a wildcard');
  return name;
}
