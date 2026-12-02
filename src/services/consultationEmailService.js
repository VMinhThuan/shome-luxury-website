const crypto = require('crypto');
const nodemailer = require('nodemailer');

const SUCCESS_MESSAGE = 'Cảm ơn Quý khách đã gửi yêu cầu tư vấn! Shome Luxury sẽ liên hệ với Quý khách trong thời gian sớm nhất.';
const DEFAULT_SITE_URL = 'https://shomeluxury.com';
const META_FIELDS = new Set(['source', 'formType', 'pageUrl', 'honeypot', 'website']);
const SENSITIVE_FIELDS = new Set(['password', 'pass', 'smtppass', 'token', 'authorization', 'cookie']);

let transporter;

function cleanText(value, maxLength = 2000) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLength);
}

function escapeHtml(value) {
  return cleanText(value).replace(/[&<>'"]/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;'
  }[character]));
}

function normalizePhone(value) {
  return cleanText(value, 40).replace(/[\s().-]/g, '');
}

function isValidPhone(value) {
  return /^(?:0|84|\+84)\d{9,10}$/.test(normalizePhone(value));
}

function isValidEmail(value) {
  if (!cleanText(value, 254)) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(cleanText(value, 254));
}

function getFirstValue(body, keys) {
  for (const key of keys) {
    if (body[key] !== undefined && body[key] !== null && cleanText(body[key])) return cleanText(body[key]);
  }
  return '';
}

function stringifyField(value) {
  if (Array.isArray(value)) return value.map(item => cleanText(item, 1000)).filter(Boolean).join(', ');
  if (value && typeof value === 'object') {
    try { return cleanText(JSON.stringify(value), 2000); } catch { return ''; }
  }
  return cleanText(value, 2000);
}

function normalizeConsultationPayload(body = {}) {
  const input = body && typeof body === 'object' ? body : {};
  const name = getFirstValue(input, ['fullname', 'fullName', 'name']);
  const phone = getFirstValue(input, ['phone', 'telephone', 'mobile']);
  const email = getFirstValue(input, ['email', 'customerEmail']);
  const service = getFirstValue(input, ['service', 'serviceType', 'interest']);
  const message = getFirstValue(input, ['message', 'note', 'notes', 'description', 'demand']);
  const fields = {};

  Object.entries(input).forEach(([key, value]) => {
    const normalizedKey = cleanText(key, 120);
    if (!normalizedKey || META_FIELDS.has(normalizedKey) || SENSITIVE_FIELDS.has(normalizedKey.toLowerCase())) return;
    const fieldValue = stringifyField(value);
    if (fieldValue) fields[normalizedKey] = fieldValue;
  });

  return {
    name,
    phone,
    email,
    service,
    message,
    source: cleanText(input.source || 'Website', 120) || 'Website',
    formType: cleanText(input.formType || 'consultation', 120) || 'consultation',
    pageUrl: cleanText(input.pageUrl || '', 1000),
    fields
  };
}

function validateConsultationPayload(payload) {
  const errors = {};
  if (!payload.name) errors.name = 'Vui lòng nhập họ và tên.';
  if (!payload.phone) errors.phone = 'Vui lòng nhập số điện thoại.';
  else if (!isValidPhone(payload.phone)) errors.phone = 'Số điện thoại không hợp lệ.';
  if (payload.email && !isValidEmail(payload.email)) errors.email = 'Email không hợp lệ.';
  return errors;
}

function getSmtpConfig() {
  const port = Number(process.env.SMTP_PORT || 465);
  return {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number.isFinite(port) ? port : 465,
    secure: String(process.env.SMTP_SECURE || 'true').toLowerCase() === 'true',
    user: cleanText(process.env.SMTP_USER, 254),
    pass: String(process.env.SMTP_PASS || ''),
    to: cleanText(process.env.SMTP_TO || process.env.SMTP_USER, 254),
    fromName: cleanText(process.env.SMTP_FROM_NAME || 'Shome Luxury', 120)
  };
}

