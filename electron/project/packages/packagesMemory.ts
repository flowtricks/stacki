// What this computer remembers about a project's packages: whether the person allowed the update check and the
// security check (plan 4.1: per project and per computer, off until agreed; a project file can never give it), and
// what the last checks found, so the screen says "Last checked …" offline. Kept in the app's own data folder,
// never in the project, one small file per project named by a digest of its folder. Read back through a parser
// with bounds, like any file the app did not just write.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { toArray, toRecord } from '../../../shared/core/record';
import { ADVISORY_SEVERITIES, CONSENT_STATES, type Advisory, type ConsentState } from '../../../shared/properties/packages/packagesContract';
import { packageNameOf } from '../../../shared/properties/packages/packageNames';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';

export interface LatestRecord {
  readonly version: string;
  readonly deprecated: boolean;
  readonly description: string | undefined;
}

export interface OnlineRecord {
  readonly updates: ConsentState;
  readonly security: ConsentState;
  readonly updatesCheckedAt: number | undefined;
  readonly updatesFailed: boolean;
  readonly latest: ReadonlyMap<string, LatestRecord>;
  readonly securityCheckedAt: number | undefined;
  readonly securityFailed: boolean;
  readonly advisories: readonly Advisory[];
  readonly advisoriesMore: number;
  readonly securitySkipped: number;
}

export const EMPTY_RECORD: OnlineRecord = {
  updates: 'unasked',
  security: 'unasked',
  updatesCheckedAt: undefined,
  updatesFailed: false,
  latest: new Map(),
  securityCheckedAt: undefined,
  securityFailed: false,
  advisories: [],
  advisoriesMore: 0,
  securitySkipped: 0,
};

export interface PackagesMemory {
  readonly read: (root: string) => OnlineRecord;
  readonly write: (root: string, record: OnlineRecord) => void;
}

const FILE_BYTES_MAX = 2 * 1024 * 1024;

function consent(input: unknown): ConsentState {
  return CONSENT_STATES.find((state) => state === input) ?? 'unasked';
}

function time(input: unknown): number | undefined {
  return typeof input === 'number' && Number.isSafeInteger(input) && input > 0 ? input : undefined;
}

function shortString(input: unknown, max: number): string | undefined {
  return typeof input === 'string' && input.length > 0 && input.length <= max ? input : undefined;
}

function parseAdvisory(input: unknown): Advisory | undefined {
  const value = toRecord(input);
  const name = packageNameOf(value?.['package']);
  const severity = ADVISORY_SEVERITIES.find((each) => each === value?.['severity']);
  const id = value?.['id'];
  const version = shortString(value?.['version'], PACKAGES_LIMITS.specCharsMax);
  const title = shortString(value?.['title'], 200);
  const range = shortString(value?.['range'], PACKAGES_LIMITS.specCharsMax);
  if (name === undefined || severity === undefined || typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0) {
    return undefined;
  }
  if (version === undefined || title === undefined || range === undefined) {
    return undefined;
  }
  const fixKnown = value?.['fixKnown'];
  return {
    id,
    package: name,
    version,
    title,
    severity,
    range,
    direct: value?.['direct'] === true,
    fixKnown: typeof fixKnown === 'boolean' ? fixKnown : undefined,
  };
}

/** Parses a remembered record; anything odd falls back to "never asked", so a damaged file can never give consent. */
export function parseOnlineRecord(input: unknown): OnlineRecord {
  const value = toRecord(input);
  if (value === undefined) {
    return EMPTY_RECORD;
  }
  const latest = new Map<string, LatestRecord>();
  for (const [name, entry] of Object.entries(toRecord(value['latest']) ?? {})) {
    const checked = packageNameOf(name);
    const record = toRecord(entry);
    const version = shortString(record?.['version'], PACKAGES_LIMITS.specCharsMax);
    if (checked !== undefined && version !== undefined && latest.size < PACKAGES_LIMITS.latestChecksMax + 1) {
      latest.set(checked, {
        version,
        deprecated: record?.['deprecated'] === true,
        description: shortString(record?.['description'], PACKAGES_LIMITS.descriptionCharsMax),
      });
    }
  }
  const advisories = (toArray(value['advisories']) ?? []).slice(0, PACKAGES_LIMITS.advisoriesMax).flatMap((each) => {
    const parsed = parseAdvisory(each);
    return parsed === undefined ? [] : [parsed];
  });
  const count = (input: unknown): number => (typeof input === 'number' && Number.isSafeInteger(input) && input >= 0 ? input : 0);
  return {
    updates: consent(value['updates']),
    security: consent(value['security']),
    updatesCheckedAt: time(value['updatesCheckedAt']),
    updatesFailed: value['updatesFailed'] === true,
    latest,
    securityCheckedAt: time(value['securityCheckedAt']),
    securityFailed: value['securityFailed'] === true,
    advisories,
    advisoriesMore: count(value['advisoriesMore']),
    securitySkipped: count(value['securitySkipped']),
  };
}

function serialized(record: OnlineRecord): string {
  return JSON.stringify({ ...record, latest: Object.fromEntries(record.latest) });
}

/** One file per project under `folder` (the app's data folder), written whole and atomically. */
export function fileMemory(folder: string): PackagesMemory {
  const fileOf = (root: string): string => path.join(folder, `${createHash('sha256').update(root).digest('hex').slice(0, 32)}.json`);
  return {
    read: (root) => {
      try {
        const file = fileOf(root);
        if (fs.statSync(file).size > FILE_BYTES_MAX) {
          return EMPTY_RECORD;
        }
        const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
        return parseOnlineRecord(parsed);
      } catch {
        return EMPTY_RECORD;
      }
    },
    write: (root, record) => {
      const text = serialized(record);
      if (text.length > FILE_BYTES_MAX) {
        return;
      }
      fs.mkdirSync(folder, { recursive: true });
      const file = fileOf(root);
      const temporary = `${file}.${randomUUID()}.tmp`;
      try {
        fs.writeFileSync(temporary, text, { flag: 'wx', mode: 0o600 });
        fs.renameSync(temporary, file);
      } finally {
        fs.rmSync(temporary, { force: true });
      }
    },
  };
}

/** Kept in memory only: tests, and hosts with nowhere to keep it. */
export function memoryOnly(): PackagesMemory {
  const records = new Map<string, OnlineRecord>();
  return {
    read: (root) => records.get(root) ?? EMPTY_RECORD,
    write: (root, record) => {
      records.set(root, parseOnlineRecord(JSON.parse(serialized(record))));
    },
  };
}
