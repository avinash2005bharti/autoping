import dns from 'dns';
import net from 'net';
import { env } from '../config/env.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
]);

function ipv4ToInt(ip) {
  const parts = ip.split('.').map((octet) => Number.parseInt(octet, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inCidrV4(ipInt, baseIp, prefixLen) {
  const baseInt = ipv4ToInt(baseIp);
  if (baseInt === null || ipInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const BLOCKED_IPV4_CIDRS = [
  ['0.0.0.0', 8],       // "This host on this network" (RFC 1122)
  ['10.0.0.0', 8],      // Private-Use (RFC 1918)
  ['100.64.0.0', 10],   // Shared Address Space / CGNAT (RFC 6598)
  ['127.0.0.0', 8],     // Loopback (RFC 1122)
  ['169.254.0.0', 16],  // Link-Local / Cloud metadata (RFC 3927)
  ['172.16.0.0', 12],   // Private-Use (RFC 1918)
  ['192.0.0.0', 24],    // IETF Protocol Assignments
  ['192.0.2.0', 24],    // TEST-NET-1
  ['192.88.99.0', 24],  // 6to4 Relay Anycast
  ['192.168.0.0', 16],  // Private-Use (RFC 1918)
  ['198.18.0.0', 15],   // Benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24],  // TEST-NET-3
  ['224.0.0.0', 4],     // Multicast
  ['240.0.0.0', 4],     // Reserved / Broadcast
];

export function isBlockedIpv4(ip) {
  const ipInt = ipv4ToInt(ip);
  if (ipInt === null) return true;
  return BLOCKED_IPV4_CIDRS.some(([base, prefix]) => inCidrV4(ipInt, base, prefix));
}

function expandIpv6(ip) {
  // Handle IPv4-mapped suffix like ::ffff:127.0.0.1
  let address = ip.toLowerCase();
  const zoneIdx = address.indexOf('%');
  if (zoneIdx !== -1) {
    address = address.slice(0, zoneIdx);
  }

  let ipv4Tail = null;
  const lastColon = address.lastIndexOf(':');
  if (lastColon !== -1 && address.slice(lastColon + 1).includes('.')) {
    ipv4Tail = address.slice(lastColon + 1);
    const v4Int = ipv4ToInt(ipv4Tail);
    if (v4Int === null) return null;
    const high = ((v4Int >>> 16) & 0xffff).toString(16);
    const low = (v4Int & 0xffff).toString(16);
    address = `${address.slice(0, lastColon)}:${high}:${low}`;
  }

  const parts = address.split('::');
  if (parts.length > 2) return null;

  const left = parts[0] ? parts[0].split(':') : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':') : [];

  const missing = 8 - (left.length + right.length);
  if (missing < 0 || (parts.length === 1 && missing !== 0)) return null;

  const groups = [...left, ...Array(missing).fill('0'), ...right].map((g) => {
    const val = Number.parseInt(g, 16);
    if (!Number.isInteger(val) || val < 0 || val > 0xffff) return null;
    return val;
  });

  if (groups.some((g) => g === null)) return null;
  return groups;
}

export function isBlockedIpv6(ip) {
  const groups = expandIpv6(ip);
  if (!groups) return true;

  // Unspecified ::
  if (groups.every((g) => g === 0)) return true;

  // Loopback ::1
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true;

  // IPv4-mapped ::ffff:0:0/96
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    const v4 = `${(groups[6] >>> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >>> 8) & 0xff}.${groups[7] & 0xff}`;
    return isBlockedIpv4(v4);
  }

  // IPv4-compatible ::/96 (deprecated, block all)
  if (groups.slice(0, 6).every((g) => g === 0)) return true;

  // NAT64 well-known prefix 64:ff9b::/96 -> validate embedded IPv4
  if (
    groups[0] === 0x0064 &&
    groups[1] === 0xff9b &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0
  ) {
    const v4 = `${(groups[6] >>> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >>> 8) & 0xff}.${groups[7] & 0xff}`;
    return isBlockedIpv4(v4);
  }

  // NAT64 local-use 64:ff9b:1::/48
  if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0x0001) return true;

  // Discard prefix 100::/64
  if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) return true;

  // Unique Local Addresses fc00::/7
  if ((groups[0] & 0xfe00) === 0xfc00) return true;

  // Link-Local fe80::/10
  if ((groups[0] & 0xffc0) === 0xfe80) return true;

  // Multicast ff00::/8
  if ((groups[0] & 0xff00) === 0xff00) return true;

  // Documentation 2001:db8::/32
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true;

  // Teredo 2001:0000::/32 (can tunnel internal IPv4)
  if (groups[0] === 0x2001 && groups[1] === 0x0000) return true;

  // 6to4 2002::/16 (can embed private IPv4)
  if (groups[0] === 0x2002) {
    const v4 = `${(groups[1] >>> 8) & 0xff}.${groups[1] & 0xff}.${(groups[2] >>> 8) & 0xff}.${groups[2] & 0xff}`;
    return isBlockedIpv4(v4);
  }

  return false;
}

export function isBlockedIp(ip) {
  const cleaned = String(ip || '').trim().replace(/^\[|\]$/g, '');
  const version = net.isIP(cleaned);
  if (version === 4) return isBlockedIpv4(cleaned);
  if (version === 6) return isBlockedIpv6(cleaned);
  return true;
}

export function isBlockedHostname(hostname) {
  const normalized = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!normalized) return true;
  if (BLOCKED_HOSTNAMES.has(normalized)) return true;
  if (normalized.endsWith('.localhost')) return true;
  if (normalized.endsWith('.local')) return true;
  if (normalized.endsWith('.internal')) return true;
  if (normalized.endsWith('.home.arpa')) return true;
  return false;
}

