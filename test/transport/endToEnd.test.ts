import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createClient,
  Message,
  MsgType,
  SessionState,
  Tag,
  type Message as Msg,
  type Session,
} from '../../src/index.js';
import { TestAcceptor } from '../helpers/TestAcceptor.js';

let acceptor: TestAcceptor;
let port: number;
let client: Session | undefined;

beforeEach(async () => {
  acceptor = new TestAcceptor();
  port = await acceptor.listen();
});
afterEach(async () => {
  if (client && client.state !== SessionState.Disconnected) await client.logout();
  client = undefined;
  await acceptor.close();
});

const connect = () =>
  (client = createClient({
    host: '127.0.0.1',
    port,
    beginString: 'FIX.4.4',
    senderCompID: 'CLIENT',
    targetCompID: 'SERVER',
    resetSeqNumOnLogon: true,
  }));

describe('createClient end-to-end over TCP', () => {
  it('logs on, places an order, receives the ExecutionReport and logs out', async () => {
    const c = connect();
    c.on('error', (e) => {
      throw e;
    });
    await c.logon();
    expect(c.state).toBe(SessionState.LoggedOn);

    const report = new Promise<Msg>((r) => c.once('message', r));
    await c.send(
      new Message(MsgType.NewOrderSingle)
        .set(Tag.ClOrdID, 'e2e-1')
        .set(Tag.Symbol, 'MSFT')
        .set(Tag.Side, 1)
        .set(Tag.OrderQty, 10)
        .set(Tag.OrdType, 1)
        .set(Tag.TransactTime, new Date()),
    );
    const er = await report;
    expect(er.msgType).toBe(MsgType.ExecutionReport);
    expect(er.get(Tag.ClOrdID)).toBe('e2e-1');
    expect(er.get(39)).toBe('0');

    await c.logout('done');
    expect(c.state).toBe(SessionState.Disconnected);
    expect(acceptor.received.map((m) => m.msgType)).toEqual(['A', 'D', '5']);
    expect(acceptor.received.map((m) => m.seqNum)).toEqual([1, 2, 3]);
  });

  it('round-trips a TestRequest/Heartbeat through the acceptor', async () => {
    const c = connect();
    await c.logon();
    const hb = new Promise<Msg>((r) =>
      c.on('adminMessage', (m) => m.msgType === MsgType.Heartbeat && r(m)),
    );
    expect(c.sendTestRequest('abc')).toBe('abc');
    expect((await hb).get(Tag.TestReqID)).toBe('abc');
  });

  it('shuts down cleanly when the counterparty logs out right after logon', async () => {
    acceptor.logoutAfterLogon = true;
    const c = connect();
    const errors: Error[] = [];
    const logouts: unknown[] = [];
    c.on('error', (e) => errors.push(e));
    c.on('logout', (m) => logouts.push(m));
    await c.logon();
    await new Promise((r) => setTimeout(r, 100));

    // Sending in the closing window fails fast and synchronously-clear, not with a
    // later "write after end" stream error.
    await expect(c.send(new Message(MsgType.NewOrderSingle))).rejects.toThrow(/state/);
    expect(() => c.sendTestRequest()).toThrow(/state/);
    await c.logout();

    expect(c.state).toBe(SessionState.Disconnected);
    expect(logouts).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it('can log on again immediately after the counterparty logs out', async () => {
    acceptor.logoutAfterLogon = true;
    const c = connect();
    c.on('error', () => undefined);
    await c.logon();
    acceptor.logoutAfterLogon = false;
    await c.logon(); // reconnects while the old socket may still be closing
    await new Promise((r) => setTimeout(r, 200)); // let any stale close event arrive
    expect(c.state).toBe(SessionState.LoggedOn);
    const report = new Promise<Msg>((r) => c.once('message', r));
    await c.send(new Message(MsgType.NewOrderSingle).set(Tag.ClOrdID, 'again'));
    expect((await report).get(Tag.ClOrdID)).toBe('again');
  });

  it('rejects logon when the acceptor is not running', async () => {
    await acceptor.close();
    const c = connect();
    c.on('error', () => undefined);
    await expect(c.logon()).rejects.toThrow();
    client = undefined;
    acceptor = new TestAcceptor();
    await acceptor.listen();
  });
});
