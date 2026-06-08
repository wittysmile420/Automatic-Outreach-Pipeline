import { fetchDecisionMakers, resolveEmailFromLinkedIn } from './services/prospeo.js';
import { loadConfig } from './config.js';
import { initLimiter, initConcurrency } from './utils/limiter.js';

async function testProspeo() {
  console.log('--- TESTING PROSPEO STAGE 2 & 3 ---');
  
  // 1. Init limiters just like the pipeline does
  const cfg = loadConfig();
  initLimiter(cfg);
  initConcurrency(cfg.CONCURRENCY_LIMIT);
  
  const testDomain = 'razorpay.com';
  console.log(`\n1. Fetching decision makers for: ${testDomain}`);
  
  try {
    const makers = await fetchDecisionMakers(testDomain, cfg.PROSPEO_API_KEY);
    console.log(`✅ Stage 2 Success: Found ${makers.length} C-suite/VP contacts`);
    
    if (makers.length > 0) {
      console.log('Sample contact:', makers[0].name, '-', makers[0].title);
      
      const linkedin = makers.find(m => m.linkedinUrl)?.linkedinUrl;
      if (linkedin) {
        console.log(`\n2. Resolving email for LinkedIn: ${linkedin}`);
        const result = await resolveEmailFromLinkedIn(linkedin, cfg.PROSPEO_API_KEY);
        console.log(`✅ Stage 3 Success:`, result);
      } else {
        console.log('No LinkedIn URLs found to test Stage 3.');
      }
    }
  } catch (err) {
    console.error('❌ Prospeo Test Failed:', err.message);
    if (err.response?.data) console.error(err.response.data);
  }
}

testProspeo();
