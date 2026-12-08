// A plain-FTP server for tests, on 127.0.0.1, serving one folder: the commands a publish sends (login, folders,
// passive data connections, STOR, RETR, DELE and RMD) and nothing else. It records every login it is offered, so a test can prove which
// credentials reached the server and which never did.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { TestContext } from 'node:test';

export interface FakeFtpServer {
  readonly port: number;
  readonly root: string;
  /** Every `USER`/`PASS` pair offered, in order. */
  readonly logins: readonly { readonly username: string; readonly password: string }[];
}

export async function fakeFtpServer(
  context: TestContext,
  root: string,
  login: { readonly username: string; readonly password: string },
): Promise<FakeFtpServer> {
  fs.mkdirSync(root, { recursive: true });
  const logins: { username: string; password: string }[] = [];
  const sockets = new Set<net.Socket>();
  const server = net.createServer((control) => {
    sockets.add(control);
    // A client that closes without QUIT resets the connection; that is how basic-ftp ends, not a failure.
    control.on('error', () => undefined);
    control.on('close', () => sockets.delete(control));
    serve(control, root, login, logins, sockets);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(async () => {
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The fake FTP server has no port.');
  }
  return { port: address.port, root, logins };
}

function serve(
  control: net.Socket,
  root: string,
  login: { readonly username: string; readonly password: string },
  logins: { username: string; password: string }[],
  sockets: Set<net.Socket>,
): void {
  let directory = '/';
  let username = '';
  let signedIn = false;
  let passive: Promise<net.Socket> | undefined;
  const reply = (line: string) => control.write(`${line}\r\n`);
  const local = (name: string) => {
    const target = path.posix.resolve(directory, name);
    return { remote: target, file: path.join(root, ...target.split('/').filter(Boolean)) };
  };
  let pending = '';
  control.setEncoding('utf8');
  reply('220 Fake FTP ready');
  control.on('data', (chunk: string) => {
    pending += chunk;
    let end = pending.indexOf('\r\n');
    while (end >= 0) {
      const line = pending.slice(0, end);
      pending = pending.slice(end + 2);
      void handle(line);
      end = pending.indexOf('\r\n');
    }
  });

  async function handle(line: string): Promise<void> {
    const space = line.indexOf(' ');
    const command = (space < 0 ? line : line.slice(0, space)).toUpperCase();
    const argument = space < 0 ? '' : line.slice(space + 1);
    if (command === 'USER') {
      username = argument;
      reply('331 Password required');
      return;
    }
    if (command === 'PASS') {
      logins.push({ username, password: argument });
      signedIn = username === login.username && argument === login.password;
      reply(signedIn ? '230 Logged in' : '530 Login incorrect');
      return;
    }
    if (command === 'FEAT') {
      reply('211 No features');
      return;
    }
    if (command === 'QUIT') {
      reply('221 Bye');
      control.end();
      return;
    }
    if (!signedIn) {
      reply('530 Not logged in');
      return;
    }
    switch (command) {
      case 'TYPE':
      case 'STRU':
      case 'OPTS':
        reply('200 OK');
        return;
      case 'PWD':
        reply(`257 "${directory}"`);
        return;
      case 'CWD': {
        const target = local(argument);
        if (fs.existsSync(target.file) && fs.statSync(target.file).isDirectory()) {
          directory = target.remote;
          reply('250 OK');
        } else {
          reply('550 No such folder');
        }
        return;
      }
      case 'CDUP':
        directory = path.posix.dirname(directory);
        reply('250 OK');
        return;
      case 'MKD': {
        const target = local(argument);
        fs.mkdirSync(target.file, { recursive: true });
        reply(`257 "${target.remote}" created`);
        return;
      }
      case 'EPSV': {
        const data = net.createServer();
        await new Promise<void>((resolve) => data.listen(0, '127.0.0.1', resolve));
        passive = new Promise((resolve) =>
          data.once('connection', (socket) => {
            sockets.add(socket);
            socket.on('error', () => undefined);
            data.close();
            resolve(socket);
          }),
        );
        const address = data.address();
        reply(`229 Entering Extended Passive Mode (|||${address !== null && typeof address === 'object' ? address.port : 0}|)`);
        return;
      }
      case 'STOR': {
        if (passive === undefined) {
          reply('425 No data connection');
          return;
        }
        const socket = await passive;
        passive = undefined;
        reply('150 Receiving');
        const parts: Buffer[] = [];
        socket.on('data', (part: Buffer) => parts.push(part));
        await new Promise<void>((resolve) => socket.once('close', () => resolve()));
        fs.writeFileSync(local(argument).file, Buffer.concat(parts));
        reply('226 Stored');
        return;
      }
      case 'RETR': {
        const target = local(argument);
        if (passive === undefined || !fs.existsSync(target.file)) {
          reply('551 No such file'); // Not every server says 550.
          return;
        }
        const socket = await passive;
        passive = undefined;
        reply('150 Sending');
        socket.end(fs.readFileSync(target.file), () => reply('226 Sent'));
        return;
      }
      case 'DELE':
      case 'RMD': {
        try {
          const target = local(argument).file;
          if (command === 'DELE') {
            fs.unlinkSync(target);
          } else {
            fs.rmdirSync(target);
          }
          reply('250 Removed');
        } catch {
          reply('550 Could not remove');
        }
        return;
      }
      default:
        reply('502 Not implemented');
    }
  }
}
