import http from 'http';
import https from 'https';
import { env } from '../config/env.js';
import { validateAndResolveTarget, validateUrlSyntax } from './ssrf.service.js';

function elapsedMs(startNs) {
  const diffNs = process.hrtime.bigint() - startNs;
  return Math.max(0, Math.round(Number(diffNs) / 1e6));
}

function classifyNetworkError(err) {
  const code = err?.code || '';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return { status: 'failure', errorMessage: `DNS resolution failed (${code})` };
  }
  if (code === 'ECONNREFUSED') {
    return { status: 'failure', errorMessage: 'Connection refused' };
  }
  if (code === 'ECONNRESET') {
    return { status: 'failure', errorMessage: 'Connection reset by remote host' };
  }
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || err?.name === 'TimeoutError') {
    return { status: 'timeout', errorMessage: 'Request timed out' };
  }
  if (
    code.startsWith('ERR_TLS_') ||
    code.includes('CERT') ||
    code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
    code === 'DEPTH_ZERO_SELF_SIGNED_CERT'
  ) {
    return { status: 'failure', errorMessage: `TLS/SSL error (${code || err.message})` };
  }
  return { status: 'failure', errorMessage: (err?.message || 'Request failed').slice(0, 400) };
}

/**
 * Executes a single SSRF-hardened HTTP/HTTPS ping request against `targetUrl`.
 *
 * Security guarantees:
 * - Only HTTP and HTTPS allowed.
 * - DNS is resolved once, validated against blocked CIDR ranges, and pinned directly in the
 *   socket `lookup` hook to prevent DNS rebinding attacks.
 * - Automatic redirects are disabled. If a 3xx redirect is returned, the Location header is
 *   validated against the SSRF policy so redirect-based SSRF is flagged explicitly.
 * - Response body size is capped and drained safely to prevent memory exhaustion.
 * - Strict request timeout is enforced.
 */
export async function executePing(targetUrl, options = {}) {
  const {
    method = 'GET',
    timeoutMs = env.pingTimeoutMs,
    maxResponseBytes = env.pingMaxResponseBytes,
    allowedPorts = env.allowedPingPorts,
    allowPrivateForTesting = false,
    enforceRedirectSsrf = true,
    lookupFn = undefined,
    userAgent = 'AutoPing-Monitor/1.0 (+https://autoping.app)',
  } = options;

  const checkedAt = new Date();
  const startNs = process.hrtime.bigint();

  const resolved = await validateAndResolveTarget(targetUrl, {
    allowedPorts,
    allowPrivateForTesting,
    lookupFn,
  });

  if (!resolved.valid) {
    return {
      status: 'failure',
      statusCode: null,
      responseTime: elapsedMs(startNs),
      checkedAt,
      errorMessage: resolved.reason.slice(0, 400),
    };
  }

  const { url, hostname, port, pinnedAddress, pinnedFamily } = resolved;
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const httpMethod = method === 'HEAD' ? 'HEAD' : 'GET';
  const pathWithQuery = `${url.pathname || '/'}${url.search || ''}`;

  return new Promise((resolve) => {
    let settled = false;
    let req = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve({
        ...result,
        checkedAt,
        responseTime: elapsedMs(startNs),
      });
    };

    const requestOptions = {
      protocol: url.protocol,
      hostname,
      port,
      path: pathWithQuery,
      method: httpMethod,
      timeout: timeoutMs,
      agent: false, // Do not reuse sockets across potentially different pinned IPs
      headers: {
        Host: url.host,
        'User-Agent': userAgent,
        Accept: '*/*',
        Connection: 'close',
      },
      // Pin the exact validated IP to eliminate DNS rebinding window
      lookup(_host, _opts, cb) {
        if (_opts && _opts.all) {
          cb(null, [{ address: pinnedAddress, family: pinnedFamily }]);
        } else {
          cb(null, pinnedAddress, pinnedFamily);
        }
      },
    };

    if (isHttps) {
      requestOptions.servername = hostname;
      requestOptions.rejectUnauthorized = true;
    }

    req = transport.request(requestOptions, (res) => {
      const statusCode = res.statusCode ?? null;
      let bytesRead = 0;

      res.on('data', (chunk) => {
        bytesRead += chunk.length;
        if (bytesRead > maxResponseBytes) {
          // Stop reading body once cap is reached; still preserve status code classification
          res.destroy();
        }
      });

      const evaluateResponse = () => {
        // 2xx responses are treated as successful
        if (statusCode >= 200 && statusCode < 300) {
          finish({
            status: 'success',
            statusCode,
            errorMessage: null,
          });
          return;
        }

        // Redirects are intentionally NOT followed to prevent SSRF via redirect chaining
        if (statusCode >= 300 && statusCode < 400) {
          const location = res.headers?.location;
          if (location) {
            try {
              const redirectUrl = new URL(location, url.toString()).toString();
              const redirectCheck = validateUrlSyntax(redirectUrl, {
                allowedPorts,
                allowPrivateForTesting: enforceRedirectSsrf ? false : allowPrivateForTesting,
              });
              if (!redirectCheck.valid) {
                finish({
                  status: 'failure',
                  statusCode,
                  errorMessage: `Blocked redirect target: ${redirectCheck.reason}`,
                });
                return;
              }
            } catch {
              finish({
                status: 'failure',
                statusCode,
                errorMessage: 'Invalid redirect Location header',
              });
              return;
            }
          }
          finish({
            status: 'failure',
            statusCode,
            errorMessage: `Unexpected redirect HTTP ${statusCode} (redirects are not followed)`,
          });
          return;
        }

        finish({
          status: 'failure',
          statusCode,
          errorMessage: `HTTP ${statusCode} ${res.statusMessage || ''}`.trim().slice(0, 400),
        });
      };

      res.on('end', evaluateResponse);
      res.on('close', evaluateResponse);
      res.on('error', (err) => {
        const classified = classifyNetworkError(err);
        finish({
          status: classified.status,
          statusCode,
          errorMessage: classified.errorMessage,
        });
      });

      // Ensure HEAD responses or empty bodies complete promptly
      if (httpMethod === 'HEAD') {
        res.resume();
      }
    });

    req.on('timeout', () => {
      req.destroy(Object.assign(new Error('Request timed out'), { code: 'ETIMEDOUT' }));
    });

    req.on('error', (err) => {
      const classified = classifyNetworkError(err);
      finish({
        status: classified.status,
        statusCode: null,
        errorMessage: classified.errorMessage,
      });
    });

    req.end();
  });
}
