// What a build with @astrojs/cloudflare 15 leaves for `cf deploy --prebuilt`: `.cloudflare/output/v1`, with one
// config.json, and one worker.config.json for the site's Worker holding every setting as Cloudflare's own tools resolved
// it. This is read, never worked out here, to see what a deploy would take; and, in the copy being published only, the
// Worker's name and account are set to the ones chosen in Publish settings.
//
// Why by editing the copy's file: `cf deploy` has no option for a name or an account. Wrangler had `--name` and a config
// with the account, which is how the same choice reaches a deploy on adapters up to 14 (publishWorkerConfig.ts).
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { err, ok, type Result } from '../../../shared/core/result';
import { described, type Described } from '../../../shared/properties/i18n/messageRef';
import { workerTable } from './configReader';

type Table = Readonly<Record<string, unknown>>;

const OUTPUT = path.join('.cloudflare', 'output', 'v1');

export interface CloudflareOutput {
  /** The mode it was built for: `production` without `--mode`. */
  readonly mode: string;
  /** What the deploy would take, in the shape of a Wrangler file (configReader.ts). */
  readonly table: Table;
}

interface OutputFiles {
  readonly configFile: string;
  readonly config: Table;
  readonly workerFile: string;
  readonly worker: Table;
}

export async function readCloudflareOutput(root: string): Promise<Result<CloudflareOutput, Described>> {
  const files = await outputFiles(root);
  if (!files.ok) {
    return files;
  }
  const { config, worker } = files.value;
  const mode = toRecord(config['buildContext'])?.['mode'];
  const table = workerTable({ ...toRecord(config['settings']), containers: config['containers'] }, worker);
  if (table === undefined || typeof mode !== 'string') {
    return err(described('publish.cloudflare.outputUnreadable'));
  }
  return ok({ mode, table });
}

export interface OutputTarget {
  readonly account: string;
  readonly worker: string;
  /** `alone`: a second Worker of the same site, without the addresses and jobs that belong to the first. */
  readonly takes: 'everything' | 'alone';
}

/** Points the built copy at the chosen account and Worker. Only ever called on a publish's own copy of the site. */
export async function aimCloudflareOutput(root: string, target: OutputTarget): Promise<Result<undefined, Described>> {
  assert(target.account.length > 0, 'A deploy has an account');
  assert(target.worker.length > 0, 'A deploy names its Worker');
  const files = await outputFiles(root);
  if (!files.ok) {
    return files;
  }
  const { configFile, config, workerFile, worker } = files.value;
  const { domains, triggers, ...kept } = worker;
  const aimed = target.takes === 'alone' ? { ...kept, name: target.worker, workersDev: true } : { ...worker, name: target.worker };
  assert(target.takes === 'everything' || !('domains' in aimed), 'A Worker of its own takes no address from the first');
  void domains;
  void triggers;
  await writeFile(configFile, JSON.stringify({ ...config, settings: { ...toRecord(config['settings']), accountId: target.account } }), 'utf8');
  await writeFile(workerFile, JSON.stringify(aimed), 'utf8');
  return ok(undefined);
}

async function outputFiles(root: string): Promise<Result<OutputFiles, Described>> {
  const configFile = path.join(root, OUTPUT, 'config.json');
  const workerFile = path.join(root, OUTPUT, 'workers', 'default', 'worker.config.json');
  const [config, worker] = await Promise.all([readTable(configFile), readTable(workerFile)]);
  if (config === 'missing' || worker === 'missing') {
    return err(described('publish.cloudflare.noOutput'));
  }
  if (config === 'unreadable' || worker === 'unreadable') {
    return err(described('publish.cloudflare.outputUnreadable'));
  }
  return ok({ configFile, config, workerFile, worker });
}

async function readTable(file: string): Promise<Table | 'missing' | 'unreadable'> {
  let source: string;
  try {
    source = await readFile(file, 'utf8');
  } catch (failure: unknown) {
    return failure instanceof Error && 'code' in failure && failure.code === 'ENOENT' ? 'missing' : 'unreadable';
  }
  try {
    const value: unknown = JSON.parse(source);
    return toRecord(value) ?? 'unreadable';
  } catch {
    return 'unreadable';
  }
}
