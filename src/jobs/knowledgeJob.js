import cron from 'node-cron';

import { prepareToday } from '../services/knowledgeService.js';

const run = () =>
  prepareToday()
    .then((r) => console.log('Knowledge content ready:', r))
    .catch((error) => console.error('Knowledge preparation failed:', error.message));

// Soon after midnight in India, and once after startup.
export function startKnowledgeJob() {
  cron.schedule('15 0 * * *', run, { timezone: 'Asia/Kolkata' });
  setTimeout(run, 5000);
}
