import { loadEnv } from './config/load-env.js';
import { createApp } from './create-app.js';
import { JobsService } from './jobs/jobs.service.js';
import { MaintenanceService } from './jobs/maintenance.service.js';

const env = loadEnv();
const app = await createApp(env);
await app.listen(env.PORT);
const maintenance = app.get(MaintenanceService);
void app.get(JobsService).start(() => maintenance.run());
