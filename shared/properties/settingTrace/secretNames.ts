import { assert } from '../../core/assert';

/** Whether an environment variable's name says it holds a secret; its value is then never sent or shown. */
export function secretLooking(name: string): boolean {
  assert(name.length > 0, 'An environment variable has a name');
  return /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|AUTH|API_?KEY|ACCESS_?KEY|_KEY$|^KEY$|SIGNING|SALT|SESSION|COOKIE|DATABASE_URL|DSN|WEBHOOK/i.test(
    name,
  );
}
