import { describe, expect, it } from 'vitest';
import { MsgType, SessionState, Tag } from '../../src/index.js';
import { flush, fromServer, lastSent, loggedOnSession, newSession } from '../helpers/fixtures.js';

describe('Session logout', () => {
  it('logout() sends Logout, waits for the reply, then disconnects', async () => {
    const { session, transport } = await loggedOnSession();
    const events: unknown[] = [];
    session.on('logout', (m) => events.push(m));

    const done = session.logout('bye');
    await flush();
    const msg = lastSent(transport);
    expect(msg.msgType).toBe(MsgType.Logout);
    expect(msg.get(Tag.Text)).toBe('bye');
    expect(session.state).toBe(SessionState.LogoutSent);
    expect(transport.connected).toBe(true);

    transport.receive(fromServer(MsgType.Logout, 2));
    await done;
    expect(transport.connected).toBe(false);
    expect(session.state).toBe(SessionState.Disconnected);
    expect(events).toHaveLength(1);
  });

  it('logout() still disconnects if the counterparty never answers', async () => {
    const { session, transport } = await loggedOnSession({ responseTimeoutMs: 30 });
    await session.logout();
    expect(transport.connected).toBe(false);
  });

  it('logout() before logon just closes the connection', async () => {
    const { session, transport } = newSession();
    await transport.connect();
    await session.logout();
    expect(transport.written).toHaveLength(0);
    expect(transport.connected).toBe(false);
  });

  it('answers a counterparty-initiated Logout and emits logout exactly once', async () => {
    const { session, transport } = await loggedOnSession();
    const events: unknown[] = [];
    session.on('logout', (m) => events.push(m));
    transport.receive(fromServer(MsgType.Logout, 2, [[Tag.Text, 'end of day']]));
    await flush();
    expect(lastSent(transport).msgType).toBe(MsgType.Logout);
    expect(transport.connected).toBe(false);
    expect(session.state).toBe(SessionState.Disconnected);
    expect(events).toHaveLength(1);
  });

  it('emits logout(undefined) once when the connection drops unexpectedly', async () => {
    const { session, transport } = await loggedOnSession();
    const events: unknown[] = [];
    session.on('logout', (m) => events.push(m));
    transport.close();
    expect(events).toEqual([undefined]);
    expect(session.state).toBe(SessionState.Disconnected);
  });

  it('can log on again after a disconnect', async () => {
    const { session, transport } = await loggedOnSession({ resetSeqNumOnLogon: true });
    transport.close();
    const logon = session.logon();
    await flush();
    expect(lastSent(transport).get(Tag.MsgSeqNum)).toBe('1');
    transport.receive(fromServer(MsgType.Logon, 1, [[Tag.ResetSeqNumFlag, 'Y']]));
    await logon;
    expect(session.state).toBe(SessionState.LoggedOn);
  });
});
