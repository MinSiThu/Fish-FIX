/**
 * Smoke tests: run every example as a real process against the local TestAcceptor and
 * check its output, so the examples cannot silently break as the library changes.
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it, type TestContext } from 'vitest';
import { TestAcceptor } from '../helpers/TestAcceptor.js';

const run = promisify(execFile);
const root = resolve(import.meta.dirname, '../..');
const tsx = join(root, 'node_modules/.bin/tsx');
const example = (name: string) => {
  const file = readdirSync(join(root, 'examples')).find((f) => f.startsWith(name));
  if (!file) throw new Error(`No example starting with ${name}`);
  return join(root, 'examples', file);
};

/**
 * Start an acceptor and an empty working directory (for logs/ and .fix-store/).
 * Cleanup is tied to the calling test, since the tests run concurrently.
 */
async function setup({ onTestFinished }: TestContext) {
  const acceptor = new TestAcceptor();
  const port = await acceptor.listen();
  const cwd = mkdtempSync(join(tmpdir(), 'fish-fix-example-'));
  onTestFinished(async () => {
    await acceptor.close();
    rmSync(cwd, { recursive: true, force: true });
  });
  const env = {
    ...process.env,
    FIX_HOST: '127.0.0.1',
    FIX_PORT: String(port),
    FIX_TLS: 'false',
    FIX_BEGIN_STRING: 'FIX.4.4',
    FIX_SENDER_COMP_ID: 'CLIENT',
    FIX_TARGET_COMP_ID: 'SERVER',
  };
  const exec = async (name: string, extraEnv: Record<string, string> = {}) => {
    const { stdout } = await run(tsx, [example(name)], {
      cwd,
      env: { ...env, ...extraEnv },
      timeout: 20_000,
    });
    return stdout;
  };
  return { acceptor, cwd, exec };
}

describe.concurrent('examples', () => {
  it('01 connects and logs on', async (ctx) => {
    const { exec } = await setup(ctx);
    const out = await exec('01');
    expect(out).toContain('state → logged-on');
    expect(out).toContain('Logged on. Broker heartbeat interval: 30s');
    expect(out).toContain('state → disconnected');
  });

  it('02 buys and sells', async (ctx) => {
    const { exec } = await setup(ctx);
    const out = await exec('02');
    expect(out.match(/→ sent/g)).toHaveLength(4);
    expect(out).toMatch(/Buy 100 MSFT @ 410\.00 → New/);
    expect(out).toMatch(/Sell 50 GOOGL @ 175\.50 → New/);
    expect(out).toMatch(/Buy 10 TSLA @ market → New/);
    expect(out).toMatch(/Sell 25 NVDA @ market → New/);
  });

  it('03 walks an order through status, amend and cancel', async (ctx) => {
    const { exec } = await setup(ctx);
    const out = await exec('03');
    expect(out).toMatch(/1\. New order\n.*→ New/);
    expect(out).toMatch(/2\. Status request\n.*→ OrderStatus/);
    expect(out).toMatch(/3\. Amend.*\n.*→ Replaced/);
    expect(out).toContain('Amend confirmed');
    expect(out).toMatch(/4\. Cancel\n.*→ Canceled/);
  });

  it('04 builds a blotter from concurrent orders', async (ctx) => {
    const { exec } = await setup(ctx);
    const out = await exec('04');
    expect(out).toContain('Sent with MsgSeqNums 2, 3, 4, 5, 6, 7, 8');
    for (const sym of ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN', 'META', 'JPM']) {
      expect(out).toContain(`'${sym}'`);
    }
    expect(out).toMatch(/TSLA: -120/);
  });

  it('05 writes a raw log and an annotated console view', async (ctx) => {
    const { exec, cwd } = await setup(ctx);
    const out = await exec('05');
    expect(out).toContain('35 MsgType                = D  (NewOrderSingle)');
    expect(out).toContain('10 CheckSum');
    const [logFile] = readdirSync(join(cwd, 'logs'));
    const lines = readFileSync(join(cwd, 'logs', logFile!), 'utf8')
      .trim()
      .split('\n');
    expect(lines.map((l) => l.split(' ')[1])).toEqual(['OUT', 'IN', 'OUT', 'IN', 'OUT', 'IN']);
    expect(lines[0]).toMatch(/8=FIX\.4\.4\|9=\d+\|35=A\|/);
  });

  it('06 continues sequence numbers across runs', async (ctx) => {
    const { exec } = await setup(ctx);
    const first = await exec('06');
    expect(first).toContain('starts at MsgSeqNum 1');
    expect(first).toContain('next outgoing MsgSeqNum 4');
    const second = await exec('06');
    expect(second).toContain('continuing from MsgSeqNum 4');
    expect(second).toContain('→ A seq 4');
    expect(second).toContain('next outgoing MsgSeqNum 7');
  });

  it('07 reconnects after a dropped connection and shuts down cleanly', async (ctx) => {
    const { exec, acceptor } = await setup(ctx);
    const running = exec('07', { EXAMPLE_DURATION_SEC: '4' });
    // Drop the connection once the first logon has happened.
    const dropped = (async () => {
      while (!acceptor.received.some((m) => m.msgType === 'A'))
        await new Promise((r) => setTimeout(r, 50));
      await new Promise((r) => setTimeout(r, 300));
      acceptor.dropConnections();
    })();
    const out = await running;
    await dropped;
    expect(out).toContain('Logged on.');
    expect(out).toContain('Connection lost.');
    expect(out).toContain('Reconnected.');
    expect(out).toContain('Shutting down (time limit reached)');
    expect(out).toContain('Bye.');
  });

  it('08 encodes and decodes offline', async (ctx) => {
    const { exec } = await setup(ctx);
    const out = await exec('08');
    expect(out).toContain('BodyLength (9) = 124');
    expect(out).toContain('Tampered copy rejected: CheckSum mismatch');
    expect(out.match(/parsed /g)).toHaveLength(4);
    expect(out).toContain("All symbols: [ 'AAPL', 'MSFT', 'GOOGL' ]");
  });

  it('09 fills an order against the fake broker', async (ctx) => {
    const { exec } = await setup(ctx);
    const out = await exec('09');
    expect(out.match(/fill: /g)).toHaveLength(3);
    expect(out).toContain('VWAP 639.9490');
    expect(out).toContain('OK: VWAP is within the limit price.');
  });
});