/**
 * Synchronous URL syntax & policy validation (protocol, credentials, port, hostname/IP literal).
 * Does not perform DNS resolution.
 */
export function validateUrlSyntax(rawUrl, options = {}) {
  const allowedPorts = options.allowedPorts || env.allowedPingPorts;
  const allowPrivate = Boolean(options.allowPrivateForTesting);

  let parsed;
  try {
    parsed = new URL(String(rawUrl).trim());
  } catch {
    return { valid: false, reason: 'Invalid URL format' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only HTTP and HTTPS protocols are allowed' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URLs containing embedded credentials are not allowed' };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { valid: false, reason: 'URL hostname is required' };
  }

  const port = parsed.port ? Number.parseInt(parsed.port, 10) : parsed.protocol === 'https:' ? 443 : 80;
  if (!allowPrivate && !allowedPorts.includes(port)) {
    return {
      valid: false,
      reason: `Port ${port} is not allowed. Allowed ports: ${allowedPorts.join(', ')}`,
    };
  }

  if (!allowPrivate) {
    if (isBlockedHostname(hostname)) {
      return { valid: false, reason: 'Monitoring localhost or internal hostnames is forbidden' };
    }

    const ipVersion = net.isIP(hostname);
    if (ipVersion !== 0 && isBlockedIp(hostname)) {
      return { valid: false, reason: 'Monitoring private, loopback, or reserved IP addresses is forbidden' };
    }
  }

  return {
    valid: true,
    url: parsed,
    hostname,
    port,
    normalizedUrl: parsed.toString(),
  };
}

/**
 * Full SSRF validation including DNS resolution.
 * Returns the validated IP address & family so callers can pin the connection and prevent DNS rebinding.
 */
export async function validateAndResolveTarget(rawUrl, options = {}) {
  const syntaxCheck = validateUrlSyntax(rawUrl, options);
  if (!syntaxCheck.valid) {
    return syntaxCheck;
  }

  const allowPrivate = Boolean(options.allowPrivateForTesting);
  const lookupFn = options.lookupFn || ((host) => dns.promises.lookup(host, { all: true, verbatim: true }));
  const { hostname, url, port, normalizedUrl } = syntaxCheck;

  const ipVersion = net.isIP(hostname);
  if (ipVersion !== 0) {
    if (!allowPrivate && isBlockedIp(hostname)) {
      return { valid: false, reason: 'Target IP address is blocked by SSRF policy' };
    }
    return {
      valid: true,
      url,
      hostname,
      port,
      normalizedUrl,
      pinnedAddress: hostname,
      pinnedFamily: ipVersion,
      addresses: [{ address: hostname, family: ipVersion }],
    };
  }

  let records;
  try {
    records = await lookupFn(hostname);
  } catch (err) {
    return {
      valid: false,
      isDnsError: true,
      reason: `DNS resolution failed: ${err.code || err.message}`,
    };
  }

  if (!Array.isArray(records) || records.length === 0) {
    return {
      valid: false,
      isDnsError: true,
      reason: 'DNS resolution returned no IP addresses',
    };
  }

  if (!allowPrivate) {
    for (const record of records) {
      if (isBlockedIp(record.address)) {
        return {
          valid: false,
          reason: `Resolved address (${record.address}) is blocked by SSRF policy`,
        };
      }
    }
  }

  const chosen = records[0];
  return {
    valid: true,
    url,
    hostname,
    port,
    normalizedUrl,
    pinnedAddress: chosen.address,
    pinnedFamily: chosen.family || net.isIP(chosen.address),
    addresses: records,
  };
}
