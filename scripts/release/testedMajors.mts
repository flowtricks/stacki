#!/usr/bin/env node
// Usage:
//
//   node --experimental-strip-types scripts/release/testedMajors.mts
//
// Says when npm has a newer major version of a package on the tested list
// (shared/properties/packages/testedMajors.ts) than Stacki has been tested with, so a release does not leave one
// unnoticed. `npm run release:preflight` runs it.
//
// It only warns: it always ends well, whatever it finds, and without a network it says so in one line. Why never a
// failure: until a major is on the list, people are warned before they move to it and new setups do not take it, so a
// release is safe without it.

import { pathToFileURL } from 'node:url';
import { TESTED_MAJORS } from '../../shared/properties/packages/testedMajors.ts';
import { systemHttpFetcher, type HttpFetcher } from './releaseCommands.mts';
import { parseJson, readRecord, readString } from './releaseJson.mts';
import { fail, ok, type Result } from './releaseResult.mts';

async function newestMajorOnNpm(fetcher: HttpFetcher, name: string): Promise<Result<{ readonly version: string; readonly major: number }>> {
  const url = `https://registry.npmjs.org/${name}/latest`;
  const answer = await fetcher({ url, method: 'GET', redirect: 'follow' });
  if (!answer.ok) {
    return answer;
  }
  if (answer.value.status !== 200) {
    return fail('http-status', `${url}: answered ${answer.value.status}`);
  }
  const parsed = parseJson(answer.value.body, name);
  const record = parsed.ok ? readRecord(parsed.value, name) : parsed;
  const version = record.ok ? readString(record.value, 'version', name) : record;
  if (!version.ok) {
    return version;
  }
  const major = /^(\d+)\.\d+\.\d+/.exec(version.value)?.[1];
  return major === undefined ? fail('json-shape', `${name}: ${version.value} is not a version`) : ok({ version: version.value, major: Number(major) });
}

/** One line per package with a newer major, or that could not be checked; empty when the list is current. */
export async function testedMajorWarnings(tested: Readonly<Record<string, readonly number[]>>, fetcher: HttpFetcher): Promise<readonly string[]> {
  const lines = Object.entries(tested).map(async ([name, majors]): Promise<readonly string[]> => {
    const newest = await newestMajorOnNpm(fetcher, name);
    if (!newest.ok) {
      return [`${name}: not checked (${newest.error.message})`];
    }
    const testedMax = Math.max(...majors);
    return newest.value.major > testedMax ? [`${name}: npm has ${newest.value.version}, and Stacki has been tested up to ${testedMax}.`] : [];
  });
  return (await Promise.all(lines)).flat();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const warnings = await testedMajorWarnings(TESTED_MAJORS, systemHttpFetcher());
  for (const warning of warnings) {
    console.log(`WARNING (does not block the release): tested versions: ${warning}`);
  }
  if (warnings.length > 0) {
    console.log('docs/tested-versions.md says how a major is tested and added.');
  } else {
    console.log('preflight: Stacki has been tested with the newest major of every package on the tested list.');
  }
}
