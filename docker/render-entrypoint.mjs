import { spawn, spawnSync } from 'child_process';

function sanitizeDbUrl(raw, { unpoolNeon = false } = {}) {
  if (!raw || !raw.trim()) {
    throw new Error('DATABASE_URL environment variable is empty or missing.');
  }
  let clean = raw.trim().replace(/^['"]|['"]$/g, '');
  const match = clean.match(/postgres(?:ql)?:\/\/[^\s'"]+/);
  if (match) clean = match[0];

  const u = new URL(clean);
  // Prisma 6 on Alpine/musl fails with P1001 if channel_binding=require is present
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
  if (!u.searchParams.has('connect_timeout')) {
    u.searchParams.set('connect_timeout', '30');
  }
  return u.toString();
}

function maskUrl(urlStr) {
  const u = new URL(urlStr);
  return `${u.protocol}//${u.username}:***@${u.host}${u.pathname}${u.search}`;
}

function runSync(cmd, args, env) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', env });
  return res.status === 0;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const rawUrl = process.env.DATABASE_URL;
  const directUrl = sanitizeDbUrl(rawUrl, { unpoolNeon: true });
  const fallbackUrl = sanitizeDbUrl(rawUrl, { unpoolNeon: false });

  let activeUrl = directUrl;
  console.log(`[entrypoint] Using DB endpoint: ${maskUrl(activeUrl)}`);

  // Push Prisma schema with retry (handles Neon serverless cold-start wakeup)
  let pushed = false;
  const attempts = [directUrl, directUrl, fallbackUrl];
  for (let i = 0; i < attempts.length; i++) {
    const candidate = attempts[i];
    if (i > 0) {
      console.log(`[entrypoint] Retrying prisma db push (attempt ${i + 1}/${attempts.length}) via ${maskUrl(candidate)}...`);
      await sleep(4000);
    }
    const ok = runSync(
      'pnpm',
      ['--filter', '@water/api', 'exec', 'prisma', 'db', 'push', '--skip-generate'],
      { ...process.env, DATABASE_URL: candidate },
    );
    if (ok) {
      activeUrl = candidate;
      pushed = true;
      break;
    }
  }

  if (!pushed) {
    console.error('[entrypoint] Failed to push Prisma schema after 3 attempts.');
    process.exit(1);
  }

  // Idempotent seed (skips automatically if database already initialized)
  const seeded = runSync('pnpm', ['--filter', '@water/api', 'db:seed'], {
    ...process.env,
    DATABASE_URL: activeUrl,
  });
  if (!seeded) {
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
