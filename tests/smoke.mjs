import assert from 'node:assert/strict';
import yaml from 'js-yaml';
import worker from '../src/worker.js';
import {
  decryptPayload,
  encryptPayload,
  expandNodes,
  parseNodeLinks,
  parsePreferredEndpoints,
  renderClashSubscription,
  renderRawSubscription,
  renderSurgeSubscription,
} from '../src/core.js';
import {
  assertAllowedSubscriptionUrl,
  buildCombinedNodes,
  buildCombinedRules,
  buildContentDisposition,
  CombinedError,
  getCombinedSubscription,
  normalizeSelectedRules,
  parseVmessSubscription,
  parseXuiSubscription,
  renderCombinedYaml,
  sanitizeProfileName,
  verifyCombinedToken,
} from '../src/combined.js';

const vmess = 'vmess://ewogICJ2IjogIjIiLAogICJwcyI6ICJkZW1vLXdzLXRscyIsCiAgImFkZCI6ICJlZGdlLmV4YW1wbGUuY29tIiwKICAicG9ydCI6ICI0NDMiLAogICJpZCI6ICIwMDAwMDAwMC0wMDAwLTQwMDAtODAwMC0wMDAwMDAwMDAwMDEiLAogICJzY3kiOiAiYXV0byIsCiAgIm5ldCI6ICJ3cyIsCiAgInRscyI6ICJ0bHMiLAogICJwYXRoIjogIi93cyIsCiAgImhvc3QiOiAiZWRnZS5leGFtcGxlLmNvbSIsCiAgInNuaSI6ICJlZGdlLmV4YW1wbGUuY29tIiwKICAiZnAiOiAiY2hyb21lIiwKICAiYWxwbiI6ICJoMixodHRwLzEuMSIKfQ==';

const { nodes } = parseNodeLinks(vmess);
assert.equal(nodes.length, 1);
assert.equal(nodes[0].type, 'vmess');
assert.equal(nodes[0].server, 'edge.example.com');

const { endpoints } = parsePreferredEndpoints('104.16.1.2#HK\n104.17.2.3:2053#US');
assert.equal(endpoints.length, 2);

const expanded = expandNodes(nodes, endpoints, { keepOriginalHost: true, namePrefix: 'CF' });
assert.equal(expanded.nodes.length, 2);
assert.equal(expanded.nodes[0].server, '104.16.1.2');
assert.equal(expanded.nodes[0].hostHeader, 'edge.example.com');
assert.equal(expanded.nodes[1].port, 2053);

const raw = renderRawSubscription(expanded.nodes);
assert.ok(raw.length > 10);

const clash = renderClashSubscription(expanded.nodes);
assert.match(clash, /proxies:/);
assert.match(clash, /edge\.example\.com/);

const surge = renderSurgeSubscription(expanded.nodes, 'https://sub.example.com/sub/demo?target=surge');
assert.match(surge, /\[Proxy]/);
assert.match(surge, /vmess/);

const secret = 'this-is-a-very-secret-key';
const token = await encryptPayload({ nodes: expanded.nodes }, secret);
const payload = await decryptPayload(token, secret);
assert.equal(payload.nodes.length, 2);

function makeVmessUri(index) {
  const data = {
    v: '2',
    ps: `US-${index}`,
    add: `104.16.${index}.10`,
    port: '443',
    id: '00000000-0000-4000-8000-000000000001',
    aid: '0',
    scy: 'auto',
    net: 'ws',
    type: 'none',
    host: 'cdn.example.com',
    path: '/ws',
    tls: 'tls',
    sni: 'cdn.example.com',
    fp: 'chrome',
  };
  return 'vmess://' + Buffer.from(JSON.stringify(data)).toString('base64');
}

