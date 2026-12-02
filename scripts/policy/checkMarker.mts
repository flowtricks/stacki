// The idle-stop marker (dx-plan.md A1): a check that passed on a clean
// checkout at one HEAD with one toolchain is not run again while HEAD, the
// lockfile, and the Node runtime all stay the same and dist/ is present. The
// tools are deterministic and read the tracked tree plus dist/, so those are the
// inputs the marker names.
//
// It is a cache, not a ledger: `check:local` and CI run everything, and the
// marker lives under node_modules/.cache, so an install that changes tool
// versions removes it. A marker that cannot be read is no marker.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assert } from './assert.mts';
import { POLICY_LIMITS } from './limits.mts';

export interface CheckMarker {
  readonly head: string;
  readonly tools: string;
}

const HEAD = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const DIGEST = /^[0-9a-f]{64}$/;
const MARKER_DIRECTORY = path.join('node_modules', '.cache', 'stacki');
const MARKER_FILE = 'check-marker.json';

// Pure: the one decision the fast path makes.
export function canSkipCheck(marker: CheckMarker | undefined, head: string, tools: string, missingDistRoots: readonly string[]): boolean {
  assert(HEAD.test(head), 'canSkipCheck: the head is a commit id');
  assert(DIGEST.test(tools), 'canSkipCheck: the tool digest is a sha256');
  if (missingDistRoots.length > 0) {
    return false;
  }
  if (marker === undefined) {
    return false;
  }
  if (marker.head !== head) {
    return false;
  }
  return marker.tools === tools;
}

// Identifies the toolchain whose verdict the marker records: the installed
// versions (the lockfile), the runtime that runs them, and the platform whose
// path rules the compiler follows.
export function toolDigest(root: string): string | undefined {
  assert(path.isAbsolute(root), 'toolDigest: the root is absolute');
  let lockfile: Buffer;
  try {
    lockfile = fs.readFileSync(path.join(root, 'package-lock.json'));
  } catch (error: unknown) {
    if (isMissingFile(error)) {
      return undefined;
    }
    throw error;
  }
  assert(lockfile.length > 0, 'toolDigest: the lockfile is not empty');
  return createHash('sha256')
    .update(process.version)
    .update('\0')
    .update(process.platform)
    .update('\0')
    .update(process.arch)
    .update('\0')
    .update(lockfile)
    .digest('hex');
}

export function readCheckMarker(root: string): CheckMarker | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(markerFile(root), 'utf8');
  } catch (error: unknown) {
    if (isMissingFile(error)) {
      return undefined;
    }
    throw error;
  }
  assert(raw.length <= POLICY_LIMITS.fileBytesMax, 'readCheckMarker: the marker exceeds the size limit');
  let input: unknown = undefined;
  try {
    input = JSON.parse(raw);
  } catch {
    return undefined;
  }
  return parseCheckMarker(input);
}

export function writeCheckMarker(root: string, marker: CheckMarker): void {
  assert(HEAD.test(marker.head), 'writeCheckMarker: the head is a commit id');
  assert(DIGEST.test(marker.tools), 'writeCheckMarker: the tool digest is a sha256');
  const file = markerFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(marker)}\n`);
  // Paired with the reader: what was written reads back as the same marker.
  const stored = readCheckMarker(root);
  assert(stored !== undefined, 'writeCheckMarker: the marker did not persist');
  assert(stored.head === marker.head, 'writeCheckMarker: the head did not persist');
  assert(stored.tools === marker.tools, 'writeCheckMarker: the tool digest did not persist');
}

export function parseCheckMarker(input: unknown): CheckMarker | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const head: unknown = Reflect.get(input, 'head');
  const tools: unknown = Reflect.get(input, 'tools');
  if (typeof head !== 'string' || !HEAD.test(head)) {
    return undefined;
  }
  if (typeof tools !== 'string' || !DIGEST.test(tools)) {
    return undefined;
  }
  return { head, tools };
}

function markerFile(root: string): string {
  assert(path.isAbsolute(root), 'check-marker: the root is absolute');
  return path.join(root, MARKER_DIRECTORY, MARKER_FILE);
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'ENOENT';
}
