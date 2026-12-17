import { spawn, spawnSync } from 'child_process';
import dns from 'dns/promises';
import net from 'net';
import tls from 'tls';

function sanitizeDbUrl(raw, { unpoolNeon = false } = {}) {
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
  if (!u.searchParams.has('connect_timeout')) {
    u.searchParams.set('connect_timeout', '30');
  }
  return u.toString();
}

function maskUrl(urlStr) {
  const u = new URL(urlStr);
  return `${u.protocol}//${u.username}:***@${u.host}${u.pathname}${u.search}`;
}

async function probePostgres(urlStr) {
  const u = new URL(urlStr);
  const host = u.hostname;
  const port = Number(u.port || 5432);
  try {
    const addrs = await dns.lookup(host, { all: true });
    console.log(
      `[probe] DNS ${host} -> ${addrs.map((a) => `${a.address}(v${a.family})`).join(', ')}`,
    );
  } catch (err) {
    console.error(`[probe] DNS lookup failed for ${host}:`, err.message);
    return;
  }

  await new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    const sock = net.connect({ host, port, family: 4, timeout: 8000 }, () => {
      // Send PostgreSQL SSLRequest message (8 bytes: length=8, code=80877103)
      const sslReq = Buffer.from([0x00, 0x00, 0x00, 0x08, 0x04, 0xd2, 0x16, 0x2f]);
      sock.write(sslReq);
    });
    sock.once('data', (chunk) => {
      const byte = chunk.toString('ascii');
      if (byte === 'S') {
        const tlsSock = tls.connect(
          { socket: sock, servername: host, rejectUnauthorized: true },
          () => {
            console.log(
              `[probe] TCPv4+TLS OK (${tlsSock.getProtocol()}, cipher=${tlsSock.getCipher()?.name})`,
            );
            tlsSock.end();
            finish();
          },
        );
        tlsSock.once('error', (err) => {
          console.error(`[probe] TLS handshake failed:`, err.code || err.message);
          sock.destroy();
          finish();
        });
      } else {
        console.log(`[probe] TCPv4 connected, SSLRequest reply=${JSON.stringify(byte)}`);
        sock.end();
        finish();
      }
    });
    sock.once('timeout', () => {
      console.error(`[probe] TCPv4 timeout to ${host}:${port}`);
      sock.destroy();
      finish();
    });
    sock.once('error', (err) => {
      console.error(`[probe] TCPv4 error to ${host}:${port}:`, err.code || err.message);
      finish();
    });
    sock.once('close', finish);
  });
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
  await probePostgres(activeUrl);

  // Push Prisma schema with retry (handles Neon serverless cold-start wakeup)
  let pushed = false;
  const attempts = [directUrl, directUrl, fallbackUrl];
  for (let i = 0; i < attempts.length; i++) {
    const candidate = attempts[i];
    if (i > 0) {
      console.log(
        `[entrypoint] Retrying prisma db push (attempt ${i + 1}/${attempts.length}) via ${maskUrl(candidate)}...`,
      );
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
