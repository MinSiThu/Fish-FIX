import { EventEmitter } from 'node:events';
import { MsgType, Tag } from '../constants/index.js';
import { FixSessionError } from '../errors.js';
import { decode, encode, FixParser, Message } from '../message/index.js';
import { MemoryStore, type MessageStore } from '../store/index.js';
import type { Transport } from '../transport/index.js';
import { toUtcTimestamp } from '../utils/time.js';
import { SessionState, type SessionEvents, type SessionOptions } from './types.js';

/**
 * Initiator-side FIX session: logon/logout, heartbeats, test requests,
 * sequence-number tracking, gap detection and resend handling.
 *
 * Latency design: sequence numbers live in memory (loaded from the store at logon), so
 * send() encodes and writes to the socket synchronously, with no awaits or queues on the
 * hot path. Store writes are *issued* before the socket write but not awaited: a
 * synchronous store (MemoryStore, or one using sync file I/O) is fully up to date before
 * the bytes leave; an asynchronous store must apply calls in the order it receives them.
 */
export class Session extends EventEmitter<SessionEvents> {
  private readonly parser = new FixParser();
  private readonly store: MessageStore;
  private readonly heartbeatMs: number;
  private readonly responseTimeoutMs: number;

  private _state: SessionState = SessionState.Disconnected;
  private lastSentAt = 0;
  private lastReceivedAt = 0;
  private pendingTestReqId: string | undefined;
  /** True once 'logout' has been emitted for the current logon, so it fires exactly once. */
  private logoutEmitted = true;
  private heartbeatTimer: NodeJS.Timeout | undefined;
  /** In-memory sequence numbers; the store is the durable copy. Loaded at logon. */
  private nextSenderSeq = 1;
  private nextTargetSeq = 1;
  /** The most recent store write, so resend handling can wait for persistence to settle. */
  private lastStoreWrite: Promise<void> = Promise.resolve();
  /**
   * Inbound messages are processed synchronously. Only resend handling is async; while it
   * runs, later messages queue behind it here so processing order is preserved.
   */
  private inboundBusy: Promise<void> | undefined;

  constructor(
    private readonly transport: Transport,
    private readonly options: SessionOptions,
  ) {
    super();
    this.store = options.store ?? new MemoryStore();
    this.heartbeatMs = (options.heartbeatIntervalSec ?? 30) * 1000;
    this.responseTimeoutMs = options.responseTimeoutMs ?? 10_000;

    transport.on('connect', () => this.setState(SessionState.Connected));
    transport.on('data', (chunk) => this.parser.push(chunk));
    transport.on('close', () => this.onDisconnect());
    transport.on('error', (err) => this.emit('error', err));
    this.parser.on('message', (msg, raw) => this.dispatch(msg, raw));
    this.parser.on('error', (err) => this.emit('error', err));
  }

  get state(): SessionState {
    return this._state;
  }

  /** Connect (if needed) and log on. Resolves when the counterparty's Logon arrives. */
  async logon(): Promise<Message> {
    if (!this.transport.connected) await this.transport.connect();
    if (this.options.resetSeqNumOnLogon) await this.store.reset();
    this.nextSenderSeq = await this.store.getNextSenderSeqNum();
    this.nextTargetSeq = await this.store.getNextTargetSeqNum();

    const logon = new Message(MsgType.Logon)
      .set(Tag.EncryptMethod, 0)
      .set(Tag.HeartBtInt, this.heartbeatMs / 1000);
    if (this.options.resetSeqNumOnLogon) logon.set(Tag.ResetSeqNumFlag, true);
    if (this.options.username) logon.set(Tag.Username, this.options.username);
    if (this.options.password) logon.set(Tag.Password, this.options.password);
    for (const [tag, value] of this.options.logonFields ?? []) logon.set(tag, value);

    const response = this.waitFor('logon', 'Logon', (msg) =>
      msg.msgType === MsgType.Logout
        ? new FixSessionError(`Logon rejected: ${msg.get(Tag.Text) ?? 'no reason given'}`)
        : undefined,
    );
    this.sendRaw(logon);
    this.setState(SessionState.LogonSent);
    return response;
  }

