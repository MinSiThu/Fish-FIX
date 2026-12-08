import { describe, expect, it } from 'vitest';
import { MemoryStore, MsgType, SessionState, Tag } from '../../src/index.js';
import {
  flush,
  fromServer,
  lastSent,
  loggedOnSession,
  newSession,
  sent,
} from '../helpers/fixtures.js';

describe('Session logon', () => {
  it('sends a well-formed Logon and walks through the states', async () => {
    const { session, transport } = newSession();
    const states: string[] = [];
    session.on('stateChange', (s) => states.push(s));

    const logon = session.logon();
    await flush();
    const msg = lastSent(transport);
    expect(msg.msgType).toBe(MsgType.Logon);
    expect(msg.get(Tag.EncryptMethod)).toBe('0');
    expect(msg.get(Tag.HeartBtInt)).toBe('30');
    expect(msg.get(Tag.MsgSeqNum)).toBe('1');
    expect(msg.get(Tag.SenderCompID)).toBe('CLIENT');
    expect(msg.get(Tag.TargetCompID)).toBe('SERVER');
    expect(msg.get(Tag.SendingTime)).toMatch(/^\d{8}-\d{2}:\d{2}:\d{2}\.\d{3}$/);
    expect(msg.has(Tag.ResetSeqNumFlag)).toBe(false);
    expect(session.state).toBe(SessionState.LogonSent);

    transport.receive(fromServer(MsgType.Logon, 1));
    const reply = await logon;
    expect(reply.msgType).toBe(MsgType.Logon);
    expect(states).toEqual(['connected', 'logon-sent', 'logged-on']);
  });

  it('emits a logon event with the counterparty Logon', async () => {
    const { session, transport } = newSession();
    const seen = new Promise((r) => session.once('logon', r));
    void session.logon();
    await flush();
    transport.receive(fromServer(MsgType.Logon, 1));
    await expect(seen).resolves.toBeDefined();
  });

  it('includes credentials, ResetSeqNumFlag and custom logon fields', async () => {
    const { session, transport } = newSession({
      username: 'user',
      password: 'pass',
      resetSeqNumOnLogon: true,
      logonFields: [[1137, '9']],
    });
    void session.logon().catch(() => undefined);
    await flush();
    const msg = lastSent(transport);
    expect(msg.get(Tag.Username)).toBe('user');
    expect(msg.get(Tag.Password)).toBe('pass');
    expect(msg.get(Tag.ResetSeqNumFlag)).toBe('Y');
    expect(msg.get(1137)).toBe('9');
  });

  it('resets the store when resetSeqNumOnLogon is set', async () => {
    const store = new MemoryStore();
    await store.setNextSenderSeqNum(50);
    await store.setNextTargetSeqNum(60);
    const { session, transport } = newSession({ store, resetSeqNumOnLogon: true });
    const logon = session.logon();
    await flush();
    expect(lastSent(transport).get(Tag.MsgSeqNum)).toBe('1');
    transport.receive(fromServer(MsgType.Logon, 1, [[Tag.ResetSeqNumFlag, 'Y']]));
    await logon;
    expect(await store.getNextTargetSeqNum()).toBe(2);
  });

  it('continues persisted sequence numbers when not resetting', async () => {
    const store = new MemoryStore();
    await store.setNextSenderSeqNum(50);
    await store.setNextTargetSeqNum(60);
    const { session, transport } = newSession({ store });
    const logon = session.logon();
    await flush();
    expect(lastSent(transport).get(Tag.MsgSeqNum)).toBe('50');
    transport.receive(fromServer(MsgType.Logon, 60));
    await logon;
    expect(await store.getNextSenderSeqNum()).toBe(51);
    expect(await store.getNextTargetSeqNum()).toBe(61);
  });

  it('honours a counterparty ResetSeqNumFlag on its Logon', async () => {
    const store = new MemoryStore();
    await store.setNextTargetSeqNum(40);
    const { session, transport } = newSession({ store });
    const logon = session.logon();
    await flush();
    transport.receive(fromServer(MsgType.Logon, 1, [[Tag.ResetSeqNumFlag, 'Y']]));
    await logon;
    expect(session.state).toBe(SessionState.LoggedOn);
    expect(await store.getNextTargetSeqNum()).toBe(2);
  });

  it('logs on but requests a resend when the Logon sequence number is ahead', async () => {
    const { session, transport } = newSession();
    const logon = session.logon();
    await flush();
    transport.receive(fromServer(MsgType.Logon, 5));
    await logon;
    await flush();
    expect(session.state).toBe(SessionState.LoggedOn);
    const req = lastSent(transport);
    expect(req.msgType).toBe(MsgType.ResendRequest);
    expect(req.get(Tag.BeginSeqNo)).toBe('1');
    expect(req.get(Tag.EndSeqNo)).toBe('0');
  });

  it('rejects when no Logon reply arrives in time', async () => {
    const { session } = newSession({ responseTimeoutMs: 30 });
    await expect(session.logon()).rejects.toThrow(/Logon response timeout/);
  });

  it('rejects with the counterparty reason when it answers with Logout', async () => {
    const { session, transport } = newSession();
    const logon = session.logon();
    await flush();
    transport.receive(fromServer(MsgType.Logout, 1, [[Tag.Text, 'Invalid SenderCompID']]));
    await expect(logon).rejects.toThrow(/Invalid SenderCompID/);
    expect(session.state).toBe(SessionState.Disconnected);
  });

  it('rejects when the connection drops while waiting', async () => {
    const { session, transport } = newSession();
    const logon = session.logon();
    await flush();
    transport.close();
    await expect(logon).rejects.toThrow(/Disconnected while waiting for Logon/);
  });

  it('does not reconnect if the transport is already connected', async () => {
    const { session, transport } = newSession();
    await transport.connect();
    let connects = 0;
    transport.on('connect', () => connects++);
    void session.logon().catch(() => undefined);
    await flush();
    expect(connects).toBe(0);
    expect(sent(transport)).toHaveLength(1);
  });

  it('becomes logged on via the shared helper', async () => {
    const { session } = await loggedOnSession();
    expect(session.state).toBe(SessionState.LoggedOn);
  });
});
