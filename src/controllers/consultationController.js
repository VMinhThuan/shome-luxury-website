const {
  SUCCESS_MESSAGE,
  getPublicSiteUrl,
  normalizeConsultationPayload,
  sendConsultationEmail,
  validateConsultationPayload
} = require('../services/consultationEmailService');

async function submit(req, res) {
  const input = req.body && typeof req.body === 'object' ? req.body : {};
  const honeypot = String(input.website || input.honeypot || '').trim();
  if (honeypot) {
    return res.status(400).json({ success: false, message: 'Không thể xử lý yêu cầu này.' });
  }

  const payload = normalizeConsultationPayload(input);
  const errors = validateConsultationPayload(payload);
  if (Object.keys(errors).length) {
    return res.status(400).json({ success: false, message: Object.values(errors)[0], errors });
  }

  try {
    await sendConsultationEmail(payload, { siteUrl: getPublicSiteUrl() });
    req.completeConsultationRateLimit?.();
    return res.json({ success: true, message: SUCCESS_MESSAGE });
  } catch (error) {
    if (error.code === 'SMTP_NOT_CONFIGURED') {
      console.error('[consultation-email] SMTP is not configured.');
    } else {
      console.error('[consultation-email] SMTP send failed:', error.message);
    }
    return res.status(503).json({ success: false, message: 'Hệ thống đang bận, vui lòng thử lại sau ít phút.' });
  }
}

module.exports = { submit };
