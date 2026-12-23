import { existsSync } from 'node:fs';
import { parseEnv, type Env } from './env.js';

/** Reads .env when present and stops with a clear message if a setting is wrong. */
export function loadEnv(): Env {
  if (existsSync('.env')) process.loadEnvFile('.env');
  try {
    return parseEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
