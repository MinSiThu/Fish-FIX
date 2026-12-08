import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, OrdStatus, Side, Tag, type Session } from '../../src/index.js';
import { placeOrder, type OrderSpec } from '../helpers/orders.js';
import { TestAcceptor } from '../helpers/TestAcceptor.js';

let acceptor: TestAcceptor;
let session: Session;

beforeAll(async () => {
  acceptor = new TestAcceptor();
  const port = await acceptor.listen();
  session = createClient({
    host: '127.0.0.1',
    port,
    beginString: 'FIX.4.4',
    senderCompID: 'CLIENT',
    targetCompID: 'SERVER',
    resetSeqNumOnLogon: true,
  });
  await session.logon();
});

afterAll(async () => {
  await session.logout();
  await acceptor.close();
});

const symbols = ['MSFT', 'GOOGL', 'TSLA', 'AMZN', 'NVDA', 'AAPL'];
const sides = [
  ['buy', Side.Buy],
  ['sell', Side.Sell],
  ['sell short', Side.SellShort],
] as const;

let n = 0;
const nextId = () => `ord-${++n}`;

describe('orders over TCP (local acceptor)', () => {
  describe.each(sides)('%s', (_label, side) => {
    it.each(symbols)('limit order for %s', async (symbol) => {
      const spec: OrderSpec = { symbol, side, qty: 50, price: '123.45' };
      const id = nextId();
      const er = await placeOrder(session, id, spec);
      expect(er.get(Tag.ClOrdID)).toBe(id);
      expect(er.get(Tag.Symbol)).toBe(symbol);
      expect(er.get(Tag.Side)).toBe(side);
      expect(er.get(Tag.OrdStatus)).toBe(OrdStatus.New);
      expect(er.getNumber(Tag.LeavesQty)).toBe(50);
      expect(er.get(Tag.Price)).toBe('123.45');

      const sent = acceptor.received.find((m) => m.get(Tag.ClOrdID) === id)!;
      expect(sent.get(Tag.Side)).toBe(side);
      expect(sent.get(Tag.OrdType)).toBe('2');
    });
  });

  it('sends market orders without a Price', async () => {
    const id = nextId();
    const er = await placeOrder(session, id, { symbol: 'TSLA', side: Side.Sell, qty: 5 });
    expect(er.get(Tag.Side)).toBe(Side.Sell);
    const sent = acceptor.received.find((m) => m.get(Tag.ClOrdID) === id)!;
    expect(sent.get(Tag.OrdType)).toBe('1');
    expect(sent.has(Tag.Price)).toBe(false);
  });

  it('keeps reports matched to their orders when several are in flight', async () => {
    const specs: OrderSpec[] = symbols.map((symbol, i) => ({
      symbol,
      side: i % 2 === 0 ? Side.Buy : Side.Sell,
      qty: (i + 1) * 10,
      price: `${100 + i}.00`,
    }));
    const ids = specs.map(() => nextId());
    const reports = await Promise.all(specs.map((s, i) => placeOrder(session, ids[i]!, s)));
    reports.forEach((er, i) => {
      expect(er.get(Tag.ClOrdID)).toBe(ids[i]);
      expect(er.get(Tag.Symbol)).toBe(specs[i]!.symbol);
      expect(er.get(Tag.Side)).toBe(specs[i]!.side);
      expect(er.getNumber(Tag.LeavesQty)).toBe(specs[i]!.qty);
    });
  });

  it('gives every outbound message a unique, consecutive MsgSeqNum', () => {
    const seqs = acceptor.received.map((m) => m.seqNum!);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
  });
});
