import { spawn, spawnSync } from 'child_process';
import dns from 'dns/promises';
import net from 'net';
import tls from 'tls';

function sanitizeDbUrl(raw, { unpoolNeon = false, acceptInvalidCerts = false, includeEndpointOpt = false } = {}) {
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
  if (includeEndpointOpt && u.hostname.endsWith('.neon.tech')) {
    const epId = u.hostname.split('.')[0].replace(/-pooler$/, '');
    if (epId.startsWith('ep-')) {
      u.searchParams.set('options', `endpoint=${epId}`);
    }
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

function buildPgStartupPacket(user, database) {
  const body = Buffer.from(
    `user\0${user}\0database\0${database}\0\0`,
    'utf8',
  );
  const packet = Buffer.alloc(8 + body.length);
  packet.writeInt32BE(8 + body.length, 0);
  packet.writeInt32BE(196608, 4); // PostgreSQL protocol 3.0
  body.copy(packet, 8);
  return packet;
}

async function probePostgres(urlStr) {
  const u = new URL(urlStr);
  const host = u.hostname;
  const port = Number(u.port || 5432);
  const user = decodeURIComponent(u.username || 'postgres');
  const db = (u.pathname || '/neondb').replace(/^\//, '') || 'neondb';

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
            // Send PostgreSQL StartupMessage to see exact Neon wire response
            tlsSock.write(buildPgStartupPacket(user, db));
          },
        );
        tlsSock.once('data', (pgResp) => {
          const msgType = String.fromCharCode(pgResp[0]);
          if (msgType === 'R') {
            const authType = pgResp.length >= 9 ? pgResp.readInt32BE(5) : -1;
            console.log(`[probe] PG Startup OK -> AuthChallenge type=${authType} (user=${user}, db=${db})`);
          } else if (msgType === 'E') {
            const printable = pgResp.slice(5).toString('utf8').replace(/\0+/g, ' | ').trim();
            console.error(`[probe] PG Startup ERROR from Neon: ${printable}`);
          } else {
            console.log(`[probe] PG Startup reply type=${JSON.stringify(msgType)} len=${pgResp.length}`);
          }
          tlsSock.end();
          finish();
        });
        tlsSock.once('error', (err) => {
          console.error(`[probe] TLS error:`, err.code || err.message);
          sock.destroy();
          finish();
        });
        tlsSock.once('close', finish);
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

function runPrismaPush(candidateUrl, { debug = false } = {}) {
  const env = {
    ...process.env,
    DATABASE_URL: candidateUrl,
    SSL_CERT_FILE: process.env.SSL_CERT_FILE || '/etc/ssl/certs/ca-certificates.crt',
    SSL_CERT_DIR: process.env.SSL_CERT_DIR || '/etc/ssl/certs',
  };
  if (debug) {
    env.RUST_LOG = 'quaint=debug,sql_schema_connector=debug';
    env.DEBUG = 'prisma:schema-engine:stderr';
  }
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
    { label: 'direct+endpoint_opt', url: sanitizeDbUrl(rawUrl, { unpoolNeon: true, acceptInvalidCerts: true, includeEndpointOpt: true }) },
    { label: 'pooler+accept_invalid_certs', url: sanitizeDbUrl(rawUrl, { unpoolNeon: false, acceptInvalidCerts: true }) },
  ];

  console.log(`[entrypoint] Primary DB endpoint: ${maskUrl(candidates[0].url)}`);
  await probePostgres(candidates[0].url);

  let activeUrl = candidates[0].url;
  let pushed = false;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (i > 0) {
      console.log(`[entrypoint] Trying strategy [${c.label}]: ${maskUrl(c.url)}`);
      await sleep(2000);
    }
    const ok = runPrismaPush(c.url, { debug: i === candidates.length - 1 });
    if (ok) {
      console.log(`[entrypoint] prisma db push SUCCEEDED using [${c.label}]!`);
      activeUrl = c.url;
      pushed = true;
      break;
    }
  }

  if (!pushed) {
    console.error('[entrypoint] Failed to push Prisma schema across all strategies.');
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
