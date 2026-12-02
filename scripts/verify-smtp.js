require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env.local') });
require('dotenv').config();

const { verifySmtpConnection } = require('../src/services/consultationEmailService');

verifySmtpConnection()
  .then(() => {
    console.log('SMTP connection verified successfully.');
  })
  .catch(error => {
    console.error(`SMTP verification failed: ${error.code === 'SMTP_NOT_CONFIGURED' ? 'missing SMTP configuration' : error.message}`);
    process.exitCode = 1;
  });
