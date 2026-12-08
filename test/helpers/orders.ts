import {
  Message,
  MsgType,
  OrdType,
  Tag,
  type Message as Msg,
  type Session,
} from '../../src/index.js';

export interface OrderSpec {
  symbol: string;
  side: string;
  qty: number;
  /** Omit for a market order. */
  price?: string;
}

export function newOrder(clOrdId: string, { symbol, side, qty, price }: OrderSpec): Message {
  const msg = new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, clOrdId)
    .set(Tag.Symbol, symbol)
    .set(Tag.Side, side)
    .set(Tag.OrderQty, qty)
    .set(Tag.OrdType, price === undefined ? OrdType.Market : OrdType.Limit)
    .set(Tag.TimeInForce, 0)
    .set(Tag.TransactTime, new Date());
  if (price !== undefined) msg.set(Tag.Price, price);
  return msg;
}

/** Send an order and resolve with the first ExecutionReport for its ClOrdID. */
export async function placeOrder(
  session: Session,
  clOrdId: string,
  spec: OrderSpec,
  timeoutMs = 10_000,
): Promise<Msg> {
  let cleanup = () => {};
  // Listen before sending so a fast reply cannot be missed.
  const report = new Promise<Msg>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`No ExecutionReport for ${clOrdId} within ${timeoutMs}ms`));
    }, timeoutMs);
    const onMessage = (m: Msg) => {
      if (m.msgType !== MsgType.ExecutionReport || m.get(Tag.ClOrdID) !== clOrdId) return;
      cleanup();
      resolve(m);
    };
    cleanup = () => {
      clearTimeout(timer);
      session.off('message', onMessage);
    };
    session.on('message', onMessage);
  });
  try {
    await session.send(newOrder(clOrdId, spec));
  } catch (err) {
    cleanup(); // no reply will come: drop the listener and timer
    report.catch(() => undefined);
    throw err;
  }
  return report;
}
