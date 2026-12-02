// Keeps a hand-run REST source flow (test/integration/restSourceFlow.js) off the network: the app's safeFetch and the
// site's dev server both reach the flow's stand-in API on 127.0.0.1 under the public-looking name the flow uses.
//
// Why a preload: safeFetch's test seams refuse to run inside Electron (docs/safe-fetch.md), and the real app must be
// driven as it ships. So this file, given as Electron's own `-r` argument by the flow only, answers one name with
// one public-looking address in the main process's resolver, and sends a TLS connection to exactly that address to
// the local server, trusting the flow's test CA for it. Every other name, address and connection is untouched, and
// any other connection to that address throws. Child processes (the site's dev server) get a plain DNS answer of
// 127.0.0.1 for the same name through NODE_OPTIONS, and the CA through NODE_EXTRA_CA_CERTS, both set by the flow.

'use strict';

const dns = require('node:dns');
const tls = require('node:tls');

const NAME = process.env['STACKI_FLOW_API_NAME'];
const PORT = Number(process.env['STACKI_FLOW_API_PORT']);
const CA = process.env['STACKI_FLOW_API_CA'];
const STAND_IN_ADDRESS = '93.184.216.34';

if (process.versions.electron !== undefined && typeof NAME === 'string' && Number.isSafeInteger(PORT) && typeof CA === 'string') {
  // Set before the app starts any child: Playwright removes NODE_OPTIONS from Electron's own environment.
  const childOptions = process.env['STACKI_FLOW_CHILD_OPTIONS'];
  if (typeof childOptions === 'string') {
    process.env['NODE_OPTIONS'] = childOptions;
  }
  const lookup = dns.promises.lookup.bind(dns.promises);
  dns.promises.lookup = async (hostname, options) => (hostname === NAME ? [{ address: STAND_IN_ADDRESS, family: 4 }] : lookup(hostname, options));
  const connect = tls.connect;
  tls.connect = function flowConnect(options, ...rest) {
    if (typeof options === 'object' && options !== null && options.host === STAND_IN_ADDRESS) {
      if (options.port !== PORT || options.servername !== NAME) {
        throw new Error('restFlowNetworkPreload: only the flow API is reachable at the stand-in address');
      }
      return connect.call(this, { ...options, host: '127.0.0.1', ca: [...tls.rootCertificates, CA] }, ...rest);
    }
    return connect.call(this, options, ...rest);
  };
}
