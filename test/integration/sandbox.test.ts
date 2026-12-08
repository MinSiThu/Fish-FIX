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
  Message,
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

function waitForMessage(session: Session, match: (m: Msg) => boolean, timeoutMs = 10_000) {
  return new Promise<Msg>((resolve, reject) => {
    const timer = setTimeout(() => {
      session.off('message', onMessage);
      reject(new Error('Timed out waiting for message'));
    }, timeoutMs);
    const onMessage = (m: Msg) => {
      if (!match(m)) return;
      clearTimeout(timer);
      session.off('message', onMessage);
      resolve(m);
    };
    session.on('message', onMessage);
  });
}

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
    await session.logon();
  }, 20_000);

  afterAll(async () => {
    if (session && session.state !== SessionState.Disconnected) await session.logout('test done');
  }, 20_000);

  it('is logged on', () => {
    expect(session.state).toBe(SessionState.LoggedOn);
  });

  it('acknowledges a limit order with an ExecutionReport (New)', async () => {
    const clOrdId = `it-${Date.now()}`;
    const report = waitForMessage(
      session,
      (m) => m.msgType === MsgType.ExecutionReport && m.get(Tag.ClOrdID) === clOrdId,
    );
    await session.send(
      new Message(MsgType.NewOrderSingle)
        .set(Tag.ClOrdID, clOrdId)
        .set(Tag.Symbol, 'AAPL')
        .set(Tag.Side, 1)
        .set(Tag.OrderQty, 100)
        .set(Tag.OrdType, 2)
        .set(Tag.Price, '1.00')
        .set(Tag.TimeInForce, 0)
        .set(Tag.TransactTime, new Date()),
    );
    const er = await report;
    expect(er.get(39)).toBe('0'); // OrdStatus = New
    expect(er.get(Tag.Symbol)).toBe('AAPL');
    expect(er.get(37)).toBeTruthy(); // OrderID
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
    await (session as unknown as { sendRaw(m: Message): Promise<number> }).sendRaw(
      new Message(MsgType.TestRequest).set(Tag.TestReqID, id),
    );
    await expect(hb).resolves.toBeDefined();
  }, 15_000);

  it('logs out cleanly', async () => {
    await session.logout('test done');
    expect(session.state).toBe(SessionState.Disconnected);
    expect(errors).toEqual([]);
  }, 15_000);
});
