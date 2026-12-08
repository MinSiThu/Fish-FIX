import {
  decode,
  encode,
  Message,
  MsgType,
  Session,
  Tag,
  type SessionOptions,
} from '../../src/index.js';
import { MockTransport } from './MockTransport.js';

export const BEGIN = 'FIX.4.4';

export const baseOptions: SessionOptions = {
  beginString: BEGIN,
  senderCompID: 'CLIENT',
  targetCompID: 'SERVER',
  heartbeatIntervalSec: 30,
};

/** Build a wire-format message as the counterparty (SERVER → CLIENT) would send it. */
export function fromServer(
  type: string,
  seq: number,
  extra: Array<[number, string | number]> = [],
) {
  return encode(
    new Message(type, [
      [Tag.SenderCompID, 'SERVER'],
      [Tag.TargetCompID, 'CLIENT'],
      [Tag.MsgSeqNum, seq],
      [Tag.SendingTime, '20260101-00:00:00.000'],
      ...extra,
    ]),
    BEGIN,
  );
}

/** Let the session's async inbound queue drain. */
export const flush = () => new Promise<void>((r) => setImmediate(r));

export function newSession(options: Partial<SessionOptions> = {}) {
  const transport = new MockTransport();
  const session = new Session(transport, { ...baseOptions, ...options });
  const errors: Error[] = [];
  session.on('error', (e) => errors.push(e));
  return { transport, session, errors };
}

export async function loggedOnSession(options: Partial<SessionOptions> = {}) {
  const ctx = newSession(options);
  const logon = ctx.session.logon();
  await flush();
  ctx.transport.receive(fromServer(MsgType.Logon, 1, [[Tag.HeartBtInt, 30]]));
  await logon;
  return ctx;
}

export const sent = (t: MockTransport) => t.written.map((b) => decode(b));
export const lastSent = (t: MockTransport) => sent(t).at(-1)!;
