import { describe, expect, it } from 'vitest';
import { decode, encode, MemoryStore, Message, MsgType, Tag } from '../../src/index.js';
import { flush, fromServer, loggedOnSession, sent } from '../helpers/fixtures.js';

const order = (id: string) => new Message(MsgType.NewOrderSingle).set(Tag.ClOrdID, id);

describe('Session low-latency path', () => {
  it('hands the encoded message to the transport before send() returns', async () => {
    const { session, transport } = await loggedOnSession();
    const before = transport.written.length;
    const pending = session.send(order('sync')); // deliberately not awaited yet
    expect(transport.written.length).toBe(before + 1);
    expect(decode(transport.written.at(-1)!).get(Tag.ClOrdID)).toBe('sync');
    await expect(pending).resolves.toBe(2);
  });

  it('answers a TestRequest synchronously, within the same data event', async () => {
    const { transport } = await loggedOnSession();
    transport.receive(fromServer(MsgType.TestRequest, 2, [[Tag.TestReqID, 'now']]));
    // No flush: the Heartbeat must already be written.
    expect(sent(transport).at(-1)!.get(Tag.TestReqID)).toBe('now');
  });

  it('keeps sending when the store fails, and reports the failure as an error', async () => {
    class FailingStore extends MemoryStore {
      override async saveSent(): Promise<void> {
        throw new Error('disk full');
      }
    }
    const { session, transport, errors } = await loggedOnSession({ store: new FailingStore() });
    await session.send(order('x'));
    await flush();
    expect(sent(transport).at(-1)!.get(Tag.ClOrdID)).toBe('x');
    expect(errors[0]?.message).toMatch(/MessageStore write failed: disk full/);
  });

  it('queues later inbound messages behind an async resend, preserving order', async () => {
    class SlowStore extends MemoryStore {
      override async getSent(begin: number, end: number) {
        await new Promise((r) => setTimeout(r, 20));
        return super.getSent(begin, end);
      }
    }
    const { session, transport } = await loggedOnSession({ store: new SlowStore() });
    await session.send(order('o2'));
    const before = transport.written.length;

    // ResendRequest and TestRequest arrive in the same TCP chunk.
    transport.receive(
      Buffer.concat([
        fromServer(MsgType.ResendRequest, 2, [
          [Tag.BeginSeqNo, 2],
          [Tag.EndSeqNo, 2],
        ]),
        fromServer(MsgType.TestRequest, 3, [[Tag.TestReqID, 'after']]),
      ]),
    );
    await new Promise((r) => setTimeout(r, 50));

    const out = sent(transport).slice(before);
    expect(out.map((m) => m.msgType)).toEqual([MsgType.NewOrderSingle, MsgType.Heartbeat]);
    expect(out[0]!.get(Tag.PossDupFlag)).toBe('Y');
    expect(out[1]!.get(Tag.TestReqID)).toBe('after');
  });

  it('persists sequence numbers to the store as it goes', async () => {
    const store = new MemoryStore();
    const { session, transport } = await loggedOnSession({ store });
    await session.send(order('a'));
    transport.receive(fromServer(MsgType.Heartbeat, 2));
    expect(await store.getNextSenderSeqNum()).toBe(3);
    expect(await store.getNextTargetSeqNum()).toBe(3);
  });
});

describe('codec edge cases', () => {
  it('validates the checksum of string input', () => {
    const raw = encode(new Message('0').set(Tag.MsgSeqNum, 1), 'FIX.4.4');
    expect(decode(raw.toString('latin1')).seqNum).toBe(1);
  });

  it('writes tags beyond the header lookup table as body fields', () => {
    const raw = encode(new Message('D').set(9000, 'x').set(Tag.MsgSeqNum, 1), 'FIX.4.4');
    expect(raw.toString('latin1')).toContain('35=D\x0134=1\x019000=x\x01');
  });

  it('keeps repeated header tags together, in order', () => {
    const msg = new Message('D')
      .add(Tag.SenderCompID, 'A')
      .set(Tag.Symbol, 'X')
      .add(Tag.SenderCompID, 'B');
    expect(encode(msg, 'FIX.4.4').toString('latin1')).toContain('35=D\x0149=A\x0149=B\x0155=X');
  });

  it('can encode again after a failed encode (scratch space is reset)', () => {
    expect(() => encode(new Message().set(Tag.SenderCompID, 'LEFTOVER'), 'FIX.4.4')).toThrow();
    const text = encode(new Message('0'), 'FIX.4.4').toString('latin1');
    expect(text).not.toContain('LEFTOVER');
  });

  it('produces checksums with leading zeros correctly', () => {
    for (let i = 0; i < 300; i++) {
      const raw = encode(new Message('0').set(Tag.TestReqID, 'x'.repeat(i)), 'FIX.4.4');
      expect(() => decode(raw)).not.toThrow();
    }
  });
});
