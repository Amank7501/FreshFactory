import { existsSync } from 'node:fs';
import { parseEnv, type Env } from './config/env.js';
import { createApp } from './create-app.js';

if (existsSync('.env')) process.loadEnvFile('.env');

function loadEnv(): Env {
  try {
    return parseEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

const env = loadEnv();
const app = await createApp(env);
await app.listen(env.PORT);
