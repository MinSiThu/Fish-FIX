import { describe, expect, it } from 'vitest';
import {
  FixSessionError,
  MemoryStore,
  Message,
  MsgType,
  Tag,
  type Message as Msg,
} from '../../src/index.js';
import {
  flush,
  fromServer,
  lastSent,
  loggedOnSession,
  newSession,
  sent,
} from '../helpers/fixtures.js';

const order = (id: string) => new Message(MsgType.NewOrderSingle).set(Tag.ClOrdID, id);

describe('Session outbound', () => {
  it('refuses application messages before logon', async () => {
    const { session } = newSession();
    await expect(session.send(order('x'))).rejects.toThrow(FixSessionError);
  });

  it('assigns consecutive sequence numbers and the standard header', async () => {
    const { session, transport } = await loggedOnSession();
    expect(await session.send(order('a'))).toBe(2);
    expect(await session.send(order('b'))).toBe(3);
    const [, a, b] = sent(transport);
    expect(a!.get(Tag.MsgSeqNum)).toBe('2');
    expect(b!.get(Tag.MsgSeqNum)).toBe('3');
    expect(b!.get(Tag.SenderCompID)).toBe('CLIENT');
    expect(b!.get(Tag.TargetCompID)).toBe('SERVER');
    expect(b!.get(Tag.ClOrdID)).toBe('b');
  });

  it('never reuses a MsgSeqNum when send() is called concurrently', async () => {
    const { session, transport } = await loggedOnSession();
    const seqs = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((id) => session.send(order(id))));
    expect(seqs).toEqual([2, 3, 4, 5, 6]);
    expect(sent(transport).map((m) => m.seqNum)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('sendTestRequest() sends a TestRequest and returns its id', async () => {
    const { session, transport } = await loggedOnSession();
    expect(session.sendTestRequest('ping-1')).toBe('ping-1');
    const msg = sent(transport).at(-1)!;
    expect(msg.msgType).toBe(MsgType.TestRequest);
    expect(msg.get(Tag.TestReqID)).toBe('ping-1');
    expect(session.sendTestRequest()).toMatch(/^TEST-\d+$/);
  });

  it('sendTestRequest() refuses before logon', () => {
    const { session } = newSession();
    expect(() => session.sendTestRequest()).toThrow(FixSessionError);
  });

  it('emits outbound with the encoded bytes', async () => {
    const { session, transport } = await loggedOnSession();
    const out: Buffer[] = [];
    session.on('outbound', (_m, raw) => out.push(raw));
    await session.send(order('a'));
    expect(out).toHaveLength(1);
    expect(out[0]!.equals(transport.written.at(-1)!)).toBe(true);
  });

  it('stores application messages for resend but not admin messages', async () => {
    const store = new MemoryStore();
    const { session, transport } = await loggedOnSession({ store });
    await session.send(order('a'));
    transport.receive(fromServer(MsgType.TestRequest, 2, [[Tag.TestReqID, 't']]));
    await flush();
    expect((await store.getSent(1, 0)).map((m) => m.seq)).toEqual([2]);
    expect(await store.getNextSenderSeqNum()).toBe(4);
  });
});

describe('Session inbound', () => {
  it('delivers application messages in order and advances the target sequence', async () => {
    const store = new MemoryStore();
    const { session, transport } = await loggedOnSession({ store });
    const got: Msg[] = [];
    session.on('message', (m) => got.push(m));
    transport.receive(
      Buffer.concat([
        fromServer(MsgType.ExecutionReport, 2, [[Tag.ClOrdID, 'a']]),
        fromServer(MsgType.ExecutionReport, 3, [[Tag.ClOrdID, 'b']]),
      ]),
    );
    await flush();
    expect(got.map((m) => m.get(Tag.ClOrdID))).toEqual(['a', 'b']);
    expect(await store.getNextTargetSeqNum()).toBe(4);
  });

  it('emits inbound for every message and adminMessage only for session messages', async () => {
    const { session, transport } = await loggedOnSession();
    const inbound: string[] = [];
    const admin: string[] = [];
    const app: string[] = [];
    session.on('inbound', (m) => inbound.push(m.msgType!));
    session.on('adminMessage', (m) => admin.push(m.msgType!));
    session.on('message', (m) => app.push(m.msgType!));
    transport.receive(fromServer(MsgType.Heartbeat, 2));
    transport.receive(fromServer(MsgType.ExecutionReport, 3));
    await flush();
    expect(inbound).toEqual(['0', '8']);
    expect(admin).toEqual(['0']);
    expect(app).toEqual(['8']);
  });

  it('answers a TestRequest with a Heartbeat echoing TestReqID', async () => {
    const { transport } = await loggedOnSession();
    transport.receive(fromServer(MsgType.TestRequest, 2, [[Tag.TestReqID, 'ping']]));
    await flush();
    const hb = lastSent(transport);
    expect(hb.msgType).toBe(MsgType.Heartbeat);
    expect(hb.get(Tag.TestReqID)).toBe('ping');
  });

  it('sends a ResendRequest on a gap and does not deliver the out-of-order message', async () => {
    const store = new MemoryStore();
    const { session, transport } = await loggedOnSession({ store });
    const got: Msg[] = [];
    session.on('message', (m) => got.push(m));
    transport.receive(fromServer(MsgType.ExecutionReport, 5));
    await flush();
    const req = lastSent(transport);
    expect(req.msgType).toBe(MsgType.ResendRequest);
    expect(req.get(Tag.BeginSeqNo)).toBe('2');
    expect(req.get(Tag.EndSeqNo)).toBe('0');
    expect(got).toEqual([]);
    expect(await store.getNextTargetSeqNum()).toBe(2);
  });

  it('applies a SequenceReset-GapFill and accepts the next message', async () => {
    const store = new MemoryStore();
    const { session, transport } = await loggedOnSession({ store });
    const got: Msg[] = [];
    session.on('message', (m) => got.push(m));
    transport.receive(
      fromServer(MsgType.SequenceReset, 2, [
        [Tag.GapFillFlag, 'Y'],
        [Tag.NewSeqNo, 10],
      ]),
    );
    transport.receive(fromServer(MsgType.ExecutionReport, 10));
    await flush();
    expect(got).toHaveLength(1);
    expect(await store.getNextTargetSeqNum()).toBe(11);
  });

  it('reports a SequenceReset without NewSeqNo as an error', async () => {
    const { transport, errors } = await loggedOnSession();
    transport.receive(fromServer(MsgType.SequenceReset, 2));
    await flush();
    expect(errors[0]?.message).toMatch(/NewSeqNo/);
  });

  it('silently ignores a PossDup message with an old sequence number', async () => {
    const { session, transport, errors } = await loggedOnSession();
    const got: Msg[] = [];
    session.on('message', (m) => got.push(m));
    transport.receive(fromServer(MsgType.ExecutionReport, 1, [[Tag.PossDupFlag, 'Y']]));
    await flush();
    expect(got).toEqual([]);
    expect(errors).toEqual([]);
    expect(transport.connected).toBe(true);
  });

  it('logs out and disconnects promptly when the sequence number is too low', async () => {
    const { session, transport, errors } = await loggedOnSession();
    transport.receive(fromServer(MsgType.ExecutionReport, 1));
    await flush();
    await flush();
    const logout = sent(transport).find((m) => m.msgType === MsgType.Logout);
    expect(logout?.get(Tag.Text)).toMatch(/MsgSeqNum too low/);
    expect(errors[0]).toBeInstanceOf(FixSessionError);
    expect(transport.connected).toBe(false);
    expect(session.state).toBe('disconnected');
  });

  it('surfaces a session-level Reject as an error', async () => {
    const { transport, errors } = await loggedOnSession();
    transport.receive(
      fromServer(MsgType.Reject, 2, [
        [Tag.RefSeqNum, 2],
        [Tag.Text, 'Required tag missing'],
      ]),
    );
    await flush();
    expect(errors[0]?.message).toMatch(/Required tag missing/);
  });

  it('surfaces parser errors without breaking the session', async () => {
    const { session, transport, errors } = await loggedOnSession();
    const got: Msg[] = [];
    session.on('message', (m) => got.push(m));
    const bad = fromServer(MsgType.ExecutionReport, 2)
      .toString('latin1')
      .replace(/10=\d{3}/, '10=000');
    transport.receive(Buffer.from(bad, 'latin1'));
    transport.receive(fromServer(MsgType.ExecutionReport, 2));
    await flush();
    expect(errors[0]?.message).toMatch(/CheckSum/);
    expect(got).toHaveLength(1);
  });
});