  /** Send Logout and wait for the counterparty's Logout (or timeout), then close. */
  async logout(reason?: string): Promise<void> {
    if (this._state !== SessionState.LoggedOn) {
      await this.disconnect();
      return;
    }
    const logout = new Message(MsgType.Logout);
    if (reason) logout.set(Tag.Text, reason);
    const response = this.waitFor('logout', 'Logout').catch(() => undefined);
    this.sendRaw(logout);
    this.setState(SessionState.LogoutSent);
    await response;
    await this.disconnect();
  }

  /**
   * Close the transport and resolve once it has actually closed. Uses the session state
   * rather than `transport.connected`, which turns false as soon as closing starts.
   */
  private disconnect(): Promise<void> {
    if (this._state === SessionState.Disconnected) return Promise.resolve();
    const closed = new Promise<void>((r) => this.transport.once('close', () => r()));
    this.transport.close();
    return closed;
  }

  /**
   * Send an application message. Returns its MsgSeqNum.
   * The message is encoded and handed to the socket before this call returns; the
   * returned promise only reports the result (or rejects if not logged on).
   */
  async send(message: Message): Promise<number> {
    if (this._state !== SessionState.LoggedOn) {
      throw new FixSessionError(`Cannot send application message in state "${this._state}"`);
    }
    return this.sendRaw(message);
  }

  /**
   * Send a TestRequest (35=1). The counterparty must answer with a Heartbeat carrying the
   * same TestReqID, which arrives as an 'adminMessage'. Useful as an application-level ping.
   * Returns the TestReqID used.
   */
  sendTestRequest(testReqId = `TEST-${Date.now()}`): string {
    if (this._state !== SessionState.LoggedOn) {
      throw new FixSessionError(`Cannot send TestRequest in state "${this._state}"`);
    }
    this.sendRaw(new Message(MsgType.TestRequest).set(Tag.TestReqID, testReqId));
    return testReqId;
  }

  /** Stamp the header, encode and write. Synchronous, so sequence numbers can never race. */
  private sendRaw(message: Message, persist = !message.isAdmin): number {
    const seq = this.nextSenderSeq++;
    message
      .set(Tag.SenderCompID, this.options.senderCompID)
      .set(Tag.TargetCompID, this.options.targetCompID)
      .set(Tag.MsgSeqNum, seq)
      .set(Tag.SendingTime, toUtcTimestamp());
    const raw = encode(message, this.options.beginString);
    this.persist(this.store.setNextSenderSeqNum(seq + 1));
    if (persist) this.persist(this.store.saveSent(seq, raw));
    this.transport.write(raw);
    this.lastSentAt = Date.now();
    this.emit('outbound', message, raw);
    return seq;
  }

  /** Issue a store write without waiting for it; failures surface as 'error' events. */
  private persist(write: Promise<void>): void {
    this.lastStoreWrite = write.catch((err: Error) => {
      this.emit(
        'error',
        new FixSessionError(`MessageStore write failed: ${err.message}`, { cause: err }),
      );
    });
  }

  private setNextTarget(seq: number): void {
    this.nextTargetSeq = seq;
    this.persist(this.store.setNextTargetSeqNum(seq));
  }

  /** Process now if nothing async is pending; otherwise queue behind it to keep order. */
  private dispatch(msg: Message, raw: Buffer): void {
    if (this.inboundBusy) {
      this.trackBusy(this.inboundBusy.then(() => this.process(msg, raw)));
      return;
    }
    const pending = this.process(msg, raw);
    if (pending) this.trackBusy(pending);
  }

  private trackBusy(work: Promise<void>): void {
    const tracked: Promise<void> = work.finally(() => {
      if (this.inboundBusy === tracked) this.inboundBusy = undefined;
    });
    this.inboundBusy = tracked;
  }

