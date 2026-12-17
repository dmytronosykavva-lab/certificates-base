import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

function findProjectRoot(startDir: string): string {
  let dir = startDir;
  for (let i = 0; i < 6; i++) {
    const pkgPath = path.join(dir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = findProjectRoot(currentDir);

// Load root .env first, then optional server/.env override
const rootEnvPath = path.join(PROJECT_ROOT, '.env');
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}
const serverEnvPath = path.join(PROJECT_ROOT, 'server', '.env');
if (fs.existsSync(serverEnvPath)) {
  dotenv.config({ path: serverEnvPath, override: true });
}

const nodeEnv = process.env.NODE_ENV === 'production' ? 'production' : 'development';
const isProduction = nodeEnv === 'production';

const PLACEHOLDER_SECRET = 'replace-with-at-least-64-hex-characters-random-secret';
const rawSessionSecret = (process.env.SESSION_SECRET || '').trim();

let sessionSecret = rawSessionSecret;
if (
  !sessionSecret ||
  sessionSecret.length < 32 ||
  sessionSecret === PLACEHOLDER_SECRET
) {
  if (isProduction) {
    throw new Error(
      'CRITICAL SECURITY ERROR: SESSION_SECRET must be set to a random string of at least 32 characters in production.'
    );
  }
  sessionSecret = crypto.randomBytes(32).toString('hex');
  console.warn(
    '[security] SESSION_SECRET is missing or weak; generated an ephemeral development secret for this process.'
  );
}

const parsePort = (value: string | undefined, fallback: number): number => {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 && num < 65536 ? num : fallback;
};

const resolvePathFromRoot = (envValue: string | undefined, defaultRelative: string): string => {
  const target = (envValue || '').trim() || defaultRelative;
  return path.isAbsolute(target) ? target : path.resolve(PROJECT_ROOT, target);
};

const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

export const config = {
  host: (process.env.HOST || '').trim() || (isProduction ? '0.0.0.0' : '127.0.0.1'),
  port: parsePort(process.env.PORT, 3001),
  nodeEnv,
  isProduction,
  sessionSecret,
  corsOrigins,
  dbPath: resolvePathFromRoot(process.env.DB_PATH, 'server/data/registry.db'),
  uploadsDir: resolvePathFromRoot(process.env.UPLOADS_DIR, 'server/uploads'),
  distDir: path.resolve(PROJECT_ROOT, 'dist'),
  trustProxy: process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1',
} as const;
