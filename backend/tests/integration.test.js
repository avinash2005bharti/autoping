import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { DateTime } from 'luxon';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test_access_secret_at_least_32_characters_long';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_at_least_32_characters_long';
process.env.COOKIE_SECURE = 'false';
// Prevent integration tests from hitting external Brevo APIs/SMTP via local .env
process.env.EMAIL_ENABLED = 'false';
process.env.BREVO_API_KEY = '';
process.env.SMTP_KEY = '';
process.env.BREVO_SMTP_KEY = '';
process.env.BREVO_SMTP_USER = '';
process.env.BREVO_SENDER_EMAIL = '';

const { connectDB, disconnectDB } = await import('../src/config/db.js');
const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/User.js');
const { Monitor } = await import('../src/models/Monitor.js');
const { PingLog } = await import('../src/models/PingLog.js');
const { RefreshToken } = await import('../src/models/RefreshToken.js');
const { claimDueJob, processClaimedJob } = await import('../src/workers/pingWorker.js');

let mongoServer;
let app;

function extractRefreshCookie(res) {
  const cookies = res.headers['set-cookie'] || [];
  return cookies.find((c) => c.startsWith('autoping_refresh_token='));
}

async function registerAndSignIn(email = 'alice@example.com', name = 'Alice Tester') {
  const regRes = await request(app).post('/api/auth/register').send({ name, email });
  assert.equal(regRes.status, 201);
  return regRes;
}

