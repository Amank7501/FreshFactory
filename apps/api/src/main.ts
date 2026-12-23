import { loadEnv } from './config/load-env.js';
import { createApp } from './create-app.js';

const env = loadEnv();
const app = await createApp(env);
await app.listen(env.PORT);
