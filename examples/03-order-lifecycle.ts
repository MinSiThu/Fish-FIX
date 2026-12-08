/**
 * 03 — Order lifecycle: status, amend, cancel
 * ============================================
 * Follow one order from creation to cancellation.
 *
 * What you will learn
 *   - Every request about an existing order needs a NEW ClOrdID (11) plus
 *     OrigClOrdID (41), which points at the order's current ClOrdID. That makes
 *     ClOrdIDs a chain: ord-1 → (amend) ord-2 → (cancel) ord-3.
 *   - OrderStatusRequest (35=H) asks "what state is my order in?"
 *   - OrderCancelReplaceRequest (35=G) amends quantity or price.
 *   - OrderCancelRequest (35=F) cancels.
 *   - ExecType (150) says what just happened; OrdStatus (39) says where the order is now.
 *   - Until the broker CONFIRMS an amend (ExecType = Replaced), the order still goes by
 *     its old ClOrdID. Always reference the last confirmed ClOrdID in later requests.
 *
 * Note: a sandbox may stop at "PendingReplace" / "PendingCancel" instead of sending a
 * final "Replaced" / "Canceled". Real venues follow up with the final report.
 *
 * Run
 *   npm run example examples/03-order-lifecycle.ts
 */
import {
  createClient,
  ExecType,
  Message,
  MsgType,
  OrdType,
  Side,
  Tag,
  TimeInForce,
  type Message as Msg,
} from '../src/index.js';
import { loadConfig, newClOrdId, summarizeReport } from './_shared.js';

const session = createClient(loadConfig({ resetSeqNumOnLogon: true }));
session.on('error', (err) => console.error('session error:', err.message));

/** Send a message and wait for the ExecutionReport that answers it. */
async function request(msg: Message, timeoutMs = 5_000): Promise<Msg | undefined> {
  const clOrdId = msg.get(Tag.ClOrdID);
  const reply = new Promise<Msg | undefined>((resolve) => {
    const timer = setTimeout(() => done(undefined), timeoutMs);
    const onMessage = (m: Msg) => {
      // Status replies echo the order's ClOrdID; other replies echo the request's ClOrdID.
      if (m.msgType === MsgType.ExecutionReport && m.get(Tag.ClOrdID) === clOrdId) done(m);
    };
    const done = (m: Msg | undefined) => {
      clearTimeout(timer);
      session.off('message', onMessage);
      resolve(m);
    };
    session.on('message', onMessage);
  });
  await session.send(msg);
  return reply;
}

function show(step: string, report: Msg | undefined) {
  console.log(`\n${step}`);
  console.log(report ? `  ← ${summarizeReport(report)}` : '  ← (no answer within timeout)');
}

await session.logon();

// 1. Place a resting limit order: buy 100 AMZN at 150.00.
const original = newClOrdId('amzn');
const placed = await request(
  new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, original)
    .set(Tag.Symbol, 'AMZN')
    .set(Tag.Side, Side.Buy)
    .set(Tag.OrderQty, 100)
    .set(Tag.OrdType, OrdType.Limit)
    .set(Tag.Price, '150.00')
    .set(Tag.TimeInForce, TimeInForce.Day)
    .set(Tag.TransactTime, new Date()),
);
show('1. New order', placed);
const orderId = placed?.get(Tag.OrderID); // the broker's own ID for this order

// 2. Ask for its status. Uses the order's own ClOrdID; no new ID needed for a query.
const status = await request(
  new Message(MsgType.OrderStatusRequest)
    .set(Tag.ClOrdID, original)
    .set(Tag.Symbol, 'AMZN')
    .set(Tag.Side, Side.Buy),
);
show('2. Status request', status);

// 3. Amend: raise the quantity to 150 and the price to 151.00.
const amended = newClOrdId('amzn');
const replace = await request(
  new Message(MsgType.OrderCancelReplaceRequest)
    .set(Tag.OrigClOrdID, original) // which order to change
    .set(Tag.ClOrdID, amended) // the order's new identity after the change
    .set(Tag.OrderID, orderId ?? '')
    .set(Tag.Symbol, 'AMZN')
    .set(Tag.Side, Side.Buy)
    .set(Tag.OrderQty, 150)
    .set(Tag.OrdType, OrdType.Limit)
    .set(Tag.Price, '151.00')
    .set(Tag.TransactTime, new Date()),
);
show('3. Amend (cancel/replace)', replace);

// Which ClOrdID identifies the order now? Only a confirmed replace moves it forward.
// A "PendingReplace" answer means the amend may still be refused.
const current = replace?.get(Tag.ExecType) === ExecType.Replaced ? amended : original;
console.log(
  current === amended
    ? `  Amend confirmed: the order is now known as ${amended}.`
    : `  Amend not confirmed yet: the order is still known as ${original}.`,
);

// 4. Cancel, pointing OrigClOrdID at the last confirmed ClOrdID.
const cancel = await request(
  new Message(MsgType.OrderCancelRequest)
    .set(Tag.OrigClOrdID, current)
    .set(Tag.ClOrdID, newClOrdId('amzn'))
    .set(Tag.OrderID, orderId ?? '')
    .set(Tag.Symbol, 'AMZN')
    .set(Tag.Side, Side.Buy)
    .set(Tag.OrderQty, 150)
    .set(Tag.TransactTime, new Date()),
);
show('4. Cancel', cancel);

await session.logout();
