try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch { /* no .env file: use defaults */ }

const env = process.env;
const production = env.NODE_ENV === 'production';
const hosted = Boolean(env.VERCEL); // many short-lived copies instead of one long-running server
const flag = (name, fallback) => (env[name] ? env[name] === 'true' : fallback);

export const config = {
  production,
  hosted,
  // In development PORT belongs to the website, which expects the API on 4000.
  port: process.argv.includes('--dev') ? 4000 : Number(env.PORT || 4000),
  // Outside production the demo sign-in is open, so only this computer may connect.
  host: env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
  databaseUrl: env.DATABASE_URL || '',
  timeZone: env.CLINIC_TZ || 'Asia/Kolkata',
  // One-click sample accounts, admin included, must never reach the public site.
  demo: !hosted && flag('DEMO_MODE', !production),
  testPayments: flag('TEST_PAYMENTS', !production),
  gmailUser: (env.GMAIL_USER || '').trim(),
  gmailAppPassword: (env.GMAIL_APP_PASSWORD || '').replace(/\s/g, ''),
  trustProxy: Number(env.TRUST_PROXY || (hosted ? 1 : 0)),
  adminEmail: (env.ADMIN_EMAIL || '').trim().toLowerCase(),
  cronSecret: env.CRON_SECRET || '',
};