function getTransporter() {
  const config = getSmtpConfig();
  if (!config.user || !config.pass || !config.to) {
    const error = new Error('SMTP chưa được cấu hình đầy đủ.');
    error.code = 'SMTP_NOT_CONFIGURED';
    throw error;
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      auth: { user: config.user, pass: config.pass }
    });
  }
  return { transporter, config };
}

function formatVietnameseDate(date = new Date()) {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'full',
    timeStyle: 'long'
  }).format(date);
}

function labelForField(key) {
  const labels = {
    fullname: 'Họ và tên',
    fullName: 'Họ và tên',
    name: 'Họ và tên',
    phone: 'Số điện thoại',
    email: 'Email',
    service: 'Dịch vụ quan tâm',
    message: 'Ghi chú và nhu cầu tư vấn'
  };
  return labels[key] || key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, character => character.toUpperCase());
}

function renderRows(payload) {
  const rows = Object.entries(payload.fields)
    .filter(([key]) => !['fullname', 'fullName', 'name', 'phone', 'email', 'service', 'message'].includes(key));
  const allRows = [
    ['Họ và tên', payload.name],
    ['Số điện thoại', payload.phone],
    ...(payload.email ? [['Email', payload.email]] : []),
    ['Dịch vụ quan tâm', payload.service || 'Chưa cung cấp'],
    ['Ghi chú và nhu cầu tư vấn', payload.message || 'Không có'],
    ...rows.map(([key, value]) => [labelForField(key), value])
  ];
  return allRows.map(([label, value]) => `<tr><td style="width:34%;padding:12px 14px;border-bottom:1px solid #eee8dc;color:#75694f;font-size:13px;font-weight:700;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:12px 14px;border-bottom:1px solid #eee8dc;color:#25211b;font-size:14px;line-height:1.55;white-space:pre-wrap;word-break:break-word;vertical-align:top;">${escapeHtml(value)}</td></tr>`).join('');
}

