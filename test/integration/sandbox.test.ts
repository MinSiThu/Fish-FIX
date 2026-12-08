/**
 * Live test against a real FIX counterparty (e.g. the fixsim.com sandbox).
 * Skipped unless FIX_INTEGRATION=1. Connection settings come from .env (see .env.example).
 *
 *   npm run test:integration
 */
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createClient,
  MsgType,
  OrdStatus,
  SessionState,
  Side,
  Tag,
  type Message as Msg,
  type Session,
} from '../../src/index.js';
import { placeOrder } from '../helpers/orders.js';

const enabled = process.env.FIX_INTEGRATION === '1';
if (enabled && existsSync('.env')) process.loadEnvFile('.env');

describe.skipIf(!enabled)('live counterparty', () => {
  let session: Session;
  const errors: Error[] = [];

  beforeAll(async () => {
    session = createClient({
      host: process.env.FIX_HOST!,
      port: Number(process.env.FIX_PORT),
      tls: process.env.FIX_TLS === 'true',
      beginString: process.env.FIX_BEGIN_STRING ?? 'FIX.4.4',
      senderCompID: process.env.FIX_SENDER_COMP_ID!,
      targetCompID: process.env.FIX_TARGET_COMP_ID!,
      heartbeatIntervalSec: 30,
      resetSeqNumOnLogon: true,
    });
    session.on('error', (e) => errors.push(e));
    let brokerLogout: Msg | undefined;
    session.on('logout', (m) => (brokerLogout = m));
    await session.logon();

    // Some sandboxes accept the Logon and then end the session at once (expired or
    // rate-limited credentials). Report that as one clear failure instead of many.
    await new Promise((r) => setTimeout(r, 1_500));
    if (session.state !== SessionState.LoggedOn) {
      const reason = brokerLogout?.get(Tag.Text);
      throw new Error(
        `The counterparty ended the session right after logon` +
          `${reason ? ` ("${reason}")` : ' without giving a reason'}. ` +
          'The sandbox session may have expired or hit a usage limit: get fresh details and update .env.',
      );
    }
  }, 20_000);

  afterAll(async () => {
    if (session && session.state !== SessionState.Disconnected) await session.logout('test done');
  }, 20_000);

  it('is logged on', () => {
    expect(session.state).toBe(SessionState.LoggedOn);
  });

  it('acknowledges a limit order with an ExecutionReport (New)', async () => {
    const er = await placeOrder(session, `it-${Date.now()}`, {
      symbol: 'AAPL',
      side: Side.Buy,
      qty: 100,
      price: '1.00',
    });
    expect(er.get(Tag.OrdStatus)).toBe(OrdStatus.New);
    expect(er.get(Tag.Symbol)).toBe('AAPL');
    expect(er.get(Tag.OrderID)).toBeTruthy();
  }, 15_000);

  describe.each([
    ['buy', Side.Buy],
    ['sell', Side.Sell],
  ] as const)('%s limit orders', (_label, side) => {
    it.each(['MSFT', 'GOOGL', 'TSLA', 'AMZN', 'NVDA'])(
      '%s is acknowledged',
      async (symbol) => {
        const id = `it-${side}-${symbol}-${Date.now()}`;
        const er = await placeOrder(session, id, { symbol, side, qty: 25, price: '10.00' });
        expect(er.get(Tag.Symbol)).toBe(symbol);
        expect(er.get(Tag.Side)).toBe(side);
        expect(er.get(Tag.OrdStatus)).toBe(OrdStatus.New);
        expect(er.getNumber(Tag.LeavesQty)).toBe(25);
      },
      15_000,
    );
  });

  it('acknowledges a market sell order', async () => {
    const id = `it-mkt-sell-${Date.now()}`;
    const er = await placeOrder(session, id, { symbol: 'MSFT', side: Side.Sell, qty: 10 });
    expect(er.get(Tag.Side)).toBe(Side.Sell);
    expect(er.get(Tag.OrdStatus)).toBeDefined();
  }, 15_000);

  it('handles concurrent buy and sell orders across symbols', async () => {
    const specs = [
      { symbol: 'MSFT', side: Side.Buy },
      { symbol: 'GOOGL', side: Side.Sell },
      { symbol: 'TSLA', side: Side.Buy },
      { symbol: 'AMZN', side: Side.Sell },
    ];
    const stamp = Date.now();
    const reports = await Promise.all(
      specs.map((s, i) =>
        placeOrder(session, `it-par-${i}-${stamp}`, { ...s, qty: 10 + i, price: '10.00' }),
      ),
    );
    reports.forEach((er, i) => {
      expect(er.get(Tag.Symbol)).toBe(specs[i]!.symbol);
      expect(er.get(Tag.Side)).toBe(specs[i]!.side);
    });
  }, 20_000);

  it('answers a TestRequest with a matching Heartbeat', async () => {
    const id = `ping-${Date.now()}`;
    const hb = new Promise<Msg>((resolve) => {
      const onAdmin = (m: Msg) => {
        if (m.msgType === MsgType.Heartbeat && m.get(Tag.TestReqID) === id) {
          session.off('adminMessage', onAdmin);
          resolve(m);
        }
      };
      session.on('adminMessage', onAdmin);
    });
    session.sendTestRequest(id);
    await expect(hb).resolves.toBeDefined();
  }, 15_000);

  it('logs out cleanly', async () => {
    await session.logout('test done');
    expect(session.state).toBe(SessionState.Disconnected);
    expect(errors).toEqual([]);
  }, 15_000);
});
