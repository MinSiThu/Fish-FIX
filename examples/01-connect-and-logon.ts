/**
 * 01 — Connect and log on
 * ========================
 * The smallest useful FIX program: open a session, prove it is alive, close it.
 *
 * What you will learn
 *   - createClient() builds a Session on top of a TCP (or TLS) connection.
 *   - logon() connects, sends Logon (35=A) and resolves when the broker answers.
 *   - The session moves through states: connected → logon-sent → logged-on → ...
 *   - logout() sends Logout (35=5), waits for the reply and closes the socket.
 *
 * Run
 *   npm run example examples/01-connect-and-logon.ts
 *
 * Expected output (abridged)
 *   state → connected
 *   state → logon-sent
 *   state → logged-on
 *   Logged on. Broker heartbeat interval: 30s
 *   ...
 *   state → disconnected
 */
import { createClient, Tag } from '../src/index.js';
import { loadConfig, sleep } from './_shared.js';

const session = createClient(
  loadConfig({
    // Ask the broker to start both sides' sequence numbers again from 1.
    // Convenient for sandboxes; production sessions usually keep counting (see example 06).
    resetSeqNumOnLogon: true,
  }),
);

// Every state change is an event, which makes the session lifecycle easy to follow.
session.on('stateChange', (state) => console.log(`state → ${state}`));

// Always listen for 'error'. Node throws if an 'error' event has no listener.
session.on('error', (err) => console.error('session error:', err.message));

try {
  // logon() returns the broker's Logon message, so you can read what it agreed to.
  const reply = await session.logon();
  console.log(`Logged on. Broker heartbeat interval: ${reply.get(Tag.HeartBtInt)}s`);

  // While logged on, the session sends Heartbeats and answers TestRequests for you.
  console.log('Holding the session open for 3 seconds...');
  await sleep(3_000);
} catch (err) {
  // A wrong CompID, a closed port or a broker-side reject all end up here.
  console.error('Could not log on:', (err as Error).message);
  process.exitCode = 1;
} finally {
  await session.logout('example finished');
}