const vmessSubscription = Array.from({ length: 50 }, (_, index) => makeVmessUri(index + 1)).join('\n');
const vmessNodes = parseVmessSubscription(vmessSubscription);
assert.equal(vmessNodes.length, 50);
assert.equal(vmessNodes[0].alterId, 0);
assert.equal(vmessNodes[0].cipher, 'auto');
assert.equal(vmessNodes[0].network, 'ws');
assert.equal(vmessNodes[0].path, '/ws');
assert.equal(vmessNodes[0].host, 'cdn.example.com');
assert.equal(vmessNodes[0].tls, true);
assert.equal(vmessNodes[0].sni, 'cdn.example.com');
assert.equal(vmessNodes[0].fp, 'chrome');

const xuiYaml = `proxies:
  - name: XUI-VMess
    type: vmess
    server: 1.2.3.4
    port: 443
    uuid: 00000000-0000-4000-8000-000000000001
  - name: XUI-VLESS
    type: vless
    server: 5.6.7.8
    port: 443
    uuid: 11111111-1111-4111-8111-111111111111
    tls: true
    servername: www.cloudflare.com
    network: tcp
    flow: xtls-rprx-vision
    client-fingerprint: chrome
    reality-opts:
      public-key: PUBLIC_KEY_VALUE
      short-id: abcd1234
  - name: XUI-HY2
    type: hysteria2
    server: 9.9.9.9
    port: 8443
    password: hy2-password
    sni: hy2.example.com
    alpn: [h3]
    obfs: salamander
    obfs-password: obfs-password
    up: 100 Mbps
    down: 200 Mbps
    recv-window-conn: 100
    skip-cert-verify: true
`;

const xui = parseXuiSubscription(xuiYaml);
assert.equal(xui.vless.length, 1);
assert.equal(xui.hysteria2.length, 1);
assert.ok(xui.warnings.some((warning) => warning.includes('Ignored 1 VMess')));

const combined = buildCombinedNodes(vmessNodes, xui.vless, xui.hysteria2);
assert.equal(combined.nodes.length, 52);
assert.equal(combined.vmess[0].name, 'VMess-US-01');
assert.equal(combined.vmess[49].name, 'VMess-US-50');
assert.equal(combined.vless.name, 'VLESS-LA-REALITY');
assert.equal(combined.hysteria2.name, 'HY2-LA-UDP');
assert.equal(new Set(combined.nodes.map((node) => node.name)).size, 52);

const combinedYaml = renderCombinedYaml({ nodes: combined.nodes, selectedRules: ['Streaming'] });
const parsedCombined = yaml.load(combinedYaml);
assert.equal(parsedCombined.proxies.length, 52);
const parsedVless = parsedCombined.proxies.find((proxy) => proxy.name === 'VLESS-LA-REALITY');
assert.equal(parsedVless['reality-opts']['public-key'], 'PUBLIC_KEY_VALUE');
assert.equal(parsedVless['reality-opts']['short-id'], 'abcd1234');
assert.equal(parsedVless.servername, 'www.cloudflare.com');
assert.equal(parsedVless.flow, 'xtls-rprx-vision');
assert.equal(parsedVless['client-fingerprint'], 'chrome');
const parsedHy2 = parsedCombined.proxies.find((proxy) => proxy.name === 'HY2-LA-UDP');
assert.equal(parsedHy2.password, 'hy2-password');
assert.equal(parsedHy2.sni, 'hy2.example.com');
assert.deepEqual(parsedHy2.alpn, ['h3']);
assert.equal(parsedHy2.obfs, 'salamander');
assert.equal(parsedHy2['obfs-password'], 'obfs-password');
assert.equal(parsedHy2.up, '100 Mbps');
assert.equal(parsedHy2.down, '200 Mbps');
assert.equal(parsedHy2['recv-window-conn'], 100);
assert.equal(Object.hasOwn(parsedHy2, 'udp'), false);
assert.equal(Object.hasOwn(parsedHy2, 'network'), false);

