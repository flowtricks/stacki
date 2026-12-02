// Where an IP address leads: the public internet, this computer, or somewhere Stacki must never fetch from (a
// private network, link-local, cloud metadata, multicast, reserved and documentation ranges). safeFetch asks this
// of every IP literal in a link and of every address a name resolves to (docs/safe-fetch.md).
//
// Pure on purpose: no node:net, so the same rules run in Desktop's main process, the Studio server and tests. Inputs
// are the canonical text the WHATWG URL parser and getaddrinfo produce; anything else (octal, hex, zone ids) is
// refused as "blocked" rather than guessed at, because a guess is exactly what an SSRF payload aims for.
import { assert } from '../../core/assert';

export type AddressReach = 'public' | 'loopback' | 'blocked';

/** IPv4 ranges that are not the public internet (RFC 6890 and friends), as [first address, prefix length]. */
const IPV4_BLOCKED: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8], // "This network"; 0.0.0.0 itself reaches this computer on most systems.
  ['10.0.0.0', 8], // Private.
  ['100.64.0.0', 10], // Carrier-grade NAT.
  ['169.254.0.0', 16], // Link-local, including the cloud metadata service 169.254.169.254.
  ['172.16.0.0', 12], // Private.
  ['192.0.0.0', 24], // IETF protocol assignments.
  ['192.0.2.0', 24], // Documentation.
  ['192.88.99.0', 24], // 6to4 relay anycast.
  ['192.168.0.0', 16], // Private.
  ['198.18.0.0', 15], // Benchmarking.
  ['198.51.100.0', 24], // Documentation.
  ['203.0.113.0', 24], // Documentation.
  ['224.0.0.0', 4], // Multicast.
  ['240.0.0.0', 4], // Reserved, including the broadcast address.
];
const IPV4_LOOPBACK: readonly [string, number] = ['127.0.0.0', 8];

/** Inside global unicast (2000::/3), the parts that carry another address or are not routed. */
const IPV6_BLOCKED_IN_GLOBAL: readonly (readonly [string, number])[] = [
  ['2001::', 23], // IETF protocol assignments, including Teredo 2001::/32.
  ['2001:db8::', 32], // Documentation.
  ['2002::', 16], // 6to4: carries an IPv4 address that could be private.
  ['3fff::', 20], // Documentation.
];
const IPV6_GLOBAL_UNICAST: readonly [string, number] = ['2000::', 3];
// NAT64 (RFC 6052): the last 32 bits are an IPv4 address, judged by the IPv4 rules. IPv6-only networks use it to
// reach IPv4 sites, so a public embedded address is allowed and a private one refused.
const IPV6_NAT64: readonly [string, number] = ['64:ff9b::', 96];

const IPV4_OCTETS = 4;
const IPV6_GROUPS = 8;

/** Where this address leads. Unrecognised text is `blocked`, never guessed. */
export function addressReach(address: string): AddressReach {
  const octets = parseIPv4(address);
  if (octets !== undefined) {
    return ipv4Reach(octets);
  }
  const groups = parseIPv6(address);
  if (groups === undefined) {
    return 'blocked';
  }
  return ipv6Reach(groups);
}

/** The four octets of a canonical dotted-quad address (no leading zeros, no shorthand), or undefined. */
export function parseIPv4(text: string): readonly number[] | undefined {
  const parts = text.split('.');
  if (parts.length !== IPV4_OCTETS) {
    return undefined;
  }
  const octets: number[] = [];
  for (const part of parts) {
    // Canonical decimal only: "0177" (octal) or "0x7f" (hex) is not what the URL parser or a resolver emits.
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) {
      return undefined;
    }
    const value = Number.parseInt(part, 10);
    if (value > 255) {
      return undefined;
    }
    octets.push(value);
  }
  assert(octets.length === IPV4_OCTETS, 'parseIPv4: four octets');
  return octets;
}

/** The eight 16-bit groups of an IPv6 address, or undefined. A zone id ("%en0") is refused. */
export function parseIPv6(text: string): readonly number[] | undefined {
  if (text.length === 0 || text.length > 45 || text.includes('%')) {
    return undefined;
  }
  const halves = text.split('::');
  if (halves.length > 2) {
    return undefined;
  }
  const head = groupsOf(halves[0] ?? '');
  const tail = halves.length === 2 ? groupsOf(halves[1] ?? '') : [];
  if (head === undefined || tail === undefined) {
    return undefined;
  }
  const missing = IPV6_GROUPS - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) {
    return undefined;
  }
  const groups = [...head, ...new Array<number>(missing).fill(0), ...tail];
  assert(groups.length === IPV6_GROUPS, 'parseIPv6: eight groups');
  return groups;
}

