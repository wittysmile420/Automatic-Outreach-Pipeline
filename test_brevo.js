import { sendBatch } from './services/brevo.js';
import 'dotenv/config';

const cfg = {
  apiKey: process.env.BREVO_API_KEY,
  senderEmail: process.env.SENDER_EMAIL,
  senderName: process.env.SENDER_NAME,
};

async function runTest() {
  console.log('--- TESTING BREVO (STAGE 4) ---');
  
  if (!cfg.apiKey || !cfg.senderEmail) {
    console.log('❌ Missing BREVO_API_KEY or SENDER_EMAIL in .env');
    return;
  }

  // Use a dummy email. If Brevo is working, it should successfully accept the API payload.
  const mockContacts = [
    {
      name: 'Test User',
      firstName: 'Test',
      company: 'TestCompany',
      email: 'test@example.com',
      verified: true
    }
  ];

  console.log('1. Attempting to send test email via Brevo...');
  try {
    const { sent, failed } = await sendBatch(mockContacts, cfg, 0);
    
    if (sent.length > 0) {
      console.log('✅ Stage 4 Success: Email payload accepted by Brevo.');
    } else if (failed.length > 0) {
      console.log('❌ Stage 4 Failed with reason:', failed[0].error);
    }
  } catch(e) {
    console.log('❌ Exception during Brevo execution:', e.message);
  }
}

runTest();