const groupNames = new Set(parsedCombined['proxy-groups'].map((group) => group.name));
const proxyNames = new Set(parsedCombined.proxies.map((proxy) => proxy.name));
for (const proxy of parsedCombined.proxies) {
  assert.ok(proxy.name);
}
for (const group of parsedCombined['proxy-groups']) {
  for (const member of group.proxies || []) {
    assert.ok(proxyNames.has(member) || groupNames.has(member) || member === 'DIRECT' || member === 'REJECT');
  }
}
assert.ok(groupNames.has('VMess 优选 IP'));
assert.ok(groupNames.has('VLESS Reality'));
assert.ok(groupNames.has('Hysteria2 UDP'));
assert.ok(parsedCombined.rules.includes('DOMAIN-SUFFIX,netflix.com,🚀 节点选择'));
assert.equal(parsedCombined.rules.at(-1), 'MATCH,DIRECT');

assert.deepEqual(normalizeSelectedRules('streaming'), [
  'Streaming',
  'Youtube',
  'Bilibili',
  'AI Services',
  'Location:CN',
  'Private',
]);
assert.ok(buildCombinedRules(['Streaming']).includes('DOMAIN-SUFFIX,netflix.com,🚀 节点选择'));
assert.ok(buildCombinedRules(['Unknown']).includes('GEOIP,CN,DIRECT'));
assert.equal(buildCombinedRules(['All Traffic']).at(-1), 'MATCH,🚀 节点选择');
assert.equal(buildCombinedRules(['Streaming']).at(-1), 'MATCH,DIRECT');

assert.equal(verifyCombinedToken('token-123', 'token-123'), true);
assert.equal(verifyCombinedToken('token-123', 'token-124'), false);
assert.equal(verifyCombinedToken('token-123', 'short'), false);
assert.throws(() => assertAllowedSubscriptionUrl('http://example.com/sub', 'test'), CombinedError);
assert.throws(() => assertAllowedSubscriptionUrl('https://127.0.0.1/sub', 'test'), CombinedError);
assert.throws(() => assertAllowedSubscriptionUrl('https://localhost/sub', 'test'), CombinedError);
assert.equal(sanitizeProfileName('a/b:c*? "d"'), 'abc d');
assert.match(buildContentDisposition('测试配置'), /filename\*=UTF-8''/);
assert.match(buildContentDisposition('测试配置'), /filename="_+\.yaml"/);
assert.throws(
  () => assertAllowedSubscriptionUrl('https://[::ffff:127.0.0.1]/sub', 'test'),
  CombinedError,
);

const settings = {
  vmessUrl: 'https://sub.example.com/vmess',
  xuiUrl: 'https://sub.example.com/xui',
  token: 'combined-token',
  expectedVmessCount: 50,
  fetchTimeoutMs: 1000,
  maxResponseBytes: 2 * 1024 * 1024,
  cacheTtlSeconds: 0,
};
const fetchMock = async (url) => new Response(
  String(url).includes('vmess') ? vmessSubscription : xuiYaml,
  { status: 200 },
);
const combinedResult = await getCombinedSubscription(settings, {
  fetchImpl: fetchMock,
  selectedRules: ['Streaming'],
});
assert.equal(combinedResult.counts.vmess, 50);
assert.equal(combinedResult.counts.vless, 1);
assert.equal(combinedResult.counts.hysteria2, 1);
assert.equal(combinedResult.counts.total, 52);
assert.equal(combinedResult.warnings.length, 1);
assert.ok(combinedResult.warnings[0].includes('Ignored 1 VMess'));

const failMock = async (url) => {
  if (String(url).includes('vmess')) return new Response('nope', { status: 500 });
  return new Response(xuiYaml, { status: 200 });
};
await assert.rejects(
  getCombinedSubscription(settings, { fetchImpl: failMock }),
  (error) => error instanceof CombinedError && /VMess subscription/.test(error.message),
);

const bothFailMock = async () => new Response('nope', { status: 500 });
await assert.rejects(
  getCombinedSubscription(settings, { fetchImpl: bothFailMock }),
  (error) => error instanceof CombinedError
    && /Failed to fetch both subscriptions/.test(error.message)
    && /VMess/.test(error.message)
    && /3X-UI/.test(error.message),
);

