/**
 * 04 — Order blotter: track many orders at once
 * ==============================================
 * Real trading apps keep their own view of every order. This example sends a basket
 * of buys and sells across several stocks at the same time and builds a live table
 * (a "blotter") from the ExecutionReports that come back.
 *
 * What you will learn
 *   - send() is safe to call concurrently; each message gets its own MsgSeqNum.
 *   - ExecutionReports can arrive in any order; key your state by ClOrdID.
 *   - Fields such as CumQty (14), LeavesQty (151) and AvgPx (6) give you fill progress.
 *
 * Run
 *   npm run example examples/04-order-blotter.ts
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
import { loadConfig, newClOrdId, sleep } from './_shared.js';

interface OrderRow {
  clOrdId: string;
  symbol: string;
  side: 'Buy' | 'Sell';
  qty: number;
  price: string;
  status: string;
  filled: number;
  open: number;
  brokerId: string;
}

/** Your own record of every order, updated from ExecutionReports. */
class Blotter {
  private readonly rows = new Map<string, OrderRow>();

  /** Record an order before sending it, so a fast reply always finds its row. */
  track(order: Message): void {
    this.rows.set(order.get(Tag.ClOrdID)!, {
      clOrdId: order.get(Tag.ClOrdID)!,
      symbol: order.get(Tag.Symbol)!,
      side: order.get(Tag.Side) === Side.Buy ? 'Buy' : 'Sell',
      qty: order.getNumber(Tag.OrderQty)!,
      price: order.get(Tag.Price) ?? 'MKT',
      status: 'Sent',
      filled: 0,
      open: order.getNumber(Tag.OrderQty)!,
      brokerId: '',
    });
  }

  /** Apply an ExecutionReport to the matching row. */
  apply(report: Msg): void {
    const row = this.rows.get(report.get(Tag.ClOrdID) ?? '');
    if (!row) return; // a report for an order this app did not send
    const statusNames: Record<string, string> = {
      '0': 'New',
      '1': 'Partial',
      '2': 'Filled',
      '4': 'Canceled',
      '8': 'Rejected',
    };
    row.status = statusNames[report.get(Tag.OrdStatus) ?? ''] ?? report.get(Tag.OrdStatus)!;
    row.filled = report.getNumber(Tag.CumQty) ?? row.filled;
    row.open = report.getNumber(Tag.LeavesQty) ?? row.open;
    row.brokerId = report.get(Tag.OrderID) ?? row.brokerId;
  }

  print(): void {
    console.table([...this.rows.values()]);
  }

  /** Net shares wanted per symbol if everything filled: buys minus sells. */
  netExposure(): Record<string, number> {
    const net: Record<string, number> = {};
    for (const r of this.rows.values()) {
      net[r.symbol] = (net[r.symbol] ?? 0) + (r.side === 'Buy' ? r.qty : -r.qty);
    }
    return net;
  }
}

const blotter = new Blotter();
const session = createClient(loadConfig({ resetSeqNumOnLogon: true }));
session.on('error', (err) => console.error('session error:', err.message));
session.on('message', (msg) => {
  if (msg.msgType === MsgType.ExecutionReport) blotter.apply(msg);
});

// A small rebalancing basket: buy tech, trim autos and retail.
const basket: Array<[symbol: string, side: string, qty: number, price: string]> = [
  ['AAPL', Side.Buy, 200, '189.00'],
  ['MSFT', Side.Buy, 150, '410.25'],
  ['NVDA', Side.Buy, 80, '120.10'],
  ['TSLA', Side.Sell, 120, '245.00'],
  ['AMZN', Side.Sell, 60, '182.40'],
  ['META', Side.Buy, 40, '505.00'],
  ['JPM', Side.Sell, 90, '198.75'],
];

await session.logon();

const orders = basket.map(([symbol, side, qty, price]) =>
  new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, newClOrdId(symbol.toLowerCase()))
    .set(Tag.Symbol, symbol)
    .set(Tag.Side, side)
    .set(Tag.OrderQty, qty)
    .set(Tag.OrdType, OrdType.Limit)
    .set(Tag.Price, price)
    .set(Tag.TimeInForce, TimeInForce.Day)
    .set(Tag.TransactTime, new Date()),
);

orders.forEach((o) => blotter.track(o));
console.log(`Sending ${orders.length} orders concurrently...`);
const seqs = await Promise.all(orders.map((o) => session.send(o)));
console.log(`Sent with MsgSeqNums ${seqs.join(', ')}\n`);

await sleep(2_000); // let the reports arrive
blotter.print();
console.log('\nNet exposure if all orders fill (shares):', blotter.netExposure());

await session.logout();
