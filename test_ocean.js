import { fetchLookalikes } from './services/ocean.js';
import 'dotenv/config';

const KEY = process.env.OCEAN_IO_API_KEY;

async function runTest() {
  console.log('--- TESTING OCEAN.IO (STAGE 1) ---');
  
  if (!KEY) {
    console.log('❌ Missing OCEAN_IO_API_KEY in .env');
    return;
  }

  const testDomain = 'stripe.com';
  console.log(`1. Fetching lookalike domains for: ${testDomain}`);
  
  try {
    const domains = await fetchLookalikes(testDomain, KEY);
    
    if (domains.length > 0) {
      console.log(`✅ Stage 1 Success: Found ${domains.length} lookalike domains`);
      console.log('Sample domains:', domains.slice(0, 3));
    } else {
      console.log('❌ Stage 1 returned 0 domains. Check if your API key has available credits or if the domain is valid.');
    }
  } catch(e) {
    console.log('❌ Exception during Ocean.io execution:', e.message);
  }
}

runTest();
