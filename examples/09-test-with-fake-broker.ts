/**
 * 09 — Test your trading logic against a fake broker (no network)
 * ===============================================================
 * You do not want unit tests that depend on a live broker. Because Session talks to
 * the network through a small Transport interface, you can plug in an in-memory
 * "broker" that behaves however your test needs.
 *
 * Here the fake broker fills every order in three partial fills at slightly different
 * prices, something a sandbox may not simulate. The app code then waits for the order
 * to fill completely and computes the volume-weighted average price (VWAP).
 *
 * What you will learn
 *   - Implementing the Transport interface (connect, write, close, events).
 *   - The Session works unchanged on any Transport: new Session(transport, options).
 *   - Reading fills: ExecType (150) = F (Trade), LastQty (32), LastPx (31), CumQty (14).
 *
 * Run
 *   npx tsx examples/09-test-with-fake-broker.ts
 */
import { EventEmitter } from 'node:events';
import {
  decode,
  encode,
  ExecType,
  Message,
  MsgType,
  OrdStatus,
  OrdType,
  Session,
  Side,
  Tag,
  type Transport,
  type TransportEvents,
} from '../src/index.js';

/** An in-memory broker that answers Logon/Logout and fills orders in 3 slices. */
class FakeBroker extends EventEmitter<TransportEvents> implements Transport {
  connected = false;
  private seq = 1;

  async connect() {
    this.connected = true;
    this.emit('connect');
  }

  close() {
    if (!this.connected) return;
    this.connected = false;
    this.emit('close', false);
  }

  /** Called by the Session for every outgoing message. */
  write(data: Buffer) {
    const msg = decode(data);
    // Reply asynchronously, as a real network would.
    setImmediate(() => this.handle(msg));
  }

  private reply(type: string, fields: Array<[number, string | number]>) {
    const msg = new Message(type, [
      [Tag.SenderCompID, 'FAKE_BROKER'],
      [Tag.TargetCompID, 'ME'],
      [Tag.MsgSeqNum, this.seq++],
      [Tag.SendingTime, new Date()],
      ...fields,
    ]);
    this.emit('data', encode(msg, 'FIX.4.4'));
  }

  private handle(msg: Message) {
    if (msg.msgType === MsgType.Logon) this.reply(MsgType.Logon, [[Tag.HeartBtInt, 30]]);
    if (msg.msgType === MsgType.Logout) this.reply(MsgType.Logout, []);
    if (msg.msgType !== MsgType.NewOrderSingle) return;

    const qty = msg.getNumber(Tag.OrderQty)!;
    const limit = msg.getNumber(Tag.Price)!;
    const base = [
      [Tag.ClOrdID, msg.get(Tag.ClOrdID)!],
      [Tag.OrderID, `FB-${this.seq}`],
      [Tag.Symbol, msg.get(Tag.Symbol)!],
      [Tag.Side, msg.get(Tag.Side)!],
      [Tag.OrderQty, qty],
    ] as Array<[number, string | number]>;

    // 1) Acknowledge the order.
    this.reply(MsgType.ExecutionReport, [
      ...base,
      [Tag.ExecType, ExecType.New],
      [Tag.OrdStatus, OrdStatus.New],
      [Tag.CumQty, 0],
      [Tag.LeavesQty, qty],
      [Tag.AvgPx, 0],
    ]);

    // 2) Fill it in three slices: 50%, 30%, 20%, each a few cents better than the limit.
    const slices = [0.5, 0.3, 0.2].map((f) => Math.round(qty * f));
    let filled = 0;
    let notional = 0;
    slices.forEach((sliceQty, i) => {
      const px = +(limit - 0.03 * (i + 1)).toFixed(2);
      filled += sliceQty;
      notional += sliceQty * px;
      this.reply(MsgType.ExecutionReport, [
        ...base,
        [Tag.ExecType, ExecType.Trade],
        [Tag.OrdStatus, filled === qty ? OrdStatus.Filled : OrdStatus.PartiallyFilled],
        [Tag.LastQty, sliceQty],
        [Tag.LastPx, px],
        [Tag.CumQty, filled],
        [Tag.LeavesQty, qty - filled],
        [Tag.AvgPx, (notional / filled).toFixed(4)],
      ]);
    });
  }
}

// ---------------------------------------------------------------------------
// Application code: exactly what you would run against a real broker.
// ---------------------------------------------------------------------------

/** Send an order and resolve with its fills once it is completely filled. */
function buyAndWaitForFill(
  session: Session,
  clOrdId: string,
  symbol: string,
  qty: number,
  limit: string,
) {
  return new Promise<Array<{ qty: number; px: number }>>((resolve) => {
    const fills: Array<{ qty: number; px: number }> = [];
    session.on('message', function onReport(er) {
      if (er.msgType !== MsgType.ExecutionReport || er.get(Tag.ClOrdID) !== clOrdId) return;
      if (er.get(Tag.ExecType) === ExecType.Trade) {
        const fill = { qty: er.getNumber(Tag.LastQty)!, px: er.getNumber(Tag.LastPx)! };
        fills.push(fill);
        console.log(`  fill: ${fill.qty} @ ${fill.px}   (filled ${er.get(Tag.CumQty)}/${qty})`);
      }
      if (er.get(Tag.OrdStatus) === OrdStatus.Filled) {
        session.off('message', onReport);
        resolve(fills);
      }
    });
    void session.send(
      new Message(MsgType.NewOrderSingle)
        .set(Tag.ClOrdID, clOrdId)
        .set(Tag.Symbol, symbol)
        .set(Tag.Side, Side.Buy)
        .set(Tag.OrderQty, qty)
        .set(Tag.OrdType, OrdType.Limit)
        .set(Tag.Price, limit)
        .set(Tag.TransactTime, new Date()),
    );
  });
}

const session = new Session(new FakeBroker(), {
  beginString: 'FIX.4.4',
  senderCompID: 'ME',
  targetCompID: 'FAKE_BROKER',
});

await session.logon();
console.log('Logged on to the fake broker. Buying 1,000 NFLX with a 640.00 limit:');
const fills = await buyAndWaitForFill(session, 'nflx-1', 'NFLX', 1_000, '640.00');

const total = fills.reduce((s, f) => s + f.qty, 0);
const vwap = fills.reduce((s, f) => s + f.qty * f.px, 0) / total;
console.log(`\nDone: ${fills.length} fills, ${total} shares, VWAP ${vwap.toFixed(4)}`);
console.log(vwap <= 640 ? 'OK: VWAP is within the limit price.' : 'FAIL: VWAP exceeds the limit!');

await session.logout();
