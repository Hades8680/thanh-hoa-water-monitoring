import { spawn, spawnSync } from 'child_process';

function sanitizeDbUrl(raw, { unpoolNeon = false, acceptInvalidCerts = false } = {}) {
  if (!raw || !raw.trim()) {
    throw new Error('DATABASE_URL environment variable is empty or missing.');
  }
  let clean = raw.trim().replace(/^['"]|['"]$/g, '');
  const match = clean.match(/postgres(?:ql)?:\/\/[^\s'"]+/);
  if (match) clean = match[0];

  const u = new URL(clean);
  // Prisma 6 fails with P1001 if channel_binding=require is present
  u.searchParams.delete('channel_binding');

  if (unpoolNeon && u.hostname.includes('-pooler.') && u.hostname.endsWith('.neon.tech')) {
    u.hostname = u.hostname.replace('-pooler.', '.');
    u.searchParams.delete('pgbouncer');
  } else if (u.hostname.includes('-pooler.') && u.hostname.endsWith('.neon.tech')) {
    if (!u.searchParams.has('pgbouncer')) {
      u.searchParams.set('pgbouncer', 'true');
    }
  }

  if (u.hostname.endsWith('.neon.tech') && !u.searchParams.has('sslmode')) {
    u.searchParams.set('sslmode', 'require');
  }
  if (acceptInvalidCerts) {
    u.searchParams.set('sslaccept', 'accept_invalid_certs');
  }
  if (!u.searchParams.has('connect_timeout')) {
    u.searchParams.set('connect_timeout', '30');
  }
  return u.toString();
}

function maskUrl(urlStr) {
  const u = new URL(urlStr);
  return `${u.protocol}//${u.username}:***@${u.host}${u.pathname}${u.search}`;
}

function stripPrismaOnlyParams(urlStr) {
  const u = new URL(urlStr);
  u.searchParams.delete('pgbouncer');
  u.searchParams.delete('sslaccept');
  u.searchParams.delete('schema');
  return u.toString();
}

function runDiagnostics(urlStr) {
  const u = new URL(urlStr);
  const host = u.hostname;

  const getent = spawnSync('getent', ['ahosts', host], { encoding: 'utf8' });
  if (getent.status === 0) {
    const lines = getent.stdout
      .trim()
      .split('\n')
      .filter((l) => l.includes('STREAM'))
      .map((l) => l.split(/\s+/)[0]);
    console.log(`[diag] glibc getent order for ${host}: ${lines.join(', ')}`);
  }

  const psqlUrl = stripPrismaOnlyParams(urlStr);
  const psql = spawnSync('psql', [psqlUrl, '-c', 'SELECT current_database(), version();'], {
    encoding: 'utf8',
    env: { ...process.env, PGCONNECT_TIMEOUT: '15' },
  });
  if (psql.status === 0) {
    console.log(`[diag] psql connect OK:\n${psql.stdout.trim()}`);
    return true;
  }
  console.error(
    `[diag] psql FAILED (exit=${psql.status}): ${(psql.stderr || psql.stdout || '').trim()}`,
  );
  return false;
}

function pushSchemaViaPsqlFallback(urlStr) {
  const psqlUrl = stripPrismaOnlyParams(urlStr);
  const checkTable = spawnSync(
    'psql',
    [psqlUrl, '-tAc', "SELECT to_regclass('public.\"User\"') IS NOT NULL;"],
    { encoding: 'utf8', env: { ...process.env, PGCONNECT_TIMEOUT: '15' } },
  );
  if (checkTable.status === 0 && checkTable.stdout.trim() === 't') {
    console.log('[entrypoint] Schema already exists in PostgreSQL (verified via psql).');
    return true;
  }

  console.log('[entrypoint] Generating SQL DDL offline via prisma migrate diff...');
  const diff = spawnSync(
    'pnpm',
    [
      '--filter',
      '@water/api',
      'exec',
      'prisma',
      'migrate',
      'diff',
      '--from-empty',
      '--to-schema-datamodel',
      'prisma/schema.prisma',
      '--script',
    ],
    { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
  );
  if (diff.status !== 0 || !diff.stdout.includes('CREATE TABLE')) {
    console.error('[entrypoint] Failed to generate DDL script:', diff.stderr);
    return false;
  }

  console.log('[entrypoint] Applying initial schema via psql...');
  const apply = spawnSync('psql', [psqlUrl, '-v', 'ON_ERROR_STOP=1'], {
    input: diff.stdout,
    stdio: ['pipe', 'inherit', 'inherit'],
    env: { ...process.env, PGCONNECT_TIMEOUT: '30' },
  });
  return apply.status === 0;
}

function runPrismaPush(candidateUrl) {
  const env = {
    ...process.env,
    DATABASE_URL: candidateUrl,
    SSL_CERT_FILE: process.env.SSL_CERT_FILE || '/etc/ssl/certs/ca-certificates.crt',
    SSL_CERT_DIR: process.env.SSL_CERT_DIR || '/etc/ssl/certs',
  };
  const res = spawnSync(
    'pnpm',
    ['--filter', '@water/api', 'exec', 'prisma', 'db', 'push', '--skip-generate'],
    { stdio: 'inherit', env },
  );
  return res.status === 0;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const rawUrl = process.env.DATABASE_URL;
  const candidates = [
    { label: 'direct+strict', url: sanitizeDbUrl(rawUrl, { unpoolNeon: true }) },
    { label: 'direct+accept_invalid_certs', url: sanitizeDbUrl(rawUrl, { unpoolNeon: true, acceptInvalidCerts: true }) },
    { label: 'pooler+strict', url: sanitizeDbUrl(rawUrl, { unpoolNeon: false }) },
    { label: 'pooler+accept_invalid_certs', url: sanitizeDbUrl(rawUrl, { unpoolNeon: false, acceptInvalidCerts: true }) },
  ];

  console.log(`[entrypoint] Primary DB endpoint: ${maskUrl(candidates[0].url)}`);
  const psqlOk = runDiagnostics(candidates[0].url);

  let activeUrl = candidates[0].url;
  let pushed = false;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (i > 0) {
      console.log(`[entrypoint] Trying strategy [${c.label}]: ${maskUrl(c.url)}`);
      await sleep(1500);
    }
    if (runPrismaPush(c.url)) {
      console.log(`[entrypoint] prisma db push SUCCEEDED using [${c.label}]!`);
      activeUrl = c.url;
      pushed = true;
      break;
    }
  }

  if (!pushed && psqlOk) {
    console.log('[entrypoint] Falling back to offline DDL + psql schema apply...');
    pushed = pushSchemaViaPsqlFallback(candidates[0].url);
  }

  if (!pushed) {
    console.error('[entrypoint] Failed to initialize database schema.');
    process.exit(1);
  }

  // Test PrismaClient connectivity before seed
  const probeClient = spawnSync(
    'node',
    [
      '-e',
      'const { PrismaClient } = require("./apps/api/node_modules/@prisma/client"); const p = new PrismaClient(); p.$queryRawUnsafe("SELECT 1").then(() => { console.log("[diag] PrismaClient query-engine OK"); process.exit(0); }).catch(e => { console.error("[diag] PrismaClient query-engine ERR:", e.code, e.message); process.exit(1); });',
    ],
    { stdio: 'inherit', env: { ...process.env, DATABASE_URL: activeUrl } },
  );
  if (probeClient.status !== 0) {
    console.error('[entrypoint] PrismaClient cannot reach DB — stopping.');
    process.exit(1);
  }

  // Idempotent seed (skips automatically if database already initialized)
  const seeded = spawnSync('pnpm', ['--filter', '@water/api', 'db:seed'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: activeUrl },
  });
  if (seeded.status !== 0) {
    console.error('[entrypoint] Database seed failed.');
    process.exit(1);
  }

  // Start NestJS + React SPA server
  console.log('[entrypoint] Starting NestJS API + React SPA server...');
  const child = spawn('node', ['apps/api/dist/main.js'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: activeUrl },
  });

  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => child.kill(sig));
  }
  child.on('exit', (code) => process.exit(code ?? 0));
}

main().catch((err) => {
  console.error('[entrypoint] Fatal error:', err);
  process.exit(1);
});
