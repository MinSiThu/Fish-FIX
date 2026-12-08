import { describe, expect, it } from 'vitest';
import { Message, MsgType, Tag } from '../../src/index.js';
import { flush, fromServer, loggedOnSession, sent } from '../helpers/fixtures.js';

/** Logged-on session that has sent: 1 Logon, 2 D, 3 D, 4 Heartbeat, 5 D. */
async function sessionWithHistory() {
  const ctx = await loggedOnSession();
  await ctx.session.send(new Message(MsgType.NewOrderSingle).set(Tag.ClOrdID, 'o2'));
  await ctx.session.send(new Message(MsgType.NewOrderSingle).set(Tag.ClOrdID, 'o3'));
  ctx.transport.receive(fromServer(MsgType.TestRequest, 2, [[Tag.TestReqID, 't']]));
  await flush();
  await ctx.session.send(new Message(MsgType.NewOrderSingle).set(Tag.ClOrdID, 'o5'));
  const before = ctx.transport.written.length;
  const replayed = () => sent(ctx.transport).slice(before);
  return { ...ctx, replayed };
}

describe('Session ResendRequest handling', () => {
  it('replays application messages with PossDupFlag and gap-fills admin messages', async () => {
    const { transport, replayed, session } = await sessionWithHistory();
    transport.receive(
      fromServer(MsgType.ResendRequest, 3, [
        [Tag.BeginSeqNo, 1],
        [Tag.EndSeqNo, 0],
      ]),
    );
    await flush();

    const out = replayed();
    expect(out.map((m) => [m.msgType, m.seqNum])).toEqual([
      ['4', 1],
      ['D', 2],
      ['D', 3],
      ['4', 4],
      ['D', 5],
    ]);

    const [gap1, d2, , gap4] = out;
    expect(gap1!.get(Tag.GapFillFlag)).toBe('Y');
    expect(gap1!.get(Tag.PossDupFlag)).toBe('Y');
    expect(gap1!.get(Tag.NewSeqNo)).toBe('2');
    expect(gap4!.get(Tag.NewSeqNo)).toBe('5');

    expect(d2!.get(Tag.PossDupFlag)).toBe('Y');
    expect(d2!.get(Tag.ClOrdID)).toBe('o2');
    expect(d2!.get(Tag.OrigSendingTime)).toMatch(/^\d{8}-/);

    // Replays must not consume new sequence numbers.
    expect(await session.send(new Message(MsgType.NewOrderSingle))).toBe(6);
  });

  it('honours a bounded EndSeqNo', async () => {
    const { transport, replayed } = await sessionWithHistory();
    transport.receive(
      fromServer(MsgType.ResendRequest, 3, [
        [Tag.BeginSeqNo, 2],
        [Tag.EndSeqNo, 3],
      ]),
    );
    await flush();
    expect(replayed().map((m) => [m.msgType, m.seqNum])).toEqual([
      ['D', 2],
      ['D', 3],
    ]);
  });

  it('gap-fills a trailing run of admin messages', async () => {
    const { transport, replayed } = await sessionWithHistory();
    transport.receive(
      fromServer(MsgType.ResendRequest, 3, [
        [Tag.BeginSeqNo, 4],
        [Tag.EndSeqNo, 4],
      ]),
    );
    await flush();
    const out = replayed();
    expect(out).toHaveLength(1);
    expect(out[0]!.msgType).toBe(MsgType.SequenceReset);
    expect(out[0]!.get(Tag.NewSeqNo)).toBe('5');
  });
});
