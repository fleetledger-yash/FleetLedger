import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

const app = express();
const port = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');

function cleanEnvValue(value) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  return trimmed || undefined;
}

const PUBLIC_FIREBASE_KEYS = [
  ['VITE_FIREBASE_API_KEY', 'FIREBASE_API_KEY'],
  ['VITE_FIREBASE_AUTH_DOMAIN', 'FIREBASE_AUTH_DOMAIN'],
  ['VITE_FIREBASE_PROJECT_ID', 'FIREBASE_PROJECT_ID'],
  ['VITE_FIREBASE_STORAGE_BUCKET', 'FIREBASE_STORAGE_BUCKET'],
  ['VITE_FIREBASE_MESSAGING_SENDER_ID', 'FIREBASE_MESSAGING_SENDER_ID'],
  ['VITE_FIREBASE_APP_ID', 'FIREBASE_APP_ID'],
  ['VITE_FIREBASE_MEASUREMENT_ID', 'FIREBASE_MEASUREMENT_ID'],
  ['VITE_FIREBASE_DATABASE_ID', 'FIREBASE_DATABASE_ID'],
  ['VITE_FIREBASE_FUNCTIONS_REGION', 'FIREBASE_FUNCTIONS_REGION'],
];

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.get('/env-config.js', (_req, res) => {
  const publicEnv = {};
  for (const [viteKey, fallbackKey] of PUBLIC_FIREBASE_KEYS) {
    const val = cleanEnvValue(process.env[viteKey] ?? process.env[fallbackKey]);
    if (val) {
      publicEnv[viteKey] = val;
    }
  }
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.status(200).send(`window.__APP_ENV__ = ${JSON.stringify(publicEnv)};`);
});

app.use(express.static(distDir));

app.get('*', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

app.listen(port, '0.0.0.0', () => {
  console.log(`Server listening on 0.0.0.0:${port}`);
});
