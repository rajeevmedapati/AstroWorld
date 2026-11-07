import dotenv from 'dotenv';
dotenv.config({ path: 'backend/.env' });

import { productionConsultationService } from '../src/ai/routes/aiRouter.ts';

const profile = {
  name: 'Rajiv',
  year: 2004,
  month: 11,
  day: 23,
  hour: 14,
  minute: 30,
  second: 0,
  latitude: 17.385,
  longitude: 78.4867,
  timezone: 'Asia/Kolkata',
  gender: 'male',
};

async function test() {
  console.log('Testing timing query on productionConsultationService.consult...');
  const t0 = Date.now();
  const res = await productionConsultationService.consult({
    conversationId: 'conv_timing_123',
    userMessage: 'When will I get my next job or placement offer?',
    birthProfile: profile,
    authenticatedUser: {
      userId: 'test_user_rajiv',
      role: 'user',
      ipAddress: '127.0.0.1'
    }
  });

  console.log(`\nCompleted in ${Date.now() - t0}ms`);
  console.log('Model Used:', res.executionMetadata.modelUsed);
  console.log('Execution Mode:', res.executionMetadata.executionMode);
  console.log('Visualizations:', res.userResponse.visualizations ? Object.keys(res.userResponse.visualizations) : 'none');
  console.log('Agent Council:', Boolean(res.userResponse.agentCouncil));
  console.log('\n--- TEXT PREVIEW (first 800 chars) ---\n');
  console.log(res.userResponse.text.slice(0, 800));
}

test().catch(console.error);
