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
export function placeOrder(session: Session, clOrdId: string, spec: OrderSpec, timeoutMs = 10_000) {
  const report = new Promise<Msg>((resolve, reject) => {
    const timer = setTimeout(() => {
      session.off('message', onMessage);
      reject(new Error(`No ExecutionReport for ${clOrdId} within ${timeoutMs}ms`));
    }, timeoutMs);
    const onMessage = (m: Msg) => {
      if (m.msgType !== MsgType.ExecutionReport || m.get(Tag.ClOrdID) !== clOrdId) return;
      clearTimeout(timer);
      session.off('message', onMessage);
      resolve(m);
    };
    session.on('message', onMessage);
  });
  return session.send(newOrder(clOrdId, spec)).then(() => report);
}