  /** Run onMessage, routing sync and async failures to 'error'. */
  private process(msg: Message, raw: Buffer): Promise<void> | undefined {
    try {
      return this.onMessage(msg, raw)?.catch((err: Error) => void this.emit('error', err));
    } catch (err) {
      this.emit('error', err as Error);
      return undefined;
    }
  }

  private onMessage(msg: Message, raw: Buffer): Promise<void> | undefined {
    this.lastReceivedAt = Date.now();
    this.emit('inbound', msg, raw);

    const type = msg.msgType;
    const seq = msg.seqNum ?? 0;

    if (type === MsgType.Logon && msg.get(Tag.ResetSeqNumFlag) === 'Y') this.setNextTarget(1);
    // SequenceReset is processed regardless of its own seq number.
    if (type === MsgType.SequenceReset) return this.onSequenceReset(msg);

    const expected = this.nextTargetSeq;
    if (seq > expected) {
      // TODO: queue out-of-order messages and replay once the gap is filled.
      this.sendRaw(
        new Message(MsgType.ResendRequest).set(Tag.BeginSeqNo, expected).set(Tag.EndSeqNo, 0),
      );
      if (type !== MsgType.Logon) return undefined;
    } else if (seq < expected) {
      if (msg.get(Tag.PossDupFlag) === 'Y') return undefined; // duplicate, ignore
      // Fatal per spec: send Logout and disconnect without waiting for a reply.
      const error = new FixSessionError(`MsgSeqNum too low: expected ${expected}, got ${seq}`);
      this.sendRaw(new Message(MsgType.Logout).set(Tag.Text, error.message));
      this.setState(SessionState.LogoutSent);
      this.transport.close();
      throw error;
    } else {
      this.setNextTarget(expected + 1);
    }

    if (msg.isAdmin) {
      this.emit('adminMessage', msg);
      return this.onAdminMessage(msg);
    }
    this.emit('message', msg);
    return undefined;
  }

  private onAdminMessage(msg: Message): Promise<void> | undefined {
    switch (msg.msgType) {
      case MsgType.Logon:
        this.setState(SessionState.LoggedOn);
        this.logoutEmitted = false;
        this.startHeartbeat();
        this.emit('logon', msg);
        break;
      case MsgType.Logout:
        if (this._state !== SessionState.LogoutSent) {
          this.sendRaw(new Message(MsgType.Logout));
          this.setState(SessionState.LogoutSent);
        }
        this.emitLogout(msg);
        this.transport.close();
        break;
      case MsgType.TestRequest: {
        const hb = new Message(MsgType.Heartbeat);
        const id = msg.get(Tag.TestReqID);
        if (id !== undefined) hb.set(Tag.TestReqID, id);
        this.sendRaw(hb);
        break;
      }
      case MsgType.Heartbeat:
        if (msg.get(Tag.TestReqID) === this.pendingTestReqId) this.pendingTestReqId = undefined;
        break;
      case MsgType.ResendRequest:
        return this.onResendRequest(msg);
      case MsgType.Reject:
        this.emit(
          'error',
          new FixSessionError(`Session Reject: ${msg.get(Tag.Text) ?? 'no reason'}`),
        );
        break;
    }
    return undefined;
  }

  private onSequenceReset(msg: Message): undefined {
    const newSeq = msg.getNumber(Tag.NewSeqNo);
    if (newSeq === undefined) throw new FixSessionError('SequenceReset missing NewSeqNo (36)');
    this.setNextTarget(newSeq);
    this.emit('adminMessage', msg);
    return undefined;
  }

