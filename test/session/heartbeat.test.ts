import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MsgType, Tag } from '../../src/index.js';
import { flush, fromServer, loggedOnSession, sent } from '../helpers/fixtures.js';

// Fake only timers/Date; setImmediate stays real so flush() keeps working.
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => vi.useRealTimers());

const types = (t: Parameters<typeof sent>[0]) => sent(t).map((m) => m.msgType);

describe('Session heartbeats', () => {
  it('sends a Heartbeat after HeartBtInt seconds of outbound silence', async () => {
    const { transport } = await loggedOnSession({ heartbeatIntervalSec: 30 });
    await vi.advanceTimersByTimeAsync(29_000);
    expect(types(transport)).toEqual(['A']);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(types(transport)).toEqual(['A', '0']);
  });

  it('sends a TestRequest when the counterparty is silent too long', async () => {
    const { transport } = await loggedOnSession({ heartbeatIntervalSec: 30 });
    await vi.advanceTimersByTimeAsync(36_000);
    const test = sent(transport).find((m) => m.msgType === MsgType.TestRequest);
    expect(test?.get(Tag.TestReqID)).toBeTruthy();
  });

  it('does not send a TestRequest while inbound traffic keeps arriving', async () => {
    const { transport } = await loggedOnSession({ heartbeatIntervalSec: 30 });
    for (let seq = 2; seq <= 4; seq++) {
      await vi.advanceTimersByTimeAsync(20_000);
      transport.receive(fromServer(MsgType.Heartbeat, seq));
      await flush();
    }
    expect(types(transport)).not.toContain(MsgType.TestRequest);
  });

  it('clears the pending TestRequest when the matching Heartbeat arrives', async () => {
    const { transport, errors } = await loggedOnSession({ heartbeatIntervalSec: 30 });
    await vi.advanceTimersByTimeAsync(36_000);
    const id = sent(transport)
      .find((m) => m.msgType === MsgType.TestRequest)!
      .get(Tag.TestReqID)!;
    transport.receive(fromServer(MsgType.Heartbeat, 2, [[Tag.TestReqID, id]]));
    await flush();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(errors).toEqual([]);
    expect(transport.connected).toBe(true);
  });

  it('disconnects when the TestRequest goes unanswered', async () => {
    const { transport, errors } = await loggedOnSession({ heartbeatIntervalSec: 30 });
    await vi.advanceTimersByTimeAsync(61_000);
    expect(errors[0]?.message).toMatch(/unresponsive/);
    expect(transport.connected).toBe(false);
  });

  it('stops heartbeating after disconnect', async () => {
    const { transport } = await loggedOnSession({ heartbeatIntervalSec: 30 });
    transport.close();
    const count = transport.written.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(transport.written.length).toBe(count);
  });
});
