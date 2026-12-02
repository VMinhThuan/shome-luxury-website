const { buildSubmissionKey } = require('../services/consultationEmailService');

const WINDOW_MS = 10 * 60 * 1000;
const DUPLICATE_WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;
const attempts = new Map();
const recentSubmissions = new Map();

function prune(now) {
  for (const [key, timestamps] of attempts) {
    const valid = timestamps.filter(timestamp => timestamp > now - WINDOW_MS);
    if (valid.length) attempts.set(key, valid);
    else attempts.delete(key);
  }
  for (const [key, timestamp] of recentSubmissions) {
    if (timestamp <= now - DUPLICATE_WINDOW_MS) recentSubmissions.delete(key);
  }
}

function consultationRateLimit(req, res, next) {
  const now = Date.now();
  prune(now);
  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  const ipKey = String(req.ip || req.socket?.remoteAddress || 'unknown');
  const submissionKey = buildSubmissionKey(req, {
    phone: payload.phone || payload.telephone || payload.mobile || '',
    email: payload.email || payload.customerEmail || ''
  });
  const requestTimestamps = attempts.get(ipKey) || [];
  if (requestTimestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    res.set('Retry-After', String(Math.ceil(WINDOW_MS / 1000)));
    return res.status(429).json({ success: false, message: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.' });
  }
  if (recentSubmissions.has(submissionKey)) {
    res.set('Retry-After', String(Math.ceil(DUPLICATE_WINDOW_MS / 1000)));
    return res.status(429).json({ success: false, message: 'Yêu cầu vừa được gửi. Vui lòng chờ Shome Luxury liên hệ.' });
  }
  requestTimestamps.push(now);
  attempts.set(ipKey, requestTimestamps);
  req.consultationSubmissionKey = submissionKey;
  req.completeConsultationRateLimit = () => recentSubmissions.set(submissionKey, Date.now());
  next();
}

module.exports = { consultationRateLimit };
