const assert = require('assert');
const {
  normalizeConsultationPayload,
  renderConsultationEmail,
  validateConsultationPayload
} = require('../src/services/consultationEmailService');
const { consultationRateLimit } = require('../src/middleware/consultationRateLimit');

const payload = normalizeConsultationPayload({
  fullname: 'Nguyễn <Khách>',
  phone: '0988.888.888',
  email: 'customer@example.com',
  service: 'Thiết kế nội thất',
  message: 'Cần tư vấn <script>alert(1)</script>',
  budget: '500 triệu',
  source: 'Popup tư vấn',
  pageUrl: 'https://shomeluxury.com/dat-lich-tu-van',
  website: ''
});

assert.deepStrictEqual(validateConsultationPayload(payload), {});
assert.ok(validateConsultationPayload(normalizeConsultationPayload({ fullname: 'A', phone: '123' })).phone);
assert.ok(validateConsultationPayload(normalizeConsultationPayload({ fullname: 'A', phone: '09888888888' })).phone);
assert.ok(validateConsultationPayload(normalizeConsultationPayload({ fullname: 'A', phone: '0988888888', email: 'bad-email' })).email);

const email = renderConsultationEmail(payload, {
  siteUrl: 'https://shomeluxury.com',
  submittedAt: new Date('2026-12-02T05:00:00.000Z')
});

assert.strictEqual(email.subject, '[SHOME LUXURY] Yêu cầu tư vấn mới - Nguyễn <Khách>');
assert.ok(email.html.includes('Nguyễn &lt;Khách&gt;'));
assert.ok(!email.html.includes('<script>alert(1)</script>'));
assert.ok(email.html.includes('500 triệu'));
assert.ok(email.html.includes('tel:0988888888'));
assert.ok(email.text.includes('Cần tư vấn <script>alert(1)</script>'));
assert.ok(email.text.includes('URL trang gửi form: https://shomeluxury.com/dat-lich-tu-van'));

const makeResponse = () => ({
  statusCode: 200,
  headers: {},
  status(code) { this.statusCode = code; return this; },
  set(key, value) { this.headers[key] = value; },
  json(value) { this.body = value; return this; }
});
const rateLimitRequest = { ip: 'consultation-test-ip', body: { phone: '0988888888', email: 'rate@example.com' } };
const firstResponse = makeResponse();
let firstPassed = false;
consultationRateLimit(rateLimitRequest, firstResponse, () => {
  firstPassed = true;
  rateLimitRequest.completeConsultationRateLimit();
});
assert.strictEqual(firstPassed, true);
const duplicateResponse = makeResponse();
consultationRateLimit({ ...rateLimitRequest }, duplicateResponse, () => {});
assert.strictEqual(duplicateResponse.statusCode, 429);

console.log('consultation email tests passed');