  /** Replay stored application messages with PossDupFlag; gap-fill admin messages. */
  private async onResendRequest(msg: Message): Promise<void> {
    const begin = msg.getNumber(Tag.BeginSeqNo) ?? 1;
    const end = msg.getNumber(Tag.EndSeqNo) ?? 0;
    const nextSeq = this.nextSenderSeq;
    await this.lastStoreWrite; // make sure everything sent so far is in the store
    const stored = await this.store.getSent(begin, end);
    const last = end === 0 ? nextSeq - 1 : Math.min(end, nextSeq - 1);

    let cursor = begin;
    const write = (message: Message) => {
      this.transport.write(encode(message, this.options.beginString));
      this.lastSentAt = Date.now();
    };
    const gapFill = (from: number, to: number) =>
      write(
        new Message(MsgType.SequenceReset)
          .set(Tag.SenderCompID, this.options.senderCompID)
          .set(Tag.TargetCompID, this.options.targetCompID)
          .set(Tag.MsgSeqNum, from)
          .set(Tag.PossDupFlag, true)
          .set(Tag.SendingTime, toUtcTimestamp())
          .set(Tag.GapFillFlag, true)
          .set(Tag.NewSeqNo, to),
      );

    for (const { seq, raw } of stored) {
      if (seq > last) break;
      if (seq > cursor) gapFill(cursor, seq);
      const original = decode(raw, { validate: false });
      original
        .set(Tag.PossDupFlag, true)
        .set(Tag.OrigSendingTime, original.get(Tag.SendingTime) ?? toUtcTimestamp())
        .set(Tag.SendingTime, toUtcTimestamp());
      write(original);
      cursor = seq + 1;
    }
    if (cursor <= last) gapFill(cursor, last + 1);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    const tickMs = Math.min(1000, this.heartbeatMs);
    this.heartbeatTimer = setInterval(() => {
      const now = Date.now();
      if (now - this.lastSentAt >= this.heartbeatMs) this.safeSend(new Message(MsgType.Heartbeat));
      const silence = now - this.lastReceivedAt;
      if (this.pendingTestReqId !== undefined && silence >= this.heartbeatMs * 2) {
        this.emit('error', new FixSessionError('Counterparty unresponsive; disconnecting'));
        this.transport.close();
      } else if (this.pendingTestReqId === undefined && silence >= this.heartbeatMs * 1.2) {
        this.pendingTestReqId = `TEST-${now}`;
        this.safeSend(new Message(MsgType.TestRequest).set(Tag.TestReqID, this.pendingTestReqId));
      }
    }, tickMs);
    this.heartbeatTimer.unref();
  }

  /** Send from a timer: a failure (e.g. socket gone) becomes an 'error' event, not a throw. */
  private safeSend(message: Message): void {
    try {
      this.sendRaw(message);
    } catch (err) {
      this.emit('error', err as Error);
    }
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
  }

  private onDisconnect(): void {
    this.stopHeartbeat();
    this.parser.reset();
    this.pendingTestReqId = undefined;
    this.inboundBusy = undefined;
    this.emitLogout(undefined);
    this.setState(SessionState.Disconnected);
  }

  private emitLogout(msg: Message | undefined): void {
    if (this.logoutEmitted) return;
    this.logoutEmitted = true;
    this.emit('logout', msg);
  }

  private setState(state: SessionState): void {
    if (state === this._state) return;
    this._state = state;
    this.emit('stateChange', state);
  }

  /**
   * Resolve on the next `event`; reject on timeout, disconnect, or when `failOn`
   * returns an error for an inbound admin message.
   */
  private waitFor(
    event: 'logon' | 'logout',
    label: string,
    failOn?: (msg: Message) => Error | undefined,
  ): Promise<Message> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new FixSessionError(`${label} response timeout after ${this.responseTimeoutMs}ms`));
      }, this.responseTimeoutMs);
      const onEvent = (msg: Message | undefined) => {
        cleanup();
        if (msg) resolve(msg);
        else reject(new FixSessionError(`Disconnected while waiting for ${label}`));
      };
      const onClose = () => onEvent(undefined);
      const onAdmin = (msg: Message) => {
        const error = failOn?.(msg);
        if (!error) return;
        cleanup();
        reject(error);
      };
      const cleanup = () => {
        clearTimeout(timer);
        this.off(event, onEvent);
        this.off('adminMessage', onAdmin);
        this.transport.off('close', onClose);
      };
      this.on(event, onEvent);
      this.on('adminMessage', onAdmin);
      this.transport.once('close', onClose);
    });
  }
}
