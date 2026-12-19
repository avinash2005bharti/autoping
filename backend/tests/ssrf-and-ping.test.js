import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import {
  isBlockedIp,
  validateAndResolveTarget,
  validateUrlSyntax,
} from '../src/services/ssrf.service.js';
import { executePing } from '../src/services/ping.service.js';

describe('SSRF Protection Service', () => {
  it('blocks private, loopback, link-local, metadata, and reserved IPs', () => {
    const blockedIps = [
      '127.0.0.1',
      '127.255.255.254',
      '0.0.0.0',
      '10.0.0.1',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254', // AWS/GCP/Azure metadata
      '100.64.0.1',      // CGNAT
      '224.0.0.1',       // Multicast
      '::1',
      '::',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      '64:ff9b::127.0.0.1',
    ];

    for (const ip of blockedIps) {
      assert.equal(isBlockedIp(ip), true, `Expected IP ${ip} to be blocked`);
    }
  });

  it('allows valid public IPv4 and IPv6 addresses', () => {
    assert.equal(isBlockedIp('93.184.216.34'), false);
    assert.equal(isBlockedIp('1.1.1.1'), false);
    assert.equal(isBlockedIp('2606:2800:220:1:248:1893:25c8:1946'), false);
  });

  it('rejects forbidden URL schemes, hostnames, credentials, and ports', () => {
    assert.equal(validateUrlSyntax('http://localhost/health').valid, false);
    assert.equal(validateUrlSyntax('http://127.0.0.1/health').valid, false);
    assert.equal(validateUrlSyntax('http://169.254.169.254/latest/meta-data/').valid, false);
    assert.equal(validateUrlSyntax('http://metadata.google.internal/computeMetadata/v1/').valid, false);
    assert.equal(validateUrlSyntax('http://service.internal/health').valid, false);
    assert.equal(validateUrlSyntax('ftp://example.com/file').valid, false);
    assert.equal(validateUrlSyntax('file:///etc/passwd').valid, false);
    assert.equal(validateUrlSyntax('https://user:pass@example.com/health').valid, false);
    assert.equal(validateUrlSyntax('http://example.com:27017/').valid, false);
    assert.equal(validateUrlSyntax('http://example.com:6379/').valid, false);
    assert.equal(validateUrlSyntax('https://example.com/api/health').valid, true);
  });

  it('blocks domains that resolve to private/internal IP addresses (DNS rebinding defense)', async () => {
    const result = await validateAndResolveTarget('https://rebind.attacker.example/health', {
      lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
    });
    assert.equal(result.valid, false);
    assert.match(result.reason, /blocked by SSRF policy/i);
  });

  it('returns DNS error flag when hostname cannot be resolved', async () => {
    const result = await validateAndResolveTarget('https://nonexistent.invalid/health', {
      lookupFn: async () => {
        const err = new Error('getaddrinfo ENOTFOUND');
        err.code = 'ENOTFOUND';
        throw err;
      },
    });
    assert.equal(result.valid, false);
    assert.equal(result.isDnsError, true);
  });
});

describe('HTTP Ping Engine', () => {
  let server;
  let port;

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/ok') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
      } else if (req.url === '/not-found') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
      } else if (req.url === '/server-error') {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Internal error');
      } else if (req.url === '/slow') {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200);
            res.end('late');
          }
        }, 500);
      } else if (req.url === '/redirect-ssrf') {
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
        res.end();
      } else if (req.url === '/redirect-external') {
        res.writeHead(302, { Location: 'https://example.com/other' });
        res.end();
      } else if (req.url === '/large') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('x'.repeat(50000));
      } else {
        res.writeHead(204);
        res.end();
      }
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('records successful HTTP 200 GET and HEAD pings', async () => {
    const getRes = await executePing(`http://127.0.0.1:${port}/ok`, {
      method: 'GET',
      allowPrivateForTesting: true,
    });
    assert.equal(getRes.status, 'success');
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.errorMessage, null);
    assert.ok(getRes.responseTime >= 0);

    const headRes = await executePing(`http://127.0.0.1:${port}/ok`, {
      method: 'HEAD',
      allowPrivateForTesting: true,
    });
    assert.equal(headRes.status, 'success');
    assert.equal(headRes.statusCode, 200);
  });

  it('records HTTP 404 and HTTP 500 as failure with status code', async () => {
    const res404 = await executePing(`http://127.0.0.1:${port}/not-found`, {
      allowPrivateForTesting: true,
    });
    assert.equal(res404.status, 'failure');
    assert.equal(res404.statusCode, 404);

    const res500 = await executePing(`http://127.0.0.1:${port}/server-error`, {
      allowPrivateForTesting: true,
    });
    assert.equal(res500.status, 'failure');
    assert.equal(res500.statusCode, 500);
  });

  it('handles request timeouts cleanly', async () => {
    const res = await executePing(`http://127.0.0.1:${port}/slow`, {
      timeoutMs: 120,
      allowPrivateForTesting: true,
    });
    assert.equal(res.status, 'timeout');
    assert.match(res.errorMessage, /timed out/i);
  });

  it('handles connection refused cleanly', async () => {
    const unusedServer = http.createServer();
    await new Promise((r) => unusedServer.listen(0, '127.0.0.1', r));
    const closedPort = unusedServer.address().port;
    await new Promise((r) => unusedServer.close(r));

    const res = await executePing(`http://127.0.0.1:${closedPort}/health`, {
      timeoutMs: 2000,
      allowPrivateForTesting: true,
    });
    assert.equal(res.status, 'failure');
    assert.match(res.errorMessage, /connection refused/i);
  });

  it('handles DNS failure cleanly', async () => {
    const res = await executePing('https://this-domain-does-not-exist.invalid/health', {
      lookupFn: async () => {
        const err = new Error('not found');
        err.code = 'ENOTFOUND';
        throw err;
      },
    });
    assert.equal(res.status, 'failure');
    assert.match(res.errorMessage, /DNS resolution failed/i);
  });

  it('does not follow redirects and flags redirects to blocked addresses', async () => {
    const res = await executePing(`http://127.0.0.1:${port}/redirect-external`, {
      allowPrivateForTesting: true,
    });
    assert.equal(res.status, 'failure');
    assert.equal(res.statusCode, 302);
    assert.match(res.errorMessage, /redirect/i);

    // Verify redirect to cloud metadata IP is strictly flagged and never followed
    const ssrfRes = await executePing(`http://127.0.0.1:${port}/redirect-ssrf`, {
      allowPrivateForTesting: true,
      enforceRedirectSsrf: true,
    });
    assert.equal(ssrfRes.status, 'failure');
    assert.equal(ssrfRes.statusCode, 302);
    assert.match(ssrfRes.errorMessage, /Blocked redirect target/i);
  });

  it('caps large response bodies without crashing', async () => {
    const res = await executePing(`http://127.0.0.1:${port}/large`, {
      maxResponseBytes: 1024,
      allowPrivateForTesting: true,
    });
    assert.equal(res.status, 'success');
    assert.equal(res.statusCode, 200);
  });

  it('blocks private target immediately when allowPrivateForTesting is false (default)', async () => {
    const res = await executePing(`http://127.0.0.1:${port}/ok`);
    assert.equal(res.status, 'failure');
    assert.equal(res.statusCode, null);
    assert.match(res.errorMessage, /not allowed|forbidden/i);
  });
});
