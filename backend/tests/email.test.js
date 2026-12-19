import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sendOtpEmail } from '../src/services/email.service.js';

describe('Brevo Email Service (OTP)', () => {
  it('posts a properly formatted OTP email payload to Brevo API v3', async () => {
    let capturedUrl = null;
    let capturedOptions = null;

    const mockFetch = async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return {
        ok: true,
        json: async () => ({ messageId: '<test-otp-id@brevo>' }),
      };
    };

    const result = await sendOtpEmail(
      {
        to: 'user@example.com',
        name: 'Alice <script>',
        code: '482910',
        expiresMinutes: 10,
      },
      {
        transport: 'api',
        apiKey: 'xkeysib-test-key',
        senderEmail: 'noreply@autoping.app',
        senderName: 'AutoPing',
        fetchFn: mockFetch,
      }
    );

    assert.equal(capturedUrl, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(capturedOptions.method, 'POST');
    assert.equal(capturedOptions.headers['api-key'], 'xkeysib-test-key');

    const body = JSON.parse(capturedOptions.body);
    assert.deepEqual(body.sender, { name: 'AutoPing', email: 'noreply@autoping.app' });
    assert.deepEqual(body.to, [{ email: 'user@example.com', name: 'Alice <script>' }]);
    assert.match(body.subject, /482910/);
    assert.ok(!body.htmlContent.includes('<script>'), 'HTML content must escape user name');
    assert.ok(body.htmlContent.includes('&lt;script&gt;'));
    assert.ok(body.htmlContent.includes('482910'));
    assert.ok(body.textContent.includes('482910'));
    assert.equal(result.provider, 'brevo-api');
    assert.equal(result.messageId, '<test-otp-id@brevo>');
  });

  it('sends OTP email through Brevo SMTP relay via nodemailer', async () => {
    let sentMessage = null;
    const mockTransporter = {
      sendMail: async (msg) => {
        sentMessage = msg;
        return { messageId: '<smtp-otp-id@brevo>' };
      },
    };

    const result = await sendOtpEmail(
      {
        to: 'user@example.com',
        name: 'Bob',
        code: '910283',
        expiresMinutes: 10,
      },
      {
        transport: 'smtp',
        smtpHost: 'smtp-relay.brevo.com',
        smtpPort: 587,
        smtpUser: 'login@smtp-brevo.com',
        smtpKey: 'xsmtpsib-test-key',
        senderEmail: 'noreply@autoping.app',
        senderName: 'AutoPing',
        transporter: mockTransporter,
      }
    );

    assert.equal(result.provider, 'brevo-smtp');
    assert.equal(result.messageId, '<smtp-otp-id@brevo>');
    assert.match(sentMessage.from, /noreply@autoping\.app/);
    assert.match(sentMessage.to, /user@example\.com/);
    assert.ok(sentMessage.html.includes('910283'));
    assert.ok(sentMessage.text.includes('910283'));
  });

  it('throws a clear error when Brevo API returns non-2xx', async () => {
    const failingFetch = async () => ({
      ok: false,
      status: 401,
      text: async () => 'unauthorized',
    });

    await assert.rejects(
      () =>
        sendOtpEmail(
          {
            to: 'user@example.com',
            name: 'Alice',
            code: '123456',
            expiresMinutes: 10,
          },
          {
            transport: 'api',
            apiKey: 'bad-key',
            senderEmail: 'noreply@autoping.app',
            fetchFn: failingFetch,
          }
        ),
      /Brevo API error \(401\)/
    );
  });
});