describe('AutoPing Integration Tests (Passwordless Email OTP, Monitors, Worker)', () => {
  before(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDB(mongoServer.getUri());
    app = createApp();
  });

  after(async () => {
    await disconnectDB();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Monitor.deleteMany({}),
      PingLog.deleteMany({}),
      RefreshToken.deleteMany({}),
    ]);
  });

  describe('Email-Only Entry & Session Management', () => {
    it('registers with email only, prevents duplicate emails, logs in with email, and rotates refresh tokens', async () => {
      // Register without password or verification code
      const regRes = await request(app).post('/api/auth/register').send({
        name: 'Alice',
        email: 'alice@example.com',
      });
      assert.equal(regRes.status, 201);
      assert.equal(regRes.body.success, true);
      assert.ok(regRes.body.data.accessToken);
      const firstCookie = extractRefreshCookie(regRes);
      assert.ok(firstCookie);
      assert.match(firstCookie, /HttpOnly/i);

      // Duplicate email strictly rejected (case-insensitive)
      const dupRes = await request(app).post('/api/auth/register').send({
        name: 'Alice Clone',
        email: 'ALICE@example.com',
      });
      assert.equal(dupRes.status, 409);

      // Direct login with email only
      const loginRes = await request(app).post('/api/auth/login').send({
        email: 'alice@example.com',
      });
      assert.equal(loginRes.status, 200);
      assert.ok(loginRes.body.data.accessToken);
      const loginCookie = extractRefreshCookie(loginRes);
      assert.ok(loginCookie);

      // Refresh rotates token
      const refreshRes = await request(app).post('/api/auth/refresh').set('Cookie', loginCookie);
      assert.equal(refreshRes.status, 200);
      const rotatedCookie = extractRefreshCookie(refreshRes);
      assert.ok(rotatedCookie);
      assert.notEqual(rotatedCookie.split(';')[0], loginCookie.split(';')[0]);

      // Reuse detection revokes token family
      const reuseRes = await request(app).post('/api/auth/refresh').set('Cookie', loginCookie);
      assert.equal(reuseRes.status, 401);
      const familyRevoked = await request(app).post('/api/auth/refresh').set('Cookie', rotatedCookie);
      assert.equal(familyRevoked.status, 401);
    });

    it('rejects login for unregistered email and prevents self-escalation', async () => {
      const missingRes = await request(app).post('/api/auth/login').send({
        email: 'nobody@example.com',
      });
      assert.equal(missingRes.status, 404);

      const regRes = await request(app).post('/api/auth/register').send({
        name: 'Sneaky User',
        email: 'sneaky@example.com',
        role: 'admin',
        plan: 'unlimited',
      });
      assert.equal(regRes.status, 201);
      assert.equal(regRes.body.data.user.role, 'user');
      assert.equal(regRes.body.data.user.plan, 'free');
    });

    it('exposes a single /health route with real MongoDB and worker status', async () => {
      const rootHealth = await request(app).get('/health');
      assert.equal(rootHealth.status, 200);
      assert.equal(rootHealth.body.success, true);
      assert.equal(rootHealth.body.data.status, 'ok');
      assert.equal(rootHealth.body.data.database, 'connected');
      assert.equal(rootHealth.body.data.worker.mode, 'external');

      const appWithWorker = createApp({
        worker: { running: true, workerId: 'worker-1-api-123', inFlight: new Set() },
      });
      const embeddedHealth = await request(appWithWorker).get('/health');
      assert.equal(embeddedHealth.status, 200);
      assert.equal(embeddedHealth.body.data.worker.mode, 'embedded');
      assert.equal(embeddedHealth.body.data.worker.running, true);
      assert.equal(embeddedHealth.body.data.worker.workerId, 'worker-1-api-123');
      assert.equal(embeddedHealth.body.data.worker.inFlight, 0);

      const apiHealth = await request(app).get('/api/health');
      assert.equal(apiHealth.status, 404);
    });

    it('rejects unauthenticated access to private endpoints', async () => {
      const res = await request(app).get('/api/monitors');
      assert.equal(res.status, 401);
      const dashRes = await request(app).get('/api/dashboard/stats');
      assert.equal(dashRes.status, 401);
    });
  });

  describe('Monitor CRUD & Multi-Tenant Ownership Isolation', () => {
    it('supports full CRUD and strictly isolates data between users', async () => {
      const aliceAuth = await registerAndSignIn('alice@example.com', 'Alice');
      const bobAuth = await registerAndSignIn('bob@example.com', 'Bob');
      const aliceToken = aliceAuth.body.data.accessToken;
      const bobToken = bobAuth.body.data.accessToken;

      // Reject SSRF localhost target at creation
      const ssrfRes = await request(app)
        .post('/api/monitors')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({
          name: 'Evil Localhost',
          targetUrl: 'http://127.0.0.1/admin',
          method: 'GET',
          intervalMinutes: 5,
          schedule: {
            startTime: '10:00',
            endTime: '17:00',
            timezone: 'Asia/Kolkata',
            activeDays: [1, 2, 3, 4, 5],
          },
          enabled: true,
        });
      assert.equal(ssrfRes.status, 400);

      // Alice creates a valid monitor
      const createRes = await request(app)
        .post('/api/monitors')
        .set('Authorization', `Bearer ${aliceToken}`)
        .send({
          name: 'Alice Production API',
          targetUrl: 'https://93.184.216.34/api/health',
          method: 'GET',
          intervalMinutes: 5,
          schedule: {
            startTime: '10:00',
            endTime: '17:00',
            timezone: 'Asia/Kolkata',
            activeDays: [1, 2, 3, 4, 5, 6],
          },
          enabled: true,
        });
      assert.equal(createRes.status, 201);
      assert.equal(createRes.body.data.monitor.targetUrl, 'https://93.184.216.34/api/health');
      assert.equal(Object.hasOwn(createRes.body.data.monitor, 'baseUrl'), false);
      const monitorId = createRes.body.data.monitor._id;

      // Bob cannot see, edit, toggle, read logs, or delete Alice's monitor
      const bobList = await request(app).get('/api/monitors').set('Authorization', `Bearer ${bobToken}`);
      assert.equal(bobList.body.data.monitors.length, 0);
      assert.equal((await request(app).get(`/api/monitors/${monitorId}`).set('Authorization', `Bearer ${bobToken}`)).status, 404);
      assert.equal((await request(app).put(`/api/monitors/${monitorId}`).set('Authorization', `Bearer ${bobToken}`).send({ name: 'Hacked' })).status, 404);
      assert.equal((await request(app).patch(`/api/monitors/${monitorId}/toggle`).set('Authorization', `Bearer ${bobToken}`).send({ enabled: false })).status, 404);
      assert.equal((await request(app).get(`/api/monitors/${monitorId}/logs`).set('Authorization', `Bearer ${bobToken}`)).status, 404);
      assert.equal((await request(app).post(`/api/monitors/${monitorId}/ping`).set('Authorization', `Bearer ${bobToken}`)).status, 404);
      assert.equal((await request(app).delete(`/api/monitors/${monitorId}`).set('Authorization', `Bearer ${bobToken}`)).status, 404);

      // Alice sees null uptime ("No data") before any pings execute
      const aliceStats = await request(app)
        .get('/api/dashboard/stats?range=24h')
        .set('Authorization', `Bearer ${aliceToken}`);
      assert.equal(aliceStats.body.data.pings.uptimePercentage, null);

      // Alice edits, pauses, and deletes
      assert.equal((await request(app).put(`/api/monitors/${monitorId}`).set('Authorization', `Bearer ${aliceToken}`).send({ name: 'Alice API v2', intervalMinutes: 10 })).status, 200);
      assert.equal((await request(app).patch(`/api/monitors/${monitorId}/toggle`).set('Authorization', `Bearer ${aliceToken}`).send({ enabled: false })).status, 200);
      assert.equal((await request(app).delete(`/api/monitors/${monitorId}`).set('Authorization', `Bearer ${aliceToken}`)).status, 200);
    });

    it('sends an on-demand ping to the health endpoint and records its result', async () => {
      const auth = await registerAndSignIn('manual-ping@example.com', 'Manual Ping User');
      const token = auth.body.data.accessToken;
      const userId = auth.body.data.user.id;
      const monitor = await Monitor.create({
        userId,
        name: 'Manual Ping Monitor',
        targetUrl: 'http://127.0.0.1/health',
        method: 'GET',
        intervalMinutes: 5,
        schedule: { startTime: '10:00', endTime: '17:00', timezone: 'Asia/Kolkata', activeDays: [1, 2, 3, 4, 5, 6] },
        enabled: true,
      });

      const pingRes = await request(app)
        .post(`/api/monitors/${monitor._id}/ping`)
        .set('Authorization', `Bearer ${token}`);

      assert.equal(pingRes.status, 200);
      assert.equal(pingRes.body.data.result.status, 'failure');
      assert.match(pingRes.body.data.result.errorMessage, /blocked|private|loopback/i);
      const pingLog = await PingLog.findOne({ monitorId: monitor._id });
      assert.equal(pingLog.status, 'failure');
      const updatedMonitor = await Monitor.findById(monitor._id);
      assert.equal(updatedMonitor.status, 'down');
      assert.equal(updatedMonitor.lastPingAt.toISOString(), pingRes.body.data.result.checkedAt);
      assert.equal(updatedMonitor.lockOwner, null);
      assert.equal(updatedMonitor.nextPingAt, null);
    });
  });

  describe('Worker Atomic Locking, Recovery & Missed-Job Handling', () => {
    it('prevents duplicate claiming when multiple workers compete for the same job', async () => {
      const auth = await registerAndSignIn('worker@example.com', 'Worker User');
      const userId = auth.body.data.user.id;
      const now = DateTime.fromISO('2026-12-21T11:00:00', { zone: 'Asia/Kolkata' }).toJSDate();

      await Monitor.create({
        userId,
        name: 'Atomic Job',
        targetUrl: 'https://93.184.216.34/api/health',
        method: 'GET',
        intervalMinutes: 5,
        schedule: { startTime: '10:00', endTime: '17:00', timezone: 'Asia/Kolkata', activeDays: [1, 2, 3, 4, 5, 6] },
        enabled: true,
        nextPingAt: now,
        nextJobAt: now,
      });

      const results = await Promise.all([
        claimDueJob('worker-1', now, 30000),
        claimDueJob('worker-2', now, 30000),
        claimDueJob('worker-3', now, 30000),
      ]);
      assert.equal(results.filter(Boolean).length, 1);
    });

    it('recovers abandoned jobs whose locks have expired', async () => {
      const auth = await registerAndSignIn('recover@example.com', 'Recover User');
      const userId = auth.body.data.user.id;
      const now = DateTime.fromISO('2026-12-21T11:00:00', { zone: 'Asia/Kolkata' }).toJSDate();

      await Monitor.create({
        userId,
        name: 'Abandoned Job',
        targetUrl: 'https://93.184.216.34/api/health',
        method: 'GET',
        intervalMinutes: 5,
        schedule: { startTime: '10:00', endTime: '17:00', timezone: 'Asia/Kolkata', activeDays: [1, 2, 3, 4, 5, 6] },
        enabled: true,
        nextPingAt: new Date(now.getTime() - 60000),
        nextJobAt: new Date(now.getTime() - 60000),
        lockOwner: 'crashed-worker',
        lockExpiresAt: new Date(now.getTime() - 1000),
      });

      const claimed = await claimDueJob('healthy-worker', now, 30000);
      assert.ok(claimed);
      assert.equal(claimed.lockOwner, 'healthy-worker');
    });

    it('skips pinging overdue jobs outside window and executes only once inside window', async () => {
      const auth = await registerAndSignIn('missed@example.com', 'Missed User');
      const userId = auth.body.data.user.id;
      let pingCalls = 0;

      const stubPingFn = async () => {
        pingCalls += 1;
        return { status: 'success', statusCode: 200, responseTime: 112, checkedAt: new Date(), errorMessage: null };
      };

      const overdue = DateTime.fromISO('2026-12-21T11:00:00', { zone: 'Asia/Kolkata' }).toJSDate();
      await Monitor.create({
        userId,
        name: 'Overdue Job',
        targetUrl: 'https://93.184.216.34/api/health',
        method: 'GET',
        intervalMinutes: 5,
        schedule: { startTime: '10:00', endTime: '17:00', timezone: 'Asia/Kolkata', activeDays: [1, 2, 3, 4, 5, 6] },
        enabled: true,
        nextPingAt: overdue,
        nextJobAt: overdue,
      });

      const afterClose = DateTime.fromISO('2026-12-21T18:00:00', { zone: 'Asia/Kolkata' }).toJSDate();
      const job1 = await claimDueJob('worker-1', afterClose, 30000);
      const outcome1 = await processClaimedJob(job1, { workerId: 'worker-1', nowFn: () => afterClose, pingFn: stubPingFn });
      assert.equal(outcome1.action, 'rescheduled_outside_window');
      assert.equal(pingCalls, 0);

      const noon = DateTime.fromISO('2026-12-22T12:00:00', { zone: 'Asia/Kolkata' }).toJSDate();
      await Monitor.updateOne({ _id: job1._id }, { $set: { nextJobAt: overdue, nextPingAt: overdue } });
      const job2 = await claimDueJob('worker-1', noon, 30000);
      const outcome2 = await processClaimedJob(job2, { workerId: 'worker-1', nowFn: () => noon, pingFn: stubPingFn });
      assert.equal(outcome2.action, 'ping_success');
      assert.equal(pingCalls, 1);
      assert.equal(await PingLog.countDocuments({ monitorId: job1._id }), 1);
    });

    it('preserves user edits made while a ping is in flight (config version guard)', async () => {
      const auth = await registerAndSignIn('version@example.com', 'Version User');
      const token = auth.body.data.accessToken;
      const userId = auth.body.data.user.id;
      const now = DateTime.fromISO('2026-12-21T11:00:00', { zone: 'Asia/Kolkata' }).toJSDate();

      const mon = await Monitor.create({
        userId,
        name: 'In-Flight Monitor',
        targetUrl: 'https://93.184.216.34/api/health',
        method: 'GET',
        intervalMinutes: 5,
        schedule: { startTime: '10:00', endTime: '17:00', timezone: 'Asia/Kolkata', activeDays: [1, 2, 3, 4, 5, 6] },
        enabled: true,
        nextPingAt: now,
        nextJobAt: now,
        version: 0,
      });

      const claimed = await claimDueJob('worker-v', now, 30000);
      await processClaimedJob(claimed, {
        workerId: 'worker-v',
        nowFn: () => now,
        pingFn: async () => {
          await request(app)
            .patch(`/api/monitors/${mon._id}/toggle`)
            .set('Authorization', `Bearer ${token}`)
            .send({ enabled: false });
          return { status: 'success', statusCode: 200, responseTime: 90, checkedAt: now, errorMessage: null };
        },
      });

      const after = await Monitor.findById(mon._id);
      assert.equal(after.enabled, false);
      assert.equal(after.status, 'paused');
      assert.equal(after.lockOwner, null);
    });

    it('calculates accurate stats and paginated/filtered logs from PingLog records', async () => {
      const auth = await registerAndSignIn('stats@example.com', 'Stats User');
      const token = auth.body.data.accessToken;
      const userId = auth.body.data.user.id;

      const mon = await Monitor.create({
        userId,
        name: 'Stats Monitor',
        targetUrl: 'https://93.184.216.34/api/health',
        method: 'GET',
        intervalMinutes: 5,
        schedule: { startTime: '10:00', endTime: '17:00', timezone: 'Asia/Kolkata', activeDays: [1, 2, 3, 4, 5, 6] },
        enabled: true,
      });

      const now = Date.now();
      await PingLog.insertMany([
        { monitorId: mon._id, userId, status: 'success', statusCode: 200, responseTime: 100, checkedAt: new Date(now - 3000) },
        { monitorId: mon._id, userId, status: 'success', statusCode: 200, responseTime: 200, checkedAt: new Date(now - 2000) },
        { monitorId: mon._id, userId, status: 'failure', statusCode: 500, responseTime: 300, checkedAt: new Date(now - 1000), errorMessage: 'HTTP 500' },
        { monitorId: mon._id, userId, status: 'timeout', statusCode: null, responseTime: 10000, checkedAt: new Date(now - 500), errorMessage: 'Timed out' },
      ]);

      const statsRes = await request(app)
        .get(`/api/monitors/${mon._id}/stats?range=24h`)
        .set('Authorization', `Bearer ${token}`);
      assert.equal(statsRes.body.data.stats.totalChecks, 4);
      assert.equal(statsRes.body.data.stats.uptimePercentage, 50);
      assert.equal(statsRes.body.data.stats.avgResponseTime, 150);

      const failedLogs = await request(app)
        .get(`/api/monitors/${mon._id}/logs?status=failed&range=24h&page=1&limit=10`)
        .set('Authorization', `Bearer ${token}`);
      assert.equal(failedLogs.body.data.logs.length, 2);
      assert.equal(failedLogs.body.data.pagination.total, 2);
    });
  });
});