function renderConsultationEmail(payload, { siteUrl = DEFAULT_SITE_URL, submittedAt = new Date() } = {}) {
  const safeSiteUrl = String(siteUrl || DEFAULT_SITE_URL).replace(/\/+$/, '');
  const logoUrl = `${safeSiteUrl}/images/shome-logo.png`;
  const phoneLink = normalizePhone(payload.phone);
  const formattedDate = formatVietnameseDate(submittedAt);
  const pageUrl = payload.pageUrl || safeSiteUrl;
  const metadataRows = [
    ['Nguồn đăng ký', payload.source],
    ['URL trang gửi form', pageUrl],
    ['Thời gian gửi', `${formattedDate} (Asia/Ho_Chi_Minh)`]
  ];
  const metadataHtml = metadataRows.map(([label, value]) => `<tr><td style="padding:7px 0;color:#b9aa88;font-size:12px;font-weight:700;">${escapeHtml(label)}</td><td style="padding:7px 0;color:#fff;font-size:12px;word-break:break-word;">${escapeHtml(value)}</td></tr>`).join('');
  const callButton = phoneLink ? `<a href="tel:${escapeHtml(phoneLink)}" style="display:inline-block;padding:13px 22px;border-radius:4px;background:#d2a044;color:#17130e;font-size:14px;font-weight:700;text-decoration:none;">Gọi ngay cho khách hàng</a>` : '';
  const subjectName = cleanText(payload.name, 120).replace(/[\r\n]+/g, ' ') || 'Khách hàng';
  const plainRows = [
    `Họ và tên: ${payload.name}`,
    `Số điện thoại: ${payload.phone}`,
    ...(payload.email ? [`Email: ${payload.email}`] : []),
    `Dịch vụ quan tâm: ${payload.service || 'Chưa cung cấp'}`,
    `Ghi chú và nhu cầu tư vấn: ${payload.message || 'Không có'}`,
    ...Object.entries(payload.fields)
      .filter(([key]) => !['fullname', 'fullName', 'name', 'phone', 'email', 'service', 'message'].includes(key))
      .map(([key, value]) => `${labelForField(key)}: ${value}`),
    `Nguồn đăng ký: ${payload.source}`,
    `URL trang gửi form: ${pageUrl}`,
    `Thời gian gửi: ${formattedDate} (Asia/Ho_Chi_Minh)`
  ];
  const text = [
    'SHOME LUXURY',
    'THÔNG TIN KHÁCH HÀNG ĐĂNG KÝ TƯ VẤN',
    '',
    ...plainRows,
    '',
    phoneLink ? `Gọi ngay cho khách hàng: tel:${phoneLink}` : '',
    'Shome Luxury - Kiến tạo không gian sống tinh tế.'
  ].filter(Boolean).join('\n');
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f3f0ea;font-family:Arial,Helvetica,sans-serif;color:#25211b;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3f0ea;"><tr><td align="center" style="padding:24px 12px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:680px;background:#fff;border:1px solid #e5dbc8;"><tr><td style="padding:26px 30px;background:#1d1b19;border-bottom:4px solid #d2a044;"><img src="${escapeHtml(logoUrl)}" width="180" alt="Shome Luxury" style="display:block;width:180px;height:auto;max-width:100%;"><div style="margin-top:14px;color:#d2a044;font-size:12px;font-weight:700;letter-spacing:2px;">SHOME LUXURY</div></td></tr><tr><td style="padding:30px;"><div style="color:#b18435;font-size:12px;font-weight:700;letter-spacing:1.5px;">YÊU CẦU TƯ VẤN MỚI</div><h1 style="margin:9px 0 22px;color:#1d1b19;font-size:24px;line-height:1.25;">THÔNG TIN KHÁCH HÀNG ĐĂNG KÝ TƯ VẤN</h1><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #e5dbc8;border-collapse:collapse;">${renderRows(payload)}</table><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:24px;background:#1d1b19;"><tr><td style="padding:18px 20px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${metadataHtml}</table></td></tr></table><div style="padding-top:24px;">${callButton}</div></td></tr><tr><td style="padding:18px 30px;background:#f8f6f1;border-top:1px solid #e5dbc8;color:#75694f;font-size:12px;line-height:1.6;">Shome Luxury<br>Kiến tạo không gian sống tinh tế, hiện đại và cá nhân hóa theo phong cách của bạn.</td></tr></table></td></tr></table></body></html>`;
  return { subject: `[SHOME LUXURY] Yêu cầu tư vấn mới - ${subjectName}`, html, text };
}

async function sendConsultationEmail(payload, options = {}) {
  const { transporter: mailTransporter, config } = getTransporter();
  const message = renderConsultationEmail(payload, options);
  return mailTransporter.sendMail({
    from: { name: config.fromName, address: config.user },
    to: config.to,
    ...(payload.email ? { replyTo: payload.email } : {}),
    subject: message.subject,
    text: message.text,
    html: message.html
  });
}

async function verifySmtpConnection() {
  const { transporter: mailTransporter } = getTransporter();
  return mailTransporter.verify();
}

function buildSubmissionKey(req, payload) {
  return crypto.createHash('sha256').update(`${req.ip}|${normalizePhone(payload.phone)}|${String(payload.email || '').toLowerCase()}`).digest('hex');
}

function getPublicSiteUrl() {
  return cleanText(process.env.PUBLIC_SITE_URL || DEFAULT_SITE_URL, 500).replace(/\/+$/, '') || DEFAULT_SITE_URL;
}

module.exports = {
  SUCCESS_MESSAGE,
  buildSubmissionKey,
  getPublicSiteUrl,
  isValidEmail,
  isValidPhone,
  normalizeConsultationPayload,
  renderConsultationEmail,
  sendConsultationEmail,
  validateConsultationPayload,
  verifySmtpConnection
};
