import cron from 'node-cron';

import { syncPendingSoilTests } from '../controllers/soilTestController.js';
import { isConfigured } from '../services/ekosightService.js';

// Every minute: reports are ready 1-2 minutes after the device uploads data.
export function startSoilTestJob() {
  if (!isConfigured()) {
    console.log('Soil test job skipped (EKOSIGHT_BASE_URL / EKOSIGHT_API_KEY not set)');
    return;
  }
  console.log('Soil test report job scheduled every minute');
  let running = false;
  cron.schedule('* * * * *', async () => {
    if (running) return;
    running = true;
    try {
      const r = await syncPendingSoilTests();
      if (r.checked) console.log('Soil report sync:', r);
    } catch (error) {
      console.error('Soil report sync failed:', error.message);
    } finally {
      running = false;
    }
  });
}
