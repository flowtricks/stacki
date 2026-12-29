// What npm calls the newest version of a package, for the release warnings that compare something of Stacki's with it
// (testedMajors.mts, agentPins.mts). One reader, so both word a failed download the same way.

import type { HttpFetcher } from './releaseCommands.mts';
import { parseJson, readRecord, readString } from './releaseJson.mts';
import { fail, ok, type Result } from './releaseResult.mts';

/** The text at an address, or why there is none. */
export async function downloadText(fetcher: HttpFetcher, url: string): Promise<Result<string>> {
  const answer = await fetcher({ url, method: 'GET', redirect: 'follow' });
  if (!answer.ok) {
    return answer;
  }
  return answer.value.status === 200 ? ok(answer.value.body) : fail('http-status', `${url}: answered ${answer.value.status}`);
}

/** The version npm's `latest` tag names. */
export async function newestOnNpm(fetcher: HttpFetcher, packageName: string): Promise<Result<string>> {
  const text = await downloadText(fetcher, `https://registry.npmjs.org/${packageName}/latest`);
  const parsed = text.ok ? parseJson(text.value, packageName) : text;
  const record = parsed.ok ? readRecord(parsed.value, packageName) : parsed;
  return record.ok ? readString(record.value, 'version', packageName) : record;
}
