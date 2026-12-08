/**
 * 07 — Automatic reconnect and graceful shutdown
 * ===============================================
 * Long-running FIX clients must survive dropped connections and exit cleanly.
 *
 * What you will learn
 *   - The 'logout' event fires once whenever a logged-on session ends. Its argument is
 *     the broker's Logout message, or undefined if the connection just dropped.
 *   - Reconnect with exponential backoff (1s, 2s, 4s ... up to 30s) plus random jitter,
 *     so many clients do not all reconnect at the same instant.
 *   - On Ctrl+C (SIGINT) or SIGTERM, send a proper Logout before exiting.
 *
 * Try it: start the example, then turn Wi-Fi off and on. You will see the session drop
 * and come back. It stops by itself after EXAMPLE_DURATION_SEC (default 20s).
 *
 * Run
 *   npm run example examples/07-reconnect-and-shutdown.ts
 */
import { createClient } from '../src/index.js';
import { loadConfig, sleep } from './_shared.js';

const runForMs = Number(process.env.EXAMPLE_DURATION_SEC ?? 20) * 1000;
const session = createClient(loadConfig({ resetSeqNumOnLogon: true, responseTimeoutMs: 5_000 }));
let stopping = false;

session.on('error', (err) => console.error('session error:', err.message));
session.on('stateChange', (state) => console.log(`state → ${state}`));

/** Keep trying to log on until it works or we are shutting down. */
async function connectWithRetry(isReconnect: boolean): Promise<void> {
  for (let attempt = 0; !stopping; attempt++) {
    try {
      await session.logon();
      const retries = attempt === 0 ? '' : ` after ${attempt} failed attempt(s)`;
      console.log(`${isReconnect ? 'Reconnected' : 'Logged on'}${retries}.`);
      return;
    } catch (err) {
      const backoff = Math.min(30_000, 1_000 * 2 ** attempt);
      const delay = backoff / 2 + Math.random() * (backoff / 2); // "equal jitter"
      console.log(
        `Logon failed (${(err as Error).message}); retrying in ${(delay / 1000).toFixed(1)}s`,
      );
      await sleep(delay);
    }
  }
}

session.on('logout', (brokerLogout) => {
  if (stopping) return;
  console.log(brokerLogout ? 'The broker logged us out.' : 'Connection lost.');
  // Wait a moment so the old socket finishes closing, then reconnect.
  void sleep(1_000).then(() => connectWithRetry(true));
});

async function shutdown(reason: string) {
  if (stopping) return;
  stopping = true;
  console.log(`\nShutting down (${reason})...`);
  await session.logout(reason); // sends Logout and waits for the broker's reply
  console.log('Bye.');
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await connectWithRetry(false);
setTimeout(() => void shutdown('time limit reached'), runForMs);
console.log(`Running for ${runForMs / 1000}s. Press Ctrl+C to stop earlier.`);
