// Combined Mihomo subscription: preferred-IP VMess + 3X-UI VLESS/Hysteria2.
// Kept separate from the generator so existing short-link behaviour stays untouched.

import yaml from 'js-yaml';
import { parseNodeLinks } from './core.js';

const GROUP_SELECT = '🚀 节点选择';
const GROUP_AUTO = '♻️ 自动选择';
const GROUP_VMESS = 'VMess 优选 IP';
const GROUP_VLESS = 'VLESS Reality';
const GROUP_HY2 = 'Hysteria2 UDP';

const DEFAULT_EXPECTED_VMESS_COUNT = 50;
const DEFAULT_FETCH_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const DEFAULT_CACHE_TTL_SECONDS = 300;
const MAX_PROFILE_NAME_LENGTH = 60;

const RULE_TARGET = GROUP_SELECT;

// Rule strings include their policy so order can be controlled without
// re-parsing mixed options such as no-resolve.
const RULE_CATEGORIES = Object.freeze({
  'Ad Block': [
    'DOMAIN-KEYWORD,doubleclick,REJECT',
    'DOMAIN-SUFFIX,googlesyndication.com,REJECT',
    'DOMAIN-SUFFIX,adservice.google.com,REJECT',
  ],
  Private: [
    'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
    'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
    'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
    'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
    'IP-CIDR,169.254.0.0/16,DIRECT,no-resolve',
  ],
  'Location:CN': ['GEOIP,CN,DIRECT'],
  'Non-China': [`GEOIP,!CN,${RULE_TARGET}`],
  Streaming: [
    `DOMAIN-SUFFIX,netflix.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,disneyplus.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,hulu.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,max.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,primevideo.com,${RULE_TARGET}`,
  ],
  Youtube: [
    `DOMAIN-SUFFIX,youtube.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,youtu.be,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,googlevideo.com,${RULE_TARGET}`,
  ],
  Bilibili: [
    `DOMAIN-SUFFIX,bilibili.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,bilivideo.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,biliapi.net,${RULE_TARGET}`,
  ],
  'AI Services': [
    `DOMAIN-SUFFIX,openai.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,anthropic.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,claude.ai,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,gemini.google.com,${RULE_TARGET}`,
  ],
  Microsoft: [
    `DOMAIN-SUFFIX,microsoft.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,live.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,office.com,${RULE_TARGET}`,
  ],
  GitHub: [
    `DOMAIN-SUFFIX,github.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,githubusercontent.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,githubassets.com,${RULE_TARGET}`,
  ],
  Telegram: [
    `DOMAIN-SUFFIX,telegram.org,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,t.me,${RULE_TARGET}`,
    `IP-CIDR,91.108.4.0/22,${RULE_TARGET},no-resolve`,
    `IP-CIDR,149.154.160.0/20,${RULE_TARGET},no-resolve`,
  ],
  Google: [
    `DOMAIN-SUFFIX,google.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,gstatic.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,googleapis.com,${RULE_TARGET}`,
  ],
  'Social Media': [
    `DOMAIN-SUFFIX,x.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,twitter.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,instagram.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,facebook.com,${RULE_TARGET}`,
  ],
  Gaming: [
    `DOMAIN-SUFFIX,steamcommunity.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,steampowered.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,epicgames.com,${RULE_TARGET}`,
  ],
  'Cloud Services': [
    `DOMAIN-SUFFIX,cloudflare.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,aws.amazon.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,vercel.com,${RULE_TARGET}`,
  ],
  Apple: [
    `DOMAIN-SUFFIX,apple.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,icloud.com,${RULE_TARGET}`,
  ],
  Education: [
    `DOMAIN-SUFFIX,coursera.org,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,edx.org,${RULE_TARGET}`,
  ],
  Finance: [
    `DOMAIN-SUFFIX,paypal.com,${RULE_TARGET}`,
    `DOMAIN-SUFFIX,stripe.com,${RULE_TARGET}`,
  ],
  // Empty on purpose: selecting it only changes the final MATCH target.
  'All Traffic': [],
});

