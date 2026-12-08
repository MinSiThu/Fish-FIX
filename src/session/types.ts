import type { Message } from '../message/index.js';
import type { MessageStore } from '../store/index.js';

export const SessionState = {
  Disconnected: 'disconnected',
  Connected: 'connected',
  LogonSent: 'logon-sent',
  LoggedOn: 'logged-on',
  LogoutSent: 'logout-sent',
} as const;

export type SessionState = (typeof SessionState)[keyof typeof SessionState];

export interface SessionOptions {
  /** e.g. "FIX.4.2", "FIX.4.4", "FIXT.1.1" */
  beginString: string;
  senderCompID: string;
  targetCompID: string;
  /** HeartBtInt (108), seconds. Default 30. */
  heartbeatIntervalSec?: number;
  /** Send ResetSeqNumFlag (141=Y) on logon and reset the store. Default false. */
  resetSeqNumOnLogon?: boolean;
  username?: string;
  password?: string;
  /** Extra fields to put on the Logon message (e.g. DefaultApplVerID for FIXT). */
  logonFields?: Array<[number, string | number]>;
  /** How long to wait for a Logon / Logout response. Default 10s. */
  responseTimeoutMs?: number;
  store?: MessageStore;
}

export interface SessionEvents {
  stateChange: [state: SessionState];
  logon: [message: Message];
  logout: [message: Message | undefined];
  /** Application-level message received in sequence. */
  message: [message: Message];
  /** Session-level message received (Heartbeat, TestRequest, ...). */
  adminMessage: [message: Message];
  /** Every outbound message, after encoding. Useful for logging. */
  outbound: [message: Message, raw: Buffer];
  /** Every inbound message, before processing. Useful for logging. */
  inbound: [message: Message, raw: Buffer];
  error: [error: Error];
}