// The groups of one side of "::"; a dotted IPv4 tail counts as two groups.
function groupsOf(side: string): number[] | undefined {
  if (side.length === 0) {
    return [];
  }
  const parts = side.split(':');
  const groups: number[] = [];
  for (const [index, part] of parts.entries()) {
    const last = index === parts.length - 1;
    if (last && part.includes('.')) {
      const octets = parseIPv4(part);
      if (octets === undefined) {
        return undefined;
      }
      groups.push(((octets[0] ?? 0) << 8) | (octets[1] ?? 0), ((octets[2] ?? 0) << 8) | (octets[3] ?? 0));
    } else if (/^[0-9a-f]{1,4}$/i.test(part)) {
      groups.push(Number.parseInt(part, 16));
    } else {
      return undefined;
    }
  }
  return groups;
}

function ipv4Reach(octets: readonly number[]): AddressReach {
  assert(octets.length === IPV4_OCTETS, 'ipv4Reach: four octets');
  const value = ipv4Number(octets);
  if (inIPv4Range(value, IPV4_LOOPBACK)) {
    return 'loopback';
  }
  if (IPV4_BLOCKED.some((range) => inIPv4Range(value, range))) {
    return 'blocked';
  }
  return 'public';
}

function ipv6Reach(groups: readonly number[]): AddressReach {
  assert(groups.length === IPV6_GROUPS, 'ipv6Reach: eight groups');
  if (groups.slice(0, 7).every((group) => group === 0)) {
    // ::1 is this computer; :: is "no address", which some systems route to this computer too.
    return groups[7] === 1 ? 'loopback' : 'blocked';
  }
  if (inIPv6Range(groups, IPV6_NAT64)) {
    return ipv4Reach([(groups[6] ?? 0) >> 8, (groups[6] ?? 0) & 0xff, (groups[7] ?? 0) >> 8, (groups[7] ?? 0) & 0xff]) === 'public' ? 'public' : 'blocked';
  }
  // Everything outside global unicast is refused: unique local fc00::/7, link-local fe80::/10, multicast ff00::/8,
  // IPv4-mapped ::ffff:0:0/96 (even a public one: a resolver has no reason to answer with it), IPv4-compatible
  // ::/96, discard 100::/64 and the NAT64 local-use 64:ff9b:1::/48.
  if (!inIPv6Range(groups, IPV6_GLOBAL_UNICAST)) {
    return 'blocked';
  }
  return IPV6_BLOCKED_IN_GLOBAL.some((range) => inIPv6Range(groups, range)) ? 'blocked' : 'public';
}

function ipv4Number(octets: readonly number[]): number {
  return octets.reduce((value, octet) => value * 256 + octet, 0);
}

function inIPv4Range(value: number, [first, prefix]: readonly [string, number]): boolean {
  const start = parseIPv4(first);
  assert(start !== undefined, 'inIPv4Range: a range starts at a valid address');
  const size = 2 ** (32 - prefix);
  const base = ipv4Number(start);
  assert(base % size === 0, 'inIPv4Range: a range starts on its boundary');
  return value >= base && value < base + size;
}

function inIPv6Range(groups: readonly number[], [first, prefix]: readonly [string, number]): boolean {
  const start = parseIPv6(first);
  assert(start !== undefined, 'inIPv6Range: a range starts at a valid address');
  assert(prefix >= 0, 'inIPv6Range: a prefix is not negative');
  assert(prefix <= 128, 'inIPv6Range: a prefix fits 128 bits');
  // Compare whole groups, then the leading bits of the group the prefix ends in.
  const whole = Math.floor(prefix / 16);
  for (let index = 0; index < whole; index += 1) {
    if (groups[index] !== start[index]) {
      return false;
    }
  }
  const bits = prefix % 16;
  if (bits === 0) {
    return true;
  }
  const mask = (0xffff << (16 - bits)) & 0xffff;
  return ((groups[whole] ?? 0) & mask) === ((start[whole] ?? 0) & mask);
}
