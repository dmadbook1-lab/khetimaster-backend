import cron from 'node-cron';

import { ranToday, updateSchemes } from '../services/schemeUpdater.js';

const run = () =>
  updateSchemes()
    .then((r) => console.log('Scheme update done:', r))
    .catch((error) => console.error('Scheme update failed:', error.message));

// Every night (India), and after startup if today's update is missing.
export function startSchemeUpdateJob() {
  cron.schedule('0 2 * * *', run, { timezone: 'Asia/Kolkata' });
  setTimeout(async () => {
    if (!(await ranToday().catch(() => true))) run();
  }, 20000);
}
