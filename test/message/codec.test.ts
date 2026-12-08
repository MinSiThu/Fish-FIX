import { describe, expect, it } from 'vitest';
import {
  checksum,
  decode,
  encode,
  FixParser,
  Message,
  MsgType,
  SOH,
  Tag,
} from '../../src/index.js';

const order = () =>
  new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, 'abc-1')
    .set(Tag.Symbol, 'AAPL')
    .set(Tag.Side, 1)
    .set(Tag.OrderQty, 100);

describe('checksum', () => {
  it('sums bytes modulo 256, padded to 3 digits', () => {
    expect(checksum('\x01')).toBe('001');
    expect(checksum(Buffer.from([200, 100]))).toBe('044');
  });
});

describe('encode / decode', () => {
  it('round-trips a message', () => {
    const raw = encode(order(), 'FIX.4.4');
    const msg = decode(raw);
    expect(msg.msgType).toBe('D');
    expect(msg.get(Tag.Symbol)).toBe('AAPL');
    expect(msg.getNumber(Tag.OrderQty)).toBe(100);
  });

  it('writes 8, 9, 35 first and 10 last with a correct BodyLength', () => {
    const text = encode(order(), 'FIX.4.4').toString('latin1');
    const fields = text.split(SOH).filter(Boolean);
    expect(fields[0]).toBe('8=FIX.4.4');
    expect(fields[1]).toMatch(/^9=\d+$/);
    expect(fields[2]).toBe('35=D');
    expect(fields.at(-1)).toMatch(/^10=\d{3}$/);

    const bodyStart = text.indexOf(SOH, text.indexOf('9=')) + 1;
    const bodyEnd = text.lastIndexOf('10=');
    expect(bodyEnd - bodyStart).toBe(Number(fields[1]!.slice(2)));
  });

  it('writes standard header fields before body fields', () => {
    const msg = order()
      .set(Tag.MsgSeqNum, 7)
      .set(Tag.SenderCompID, 'ME')
      .set(Tag.TargetCompID, 'YOU');
    const tags = encode(msg, 'FIX.4.4')
      .toString('latin1')
      .split(SOH)
      .filter(Boolean)
      .map((f) => Number(f.split('=')[0]));
    expect(tags).toEqual([8, 9, 35, 49, 56, 34, 11, 55, 54, 38, 10]);
  });

  it('rejects a bad checksum', () => {
    const text = encode(order(), 'FIX.4.4')
      .toString('latin1')
      .replace(/10=\d{3}/, '10=000');
    expect(() => decode(text)).toThrow(/CheckSum/);
  });
});

describe('FixParser', () => {
  it('reassembles messages split across chunks', () => {
    const parser = new FixParser();
    const received: Message[] = [];
    parser.on('message', (m) => received.push(m));

    const stream = Buffer.concat([encode(order(), 'FIX.4.4'), encode(order(), 'FIX.4.4')]);
    for (let i = 0; i < stream.length; i += 7) parser.push(stream.subarray(i, i + 7));

    expect(received).toHaveLength(2);
    expect(received[1]!.get(Tag.ClOrdID)).toBe('abc-1');
  });
});