const RULE_ORDER = Object.freeze([
  'Ad Block',
  'Private',
  'Location:CN',
  'Non-China',
  'Streaming',
  'Youtube',
  'Bilibili',
  'AI Services',
  'Microsoft',
  'GitHub',
  'Telegram',
  'Google',
  'Social Media',
  'Gaming',
  'Cloud Services',
  'Apple',
  'Education',
  'Finance',
  'All Traffic',
]);

export const COMBINED_RULE_CATEGORIES = Object.freeze(
  RULE_ORDER.map((name) => ({ name, rules: RULE_CATEGORIES[name] })),
);

export const COMBINED_RULE_PRESETS = Object.freeze({
  // Explicit-service profiles stay narrow; select "All Traffic" to proxy
  // everything, or "Non-China" to proxy every non-CN destination.
  streaming: ['Streaming', 'Youtube', 'Bilibili', 'AI Services', 'Location:CN', 'Private'],
  download: ['GitHub', 'Cloud Services', 'Telegram', 'Location:CN', 'Private'],
  all: [...RULE_ORDER],
  minimal: ['Private', 'Location:CN', 'All Traffic'],
});

export class CombinedError extends Error {
  constructor(message, status = 502, code = 'COMBINED_ERROR') {
    super(message);
    this.name = 'CombinedError';
    this.status = status;
    this.code = code;
  }
}

function trimString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function toBoundedInteger(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

function pickValue(input, envKey, camelKey) {
  if (input && input[envKey] !== undefined) return input[envKey];
  if (input && input[camelKey] !== undefined) return input[camelKey];
  return input?.[envKey];
}

export function readCombinedSettings(env = {}) {
  const output = {};
  const mapping = {
    vmessUrl: ['COMBINED_VMESS_SUB_URL', 'combinedVmessSubUrl'],
    xuiUrl: ['COMBINED_XUI_SUB_URL', 'combinedXuiSubUrl'],
    token: ['COMBINED_SUB_TOKEN', 'combinedSubToken'],
    expectedVmessCount: ['EXPECTED_VMESS_COUNT', 'expectedVmessCount'],
    fetchTimeoutMs: ['COMBINED_FETCH_TIMEOUT_MS', 'combinedFetchTimeoutMs'],
    maxResponseBytes: ['COMBINED_MAX_RESPONSE_BYTES', 'combinedMaxResponseBytes'],
    cacheTtlSeconds: ['COMBINED_CACHE_TTL_SECONDS', 'combinedCacheTtlSeconds'],
  };
  for (const [key, [envKey, camelKey]] of Object.entries(mapping)) {
    const value = pickValue(env, envKey, camelKey);
    if (value !== undefined && value !== null && value !== '') output[key] = value;
  }
  return output;
}

export function resolveCombinedSettings(input = {}) {
  return {
    vmessUrl: trimString(input.vmessUrl),
    xuiUrl: trimString(input.xuiUrl),
    token: trimString(input.token),
    expectedVmessCount: toBoundedInteger(
      input.expectedVmessCount,
      DEFAULT_EXPECTED_VMESS_COUNT,
      1,
      500,
    ),
    fetchTimeoutMs: toBoundedInteger(
      input.fetchTimeoutMs,
      DEFAULT_FETCH_TIMEOUT_MS,
      1_000,
      30_000,
    ),
    maxResponseBytes: toBoundedInteger(
      input.maxResponseBytes,
      DEFAULT_MAX_RESPONSE_BYTES,
      64 * 1024,
      10 * 1024 * 1024,
    ),
    cacheTtlSeconds: toBoundedInteger(
      input.cacheTtlSeconds,
      DEFAULT_CACHE_TTL_SECONDS,
      0,
      3_600,
    ),
  };
}

export function verifyCombinedToken(expected, provided) {
  if (!expected || typeof provided !== 'string') return false;
  if (provided.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ provided.charCodeAt(index);
  }
  return difference === 0;
}

export function assertCombinedConfigured(settings) {
  if (!settings.vmessUrl) {
    throw new CombinedError('Combined subscription is not configured (missing COMBINED_VMESS_SUB_URL)', 500);
  }
  if (!settings.xuiUrl) {
    throw new CombinedError('Combined subscription is not configured (missing COMBINED_XUI_SUB_URL)', 500);
  }
  if (!settings.token) {
    throw new CombinedError('Combined subscription is not configured (missing COMBINED_SUB_TOKEN)', 500);
  }
}

function isPrivateIpv4(host) {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function mappedIpv4(suffix) {
  if (suffix.includes('.')) return suffix;
  const parts = suffix.split(':');
  if (parts.length !== 2) return '';
  const high = Number.parseInt(parts[0], 16);
  const low = Number.parseInt(parts[1], 16);
  if (!Number.isInteger(high) || !Number.isInteger(low) || high < 0 || high > 0xffff || low < 0 || low > 0xffff) {
    return '';
  }
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.');
}

function isPrivateIpv6(host) {
  const normalized = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('::ffff:')) {
    const mapped = mappedIpv4(normalized.slice(7));
    return mapped ? isPrivateIpv4(mapped) : true;
  }
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(normalized)) return true;
  return false;
}

function isBlockedHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host.endsWith('.internal')) return true;
  if (host.includes(':')) return isPrivateIpv6(host);
  return isPrivateIpv4(host);
}

export function assertAllowedSubscriptionUrl(raw, label) {
  let url;
  try {
    url = new URL(String(raw || ''));
  } catch {
    throw new CombinedError(`${label} is not a valid URL`, 500);
  }
  if (url.protocol !== 'https:') {
    throw new CombinedError(`${label} must use HTTPS`, 500);
  }
  if (url.username || url.password) {
    throw new CombinedError(`${label} must not contain credentials`, 500);
  }
  if (isBlockedHost(url.hostname)) {
    throw new CombinedError(`${label} must not point to a local or private address`, 500);
  }
  return url;
}

function readLimitedBody(response, limit) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    return response.arrayBuffer().then((buffer) => {
      if (buffer.byteLength > limit) {
        throw new CombinedError('Remote subscription is larger than the configured limit', 502);
      }
      return new Uint8Array(buffer);
    });
  }
  return (async () => {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        throw new CombinedError('Remote subscription is larger than the configured limit', 502);
      }
      chunks.push(value);
    }
    const output = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return output;
  })();
}

async function fetchSubscriptionText(url, label, settings, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), settings.fetchTimeoutMs);
  try {
    let current = url;
    let response;
    // Follow redirects manually so an allowed origin cannot bounce the fetch
    // to a private address after the initial validation.
    for (let redirects = 0; redirects <= 3; redirects += 1) {
      response = await fetchImpl(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'user-agent': 'cloudflaresub-combined/1.0' },
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location) throw new CombinedError(`${label} redirected without a location`, 502);
      current = assertAllowedSubscriptionUrl(new URL(location, current).toString(), `${label} redirect`);
      if (redirects === 3) throw new CombinedError(`${label} redirected too many times`, 502);
    }
    if (!response.ok) {
      throw new CombinedError(`${label} returned HTTP ${response.status}`, 502);
    }
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength && declaredLength > settings.maxResponseBytes) {
      throw new CombinedError(`${label} is larger than the configured limit`, 502);
    }
    const bytes = await readLimitedBody(response, settings.maxResponseBytes);
    const content = new TextDecoder().decode(bytes).trim();
    if (!content) throw new CombinedError(`${label} returned an empty body`, 502);
    return content;
  } catch (error) {
    if (error instanceof CombinedError) throw error;
    if (error?.name === 'AbortError') {
      throw new CombinedError(`${label} timed out after ${settings.fetchTimeoutMs}ms`, 502);
    }
    throw new CombinedError(`Failed to fetch ${label}: ${error?.message || 'network error'}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

function requireField(value, label, field) {
  const text = trimString(value);
  if (!text) throw new CombinedError(`${label} is missing ${field}`, 502);
  return text;
}

function normalizeAlpn(value) {
  if (Array.isArray(value)) return value.map((item) => trimString(item)).filter(Boolean);
  const text = trimString(value);
  return text ? text.split(',').map((item) => item.trim()).filter(Boolean) : [];
}

function normalizeVmessNode(node, index) {
  const label = `VMess node #${index + 1}`;
  const server = requireField(node.server, label, 'server');
  const uuid = requireField(node.uuid, label, 'uuid');
  const port = Number(node.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new CombinedError(`${label} has an invalid port`, 502);
  }
  return {
    type: 'vmess',
    sourceName: node.name || `vmess-${index + 1}`,
    server,
    port,
    uuid,
    alterId: Number.isFinite(Number(node.alterId)) ? Number(node.alterId) : 0,
    cipher: trimString(node.cipher) || 'auto',
    network: trimString(node.network) || 'ws',
    tls: Boolean(node.tls),
    sni: trimString(node.sni || node.hostHeader || node.host),
    host: trimString(node.hostHeader || node.host),
    path: trimString(node.path) || '/',
    fp: trimString(node.fp),
    alpn: normalizeAlpn(node.alpn),
    headerType: trimString(node.headerType),
    serviceName: trimString(node.serviceName),
    skipCertVerify: Boolean(node.allowInsecure || node.skipCertVerify),
  };
}

function vmessFromClash(proxy, index) {
  const ws = proxy['ws-opts'] || {};
  const grpc = proxy['grpc-opts'] || {};
  return normalizeVmessNode(
    {
      name: proxy.name,
      server: proxy.server,
      port: proxy.port,
      uuid: proxy.uuid,
      alterId: proxy.alterId,
      cipher: proxy.cipher,
      network: proxy.network || 'tcp',
      tls: proxy.tls,
      sni: proxy.servername || proxy.sni,
      hostHeader: ws.headers?.Host || ws.headers?.host,
      path: ws.path,
      fp: proxy['client-fingerprint'],
      alpn: proxy.alpn,
      headerType: proxy['header-type'],
      serviceName: grpc['grpc-service-name'],
      skipCertVerify: proxy['skip-cert-verify'],
    },
    index,
  );
}

export function parseVmessSubscription(content) {
  const text = String(content || '').trim();
  if (!text) throw new CombinedError('VMess subscription is empty', 502);
  let nodes = [];

  if (/^\s*proxies\s*:/m.test(text)) {
    let doc;
    try {
      doc = yaml.load(text);
    } catch (error) {
      throw new CombinedError(`Invalid YAML in VMess subscription: ${error.message}`, 502);
    }
    if (!doc || !Array.isArray(doc.proxies)) {
      throw new CombinedError('VMess subscription is missing a proxies list', 502);
    }
    nodes = doc.proxies.filter((proxy) => proxy?.type === 'vmess').map(vmessFromClash);
  } else {
    let parsed;
    try {
      parsed = parseNodeLinks(text);
    } catch (error) {
      throw new CombinedError(`Failed to parse VMess subscription: ${error.message}`, 502);
    }
    nodes = parsed.nodes.filter((node) => node.type === 'vmess').map(normalizeVmessNode);
  }

  if (!nodes.length) {
    throw new CombinedError('VMess subscription contains no VMess nodes', 502);
  }
  return nodes;
}

function normalizeVlessNode(proxy, index) {
  const label = `VLESS node #${index + 1}`;
  const server = requireField(proxy.server, label, 'server');
  const uuid = requireField(proxy.uuid, label, 'uuid');
  const port = Number(proxy.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new CombinedError(`${label} has an invalid port`, 502);
  }
  const reality = proxy['reality-opts'] || {};
  const publicKey = requireField(reality['public-key'], label, 'reality-opts.public-key');
  const servername = trimString(proxy.servername || proxy.sni);
  if (!servername) throw new CombinedError(`${label} is missing servername/SNI`, 502);

  return {
    type: 'vless',
    server,
    port,
    uuid,
    tls: true,
    servername,
    publicKey,
    shortId: trimString(reality['short-id']),
    fingerprint: trimString(proxy['client-fingerprint']) || 'chrome',
    flow: trimString(proxy.flow),
    network: trimString(proxy.network) || 'tcp',
    wsPath: trimString(proxy['ws-opts']?.path) || '/',
    wsHost: trimString(proxy['ws-opts']?.headers?.Host || proxy['ws-opts']?.headers?.host),
    serviceName: trimString(proxy['grpc-opts']?.['grpc-service-name']),
    alpn: normalizeAlpn(proxy.alpn),
    skipCertVerify: Boolean(proxy['skip-cert-verify']),
  };
}

function normalizeHysteria2Node(proxy, index) {
  const label = `Hysteria2 node #${index + 1}`;
  const server = requireField(proxy.server, label, 'server');
  const password = requireField(proxy.password || proxy.auth, label, 'password');
  const port = Number(proxy.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new CombinedError(`${label} has an invalid port`, 502);
  }
  const obfs = trimString(proxy.obfs);
  const obfsPassword = trimString(proxy['obfs-password']);
  if (obfs && !obfsPassword) {
    throw new CombinedError(`${label} uses obfs but is missing obfs-password`, 502);
  }
  return {
    type: 'hysteria2',
    server,
    port,
    password,
    sni: trimString(proxy.sni || proxy.servername),
    obfs,
    obfsPassword,
    up: proxy.up,
    down: proxy.down,
    recvWindowConn: proxy['recv-window-conn'],
    alpn: normalizeAlpn(proxy.alpn),
    skipCertVerify: Boolean(proxy['skip-cert-verify']),
    ports: proxy.ports ?? proxy.mport ?? '',
    hopInterval: proxy['hop-interval'],
    // Hysteria2 is UDP by definition; never emit network/udp keys for it.
  };
}

export function parseXuiSubscription(content) {
  let doc;
  try {
    doc = yaml.load(String(content || ''));
  } catch (error) {
    throw new CombinedError(`Invalid YAML in 3X-UI subscription: ${error.message}`, 502);
  }
  if (!doc || !Array.isArray(doc.proxies)) {
    throw new CombinedError('3X-UI subscription is missing a proxies list', 502);
  }

  const warnings = [];
  const vmessCount = doc.proxies.filter((proxy) => proxy?.type === 'vmess').length;
  if (vmessCount) {
    warnings.push(`Ignored ${vmessCount} VMess node(s) from the 3X-UI subscription.`);
  }

  const vless = doc.proxies
    .filter((proxy) => proxy?.type === 'vless')
    .map(normalizeVlessNode);
  const hysteria2 = doc.proxies
    .filter((proxy) => proxy?.type === 'hysteria2' || proxy?.type === 'hy2')
    .map(normalizeHysteria2Node);

  if (!vless.length) throw new CombinedError('3X-UI subscription contains no VLESS node', 502);
  if (!hysteria2.length) throw new CombinedError('3X-UI subscription contains no Hysteria2 node', 502);
  if (vless.length > 1) warnings.push(`Kept the first VLESS node and ignored ${vless.length - 1} extra node(s).`);
  if (hysteria2.length > 1) warnings.push(`Kept the first Hysteria2 node and ignored ${hysteria2.length - 1} extra node(s).`);

  return { vless, hysteria2, warnings };
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function buildCombinedNodes(vmessNodes, vlessNodes, hysteria2Nodes) {
  if (!vlessNodes?.length) throw new CombinedError('A VLESS node is required', 502);
  if (!hysteria2Nodes?.length) throw new CombinedError('A Hysteria2 node is required', 502);
  const vmess = vmessNodes.map((node, index) => ({
    ...node,
    name: `VMess-US-${pad2(index + 1)}`,
  }));
  const vless = { ...vlessNodes[0], name: 'VLESS-LA-REALITY' };
  const hysteria2 = { ...hysteria2Nodes[0], name: 'HY2-LA-UDP' };
  const nodes = [...vmess, vless, hysteria2];
  const names = new Set();
  for (const node of nodes) {
    if (names.has(node.name)) throw new CombinedError(`Duplicate node name: ${node.name}`, 502);
    names.add(node.name);
  }
  return { nodes, vmess, vless, hysteria2 };
}

function renderVmessProxy(node) {
  const proxy = {
    name: node.name,
    type: 'vmess',
    server: node.server,
    port: node.port,
    uuid: node.uuid,
    alterId: node.alterId,
    cipher: node.cipher,
    udp: true,
  };
  if (node.tls) {
    proxy.tls = true;
    if (node.sni) proxy.servername = node.sni;
    if (node.fp) proxy['client-fingerprint'] = node.fp;
    if (node.alpn.length) proxy.alpn = node.alpn;
    if (node.skipCertVerify) proxy['skip-cert-verify'] = true;
  }
  proxy.network = node.network;
  if (node.network === 'ws') {
    proxy['ws-opts'] = { path: node.path || '/' };
    if (node.host) proxy['ws-opts'].headers = { Host: node.host };
  } else if (node.network === 'grpc') {
    proxy['grpc-opts'] = { 'grpc-service-name': node.serviceName || '' };
  } else if (node.network === 'http' || node.network === 'h2') {
    proxy['http-opts'] = { path: [node.path || '/'] };
    if (node.host) proxy['http-opts'].headers = { Host: [node.host] };
  }
  return proxy;
}

function renderVlessProxy(node) {
  const proxy = {
    name: node.name,
    type: 'vless',
    server: node.server,
    port: node.port,
    uuid: node.uuid,
    udp: true,
    tls: true,
    servername: node.servername,
    network: node.network,
  };
  proxy['reality-opts'] = {
    'public-key': node.publicKey,
    ...(node.shortId ? { 'short-id': node.shortId } : {}),
  };
  proxy['client-fingerprint'] = node.fingerprint || 'chrome';
  if (node.flow) proxy.flow = node.flow;
  if (node.alpn.length) proxy.alpn = node.alpn;
  if (node.skipCertVerify) proxy['skip-cert-verify'] = true;
  if (node.network === 'ws') {
    proxy['ws-opts'] = { path: node.wsPath || '/' };
    if (node.wsHost) proxy['ws-opts'].headers = { Host: node.wsHost };
  } else if (node.network === 'grpc') {
    proxy['grpc-opts'] = { 'grpc-service-name': node.serviceName || '' };
  } else if (node.network === 'http' || node.network === 'h2') {
    proxy['http-opts'] = { path: [node.wsPath || '/'] };
    if (node.wsHost) proxy['http-opts'].headers = { Host: [node.wsHost] };
  }
  return proxy;
}

function renderHysteria2Proxy(node) {
  return {
    name: node.name,
    type: 'hysteria2',
    server: node.server,
    port: node.port,
    password: node.password,
    ...(node.sni ? { sni: node.sni } : {}),
    ...(node.obfs ? { obfs: node.obfs, 'obfs-password': node.obfsPassword } : {}),
    ...(node.up !== undefined && node.up !== '' ? { up: node.up } : {}),
    ...(node.down !== undefined && node.down !== '' ? { down: node.down } : {}),
    ...(node.recvWindowConn !== undefined && node.recvWindowConn !== ''
      ? { 'recv-window-conn': node.recvWindowConn }
      : {}),
    ...(node.alpn.length ? { alpn: node.alpn } : {}),
    ...(node.skipCertVerify ? { 'skip-cert-verify': true } : {}),
    ...(node.ports ? { ports: node.ports } : {}),
    ...(node.hopInterval !== undefined && node.hopInterval !== ''
      ? { 'hop-interval': node.hopInterval }
      : {}),
  };
}

export function normalizeSelectedRules(value) {
  let names = [];
  if (Array.isArray(value)) {
    names = value;
  } else if (typeof value === 'string' && value.trim()) {
    const raw = value.trim();
    if (COMBINED_RULE_PRESETS[raw]) {
      names = COMBINED_RULE_PRESETS[raw];
    } else {
      try {
        const parsed = JSON.parse(raw);
        names = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        names = raw.split(',');
      }
    }
  }
  const selected = [];
  for (const name of names) {
    const cleaned = trimString(name);
    if (RULE_CATEGORIES[cleaned] && !selected.includes(cleaned)) selected.push(cleaned);
  }
  if (!selected.length) return [...COMBINED_RULE_PRESETS.minimal];
  return selected;
}

export function buildCombinedRules(selectedRules) {
  const selected = normalizeSelectedRules(selectedRules);
  const rules = [];
  for (const name of RULE_ORDER) {
    if (!selected.includes(name)) continue;
    rules.push(...RULE_CATEGORIES[name]);
  }
  if (!rules.length) rules.push(...COMBINED_RULE_PRESETS.minimal.flatMap((name) => RULE_CATEGORIES[name]));
  const finalTarget = selected.includes('All Traffic') ? GROUP_SELECT : 'DIRECT';
  rules.push(`MATCH,${finalTarget}`);
  return rules;
}

export function renderCombinedYaml({ nodes, selectedRules } = {}) {
  if (!Array.isArray(nodes) || !nodes.length) {
    throw new CombinedError('No combined nodes to render', 500);
  }
  const names = nodes.map((node) => node.name);
  const vmessNames = nodes.filter((node) => node.type === 'vmess').map((node) => node.name);
  const vlessNames = nodes.filter((node) => node.type === 'vless').map((node) => node.name);
  const hy2Names = nodes.filter((node) => node.type === 'hysteria2').map((node) => node.name);

  const config = {
    'mixed-port': 7890,
    'allow-lan': false,
    mode: 'rule',
    'log-level': 'info',
    ipv6: false,
    proxies: nodes.map((node) => {
      if (node.type === 'vmess') return renderVmessProxy(node);
      if (node.type === 'vless') return renderVlessProxy(node);
      return renderHysteria2Proxy(node);
    }),
    'proxy-groups': [
      {
        name: GROUP_SELECT,
        type: 'select',
        proxies: [GROUP_AUTO, ...names, 'DIRECT'],
      },
      {
        name: GROUP_AUTO,
        type: 'url-test',
        url: 'https://www.gstatic.com/generate_204',
        interval: 300,
        tolerance: 50,
        proxies: names,
      },
      ...(vmessNames.length
        ? [{ name: GROUP_VMESS, type: 'select', proxies: [...vmessNames, 'DIRECT'] }]
        : []),
      ...(vlessNames.length
        ? [{ name: GROUP_VLESS, type: 'select', proxies: [...vlessNames, 'DIRECT'] }]
        : []),
      ...(hy2Names.length
        ? [{ name: GROUP_HY2, type: 'select', proxies: [...hy2Names, 'DIRECT'] }]
        : []),
    ],
    rules: buildCombinedRules(selectedRules),
  };

  return yaml.dump(config, { lineWidth: -1, noRefs: true });
}

const cache = new Map();

export function clearCombinedCache() {
  cache.clear();
}

function cacheKey(settings, selectedRules) {
  return [
    settings.vmessUrl,
    settings.xuiUrl,
    settings.expectedVmessCount,
    selectedRules.join(','),
  ].join('|');
}

async function buildCombinedSubscription(settings, selectedRules, deps = {}) {
  assertCombinedConfigured(settings);
  const vmessUrl = assertAllowedSubscriptionUrl(settings.vmessUrl, 'COMBINED_VMESS_SUB_URL');
  const xuiUrl = assertAllowedSubscriptionUrl(settings.xuiUrl, 'COMBINED_XUI_SUB_URL');
  const fetchImpl = deps.fetchImpl || fetch;

  const [vmessResult, xuiResult] = await Promise.allSettled([
    fetchSubscriptionText(vmessUrl, 'VMess subscription', settings, fetchImpl),
    fetchSubscriptionText(xuiUrl, '3X-UI subscription', settings, fetchImpl),
  ]);

  if (vmessResult.status === 'rejected' && xuiResult.status === 'rejected') {
    throw new CombinedError(
      `Failed to fetch both subscriptions: ${vmessResult.reason?.message || 'VMess error'}; ${xuiResult.reason?.message || '3X-UI error'}`,
      502,
    );
  }
  if (vmessResult.status === 'rejected') throw vmessResult.reason;
  if (xuiResult.status === 'rejected') throw xuiResult.reason;

  const vmessNodes = parseVmessSubscription(vmessResult.value);
  const xui = parseXuiSubscription(xuiResult.value);
  const warnings = [...xui.warnings];
  if (vmessNodes.length !== settings.expectedVmessCount) {
    warnings.push(
      `Expected ${settings.expectedVmessCount} VMess nodes but found ${vmessNodes.length}.`,
    );
  }
  const signatures = new Set();
  let duplicates = 0;
  for (const node of vmessNodes) {
    const signature = [node.server, node.port, node.uuid, node.network, node.path, node.host].join('|');
    if (signatures.has(signature)) duplicates += 1;
    signatures.add(signature);
  }
  if (duplicates) warnings.push(`Detected ${duplicates} duplicate VMess node(s) in the source.`);
  const model = buildCombinedNodes(vmessNodes, xui.vless, xui.hysteria2);
  const yamlText = renderCombinedYaml({ nodes: model.nodes, selectedRules });
  const counts = {
    vmess: model.vmess.length,
    vless: model.vless ? 1 : 0,
    hysteria2: model.hysteria2 ? 1 : 0,
    total: model.nodes.length,
  };
  return { yaml: yamlText, counts, warnings, nodes: model.nodes };
}

export async function getCombinedSubscription(settings, options = {}) {
  const resolved = resolveCombinedSettings(settings);
  const selectedRules = normalizeSelectedRules(options.selectedRules);
  const key = cacheKey(resolved, selectedRules);
  const ttl = Number(resolved.cacheTtlSeconds) || 0;

  if (ttl > 0) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.createdAt < ttl * 1000) {
      return await hit.promise;
    }
    cache.delete(key);
  }

  const promise = buildCombinedSubscription(resolved, selectedRules, options).catch((error) => {
    cache.delete(key);
    throw error;
  });
  if (ttl > 0) cache.set(key, { createdAt: Date.now(), promise });
  return await promise;
}

export function sanitizeProfileName(value) {
  const name = String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|;]/g, '')
    .trim()
    .slice(0, MAX_PROFILE_NAME_LENGTH);
  return name || 'combined';
}

export function buildContentDisposition(name) {
  const safe = sanitizeProfileName(name);
  const encoded = encodeURIComponent(safe).replace(/'/g, '%27');
  // Keep the plain filename ASCII-only; RFC 5987 carries the UTF-8 version.
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '') || 'combined';
  return `attachment; filename="${ascii}.yaml"; filename*=UTF-8''${encoded}.yaml`;
}

export function buildWarningHeader(warnings) {
  if (!Array.isArray(warnings) || !warnings.length) return '';
  const text = warnings
    .join('; ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/["\\]/g, "'")
    .slice(0, 380);
  return `199 - "${text}"`;
}
