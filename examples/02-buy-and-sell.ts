/**
 * 02 — Buy and sell
 * ==================
 * Place the most common order types and read the broker's answers.
 *
 * What you will learn
 *   - An order is a NewOrderSingle (35=D) message you build field by field.
 *   - Constants such as Side.Buy and OrdType.Limit replace raw codes like '1' and '2'.
 *   - The broker answers each order with an ExecutionReport (35=8). It is linked to
 *     your order by ClOrdID (11), which must be unique for every order you send.
 *   - session.on('message') receives every application message.
 *
 * Orders placed (sandbox, so nothing real is traded)
 *   1. Buy  100 MSFT  limit 410.00, Day
 *   2. Sell  50 GOOGL limit 175.50, Day
 *   3. Buy   10 TSLA  at market, Immediate-or-Cancel
 *   4. Sell  25 NVDA  at market, Day
 *
 * Run
 *   npm run example examples/02-buy-and-sell.ts
 */
import {
  createClient,
  Message,
  MsgType,
  OrdType,
  Side,
  Tag,
  TimeInForce,
  type Message as Msg,
} from '../src/index.js';
import { loadConfig, newClOrdId, sleep, summarizeReport } from './_shared.js';

const session = createClient(loadConfig({ resetSeqNumOnLogon: true }));
session.on('error', (err) => console.error('session error:', err.message));

// Print every ExecutionReport in plain English.
session.on('message', (msg: Msg) => {
  if (msg.msgType === MsgType.ExecutionReport) console.log('  ←', summarizeReport(msg));
});

/** Build a NewOrderSingle. Leave out `price` for a market order. */
function order(symbol: string, side: string, qty: number, tif: string, price?: string): Message {
  const msg = new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, newClOrdId(side === Side.Buy ? 'buy' : 'sell'))
    .set(Tag.Symbol, symbol)
    .set(Tag.Side, side)
    .set(Tag.OrderQty, qty)
    .set(Tag.OrdType, price === undefined ? OrdType.Market : OrdType.Limit)
    .set(Tag.TimeInForce, tif)
    .set(Tag.TransactTime, new Date()); // Dates are formatted as FIX UTC timestamps for you
  if (price !== undefined) msg.set(Tag.Price, price); // only limit orders carry a price
  return msg;
}

await session.logon();
console.log('Logged on.\n');

const orders = [
  order('MSFT', Side.Buy, 100, TimeInForce.Day, '410.00'),
  order('GOOGL', Side.Sell, 50, TimeInForce.Day, '175.50'),
  order('TSLA', Side.Buy, 10, TimeInForce.ImmediateOrCancel),
  order('NVDA', Side.Sell, 25, TimeInForce.Day),
];

for (const o of orders) {
  // send() stamps the header (CompIDs, MsgSeqNum, SendingTime) and returns the sequence number.
  const seq = await session.send(o);
  console.log(`→ sent ${o.get(Tag.ClOrdID)} as MsgSeqNum ${seq}`);
}

// Give the broker a moment to answer before logging out.
await sleep(2_000);
await session.logout();