const redirectMock = async () => new Response(null, {
  status: 302,
  headers: { location: 'https://127.0.0.1/internal' },
});
await assert.rejects(
  getCombinedSubscription(settings, { fetchImpl: redirectMock }),
  (error) => error instanceof CombinedError && /redirect/.test(error.message),
);

let calls = 0;
const cacheSettings = { ...settings, cacheTtlSeconds: 300 };
const cacheMock = async (url) => {
  calls += 1;
  return new Response(String(url).includes('vmess') ? vmessSubscription : xuiYaml, { status: 200 });
};
await getCombinedSubscription(cacheSettings, { fetchImpl: cacheMock, selectedRules: ['Streaming'] });
await getCombinedSubscription(cacheSettings, { fetchImpl: cacheMock, selectedRules: ['Streaming'] });
assert.equal(calls, 2);
await getCombinedSubscription(cacheSettings, { fetchImpl: cacheMock, selectedRules: ['GitHub'] });
assert.equal(calls, 4);

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url) => new Response(
  String(url).includes('vmess') ? vmessSubscription : xuiYaml,
  { status: 200 },
);
const routeEnv = {
  COMBINED_VMESS_SUB_URL: 'https://route.example.com/vmess',
  COMBINED_XUI_SUB_URL: 'https://route.example.com/xui',
  COMBINED_SUB_TOKEN: 'route-token',
  EXPECTED_VMESS_COUNT: '50',
};
const routeResponse = await worker.fetch(
  new Request('https://worker.example/combined/route-token?selectedRules=streaming&name=demo'),
  routeEnv,
);
assert.equal(routeResponse.status, 200);
assert.match(routeResponse.headers.get('content-type'), /text\/yaml/);
assert.equal(routeResponse.headers.get('x-combined-total-count'), '52');
assert.match(routeResponse.headers.get('content-disposition'), /demo\.yaml/);
assert.ok(routeResponse.headers.get('warning'));
assert.equal(yaml.load(await routeResponse.text()).proxies.length, 52);

const forbiddenResponse = await worker.fetch(
  new Request('https://worker.example/combined/wrong-token'),
  routeEnv,
);
assert.equal(forbiddenResponse.status, 403);

const unconfiguredResponse = await worker.fetch(
  new Request('https://worker.example/combined/route-token'),
  { COMBINED_SUB_TOKEN: 'route-token' },
);
assert.equal(unconfiguredResponse.status, 500);
assert.match(await unconfiguredResponse.text(), /COMBINED_VMESS_SUB_URL/);

const uiResponse = await worker.fetch(
  new Request('https://worker.example/combined/route-token/ui'),
  routeEnv,
);
assert.equal(uiResponse.status, 200);
assert.match(await uiResponse.text(), /场景订阅/);

assert.throws(
  () => parseXuiSubscription('proxies: ['),
  (error) => error instanceof CombinedError && /Invalid YAML/.test(error.message),
);
assert.throws(
  () => parseXuiSubscription(`proxies:
  - name: bad-vless
    type: vless
    server: 1.2.3.4
    port: 443
    uuid: 11111111-1111-4111-8111-111111111111
    servername: example.com
`),
  (error) => error instanceof CombinedError && /public-key/.test(error.message),
);
assert.throws(
  () => parseXuiSubscription(`proxies:
  - name: bad-hy2
    type: hysteria2
    server: 1.2.3.4
    port: 443
    sni: example.com
`),
  (error) => error instanceof CombinedError && /password/.test(error.message),
);

const mismatch = await getCombinedSubscription(
  { ...settings, expectedVmessCount: 49 },
  { fetchImpl: fetchMock, selectedRules: ['Streaming'] },
);
assert.ok(mismatch.warnings.some((warning) => warning.includes('Expected 49')));

globalThis.fetch = originalFetch;

console.log('smoke test passed');
