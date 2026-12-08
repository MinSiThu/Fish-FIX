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
  /** Inbound processing is async (store I/O); this chain keeps it strictly ordered. */
  private inboundQueue: Promise<void> = Promise.resolve();
  /**
   * Outbound sends are serialized: reading the next MsgSeqNum, persisting it and writing
   * must be atomic, or concurrent send() calls would reuse the same sequence number.
   */
  private outboundQueue: Promise<unknown> = Promise.resolve();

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
    this.parser.on('message', (msg, raw) => {
      this.inboundQueue = this.inboundQueue
        .then(() => this.onMessage(msg, raw))
        .catch((err: Error) => void this.emit('error', err));
    });
    this.parser.on('error', (err) => this.emit('error', err));
  }

  get state(): SessionState {
    return this._state;
  }

  /** Connect (if needed) and log on. Resolves when the counterparty's Logon arrives. */
  async logon(): Promise<Message> {
    if (!this.transport.connected) await this.transport.connect();
    if (this.options.resetSeqNumOnLogon) await this.store.reset();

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
    await this.sendRaw(logon);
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
    await this.sendRaw(logout);
    this.setState(SessionState.LogoutSent);
    await response;
    await this.disconnect();
  }

  /** Close the transport and resolve once it has actually closed. */
  private disconnect(): Promise<void> {
    if (!this.transport.connected) return Promise.resolve();
    const closed = new Promise<void>((r) => this.transport.once('close', () => r()));
    this.transport.close();
    return closed;
  }

  /** Send an application message. Returns its MsgSeqNum. */
  async send(message: Message): Promise<number> {
    if (this._state !== SessionState.LoggedOn) {
      throw new FixSessionError(`Cannot send application message in state "${this._state}"`);
    }
    return this.sendRaw(message);
  }

  private sendRaw(message: Message, options: { persist?: boolean } = {}): Promise<number> {
    const run = this.outboundQueue.then(() => this.writeNext(message, options));
    this.outboundQueue = run.catch(() => undefined);
    return run;
  }

  private async writeNext(
    message: Message,
    { persist = !message.isAdmin }: { persist?: boolean },
  ): Promise<number> {
    const seq = await this.store.getNextSenderSeqNum();
    message
      .set(Tag.SenderCompID, this.options.senderCompID)
      .set(Tag.TargetCompID, this.options.targetCompID)
      .set(Tag.MsgSeqNum, seq)
      .set(Tag.SendingTime, toUtcTimestamp());
    const raw = encode(message, this.options.beginString);
    await this.store.setNextSenderSeqNum(seq + 1);
    if (persist) await this.store.saveSent(seq, raw);
    this.transport.write(raw);
    this.lastSentAt = Date.now();
    this.emit('outbound', message, raw);
    return seq;
  }

  private async onMessage(msg: Message, raw: Buffer): Promise<void> {
    this.lastReceivedAt = Date.now();
    this.emit('inbound', msg, raw);

    const type = msg.msgType;
    const seq = msg.seqNum ?? 0;

    if (type === MsgType.Logon && msg.get(Tag.ResetSeqNumFlag) === 'Y') {
      await this.store.setNextTargetSeqNum(1);
    }
    // SequenceReset is processed regardless of its own seq number.
    if (type === MsgType.SequenceReset) return this.onSequenceReset(msg);

    const expected = await this.store.getNextTargetSeqNum();
    if (seq > expected) {
      // TODO: queue out-of-order messages and replay once the gap is filled.
      await this.sendRaw(
        new Message(MsgType.ResendRequest).set(Tag.BeginSeqNo, expected).set(Tag.EndSeqNo, 0),
      );
      if (type !== MsgType.Logon) return;
    } else if (seq < expected) {
      if (msg.get(Tag.PossDupFlag) === 'Y') return; // duplicate, ignore
      // Fatal per spec: send Logout and disconnect without waiting for a reply.
      // (Waiting here would deadlock: this handler blocks the inbound queue.)
      const error = new FixSessionError(`MsgSeqNum too low: expected ${expected}, got ${seq}`);
      await this.sendRaw(new Message(MsgType.Logout).set(Tag.Text, error.message));
      this.setState(SessionState.LogoutSent);
      this.transport.close();
      throw error;
    } else {
      await this.store.setNextTargetSeqNum(expected + 1);
    }

    if (msg.isAdmin) {
      this.emit('adminMessage', msg);
      await this.onAdminMessage(msg);
    } else {
      this.emit('message', msg);
    }
  }

  private async onAdminMessage(msg: Message): Promise<void> {
    switch (msg.msgType) {
      case MsgType.Logon:
        this.setState(SessionState.LoggedOn);
        this.logoutEmitted = false;
        this.startHeartbeat();
        this.emit('logon', msg);
        break;
      case MsgType.Logout:
        if (this._state !== SessionState.LogoutSent) {
          await this.sendRaw(new Message(MsgType.Logout));
          this.setState(SessionState.LogoutSent);
        }
        this.emitLogout(msg);
        this.transport.close();
        break;
      case MsgType.TestRequest: {
        const hb = new Message(MsgType.Heartbeat);
        const id = msg.get(Tag.TestReqID);
        if (id !== undefined) hb.set(Tag.TestReqID, id);
        await this.sendRaw(hb);
        break;
      }
      case MsgType.Heartbeat:
        if (msg.get(Tag.TestReqID) === this.pendingTestReqId) this.pendingTestReqId = undefined;
        break;
      case MsgType.ResendRequest:
        await this.onResendRequest(msg);
        break;
      case MsgType.Reject:
        this.emit(
          'error',
          new FixSessionError(`Session Reject: ${msg.get(Tag.Text) ?? 'no reason'}`),
        );
        break;
    }
  }

  private async onSequenceReset(msg: Message): Promise<void> {
    const newSeq = msg.getNumber(Tag.NewSeqNo);
    if (newSeq === undefined) throw new FixSessionError('SequenceReset missing NewSeqNo (36)');
    await this.store.setNextTargetSeqNum(newSeq);
    this.emit('adminMessage', msg);
  }

  /** Replay stored application messages with PossDupFlag; gap-fill admin messages. */
  private async onResendRequest(msg: Message): Promise<void> {
    const begin = msg.getNumber(Tag.BeginSeqNo) ?? 1;
    const end = msg.getNumber(Tag.EndSeqNo) ?? 0;
    const nextSeq = await this.store.getNextSenderSeqNum();
    const stored = await this.store.getSent(begin, end);
    const last = end === 0 ? nextSeq - 1 : Math.min(end, nextSeq - 1);

    let cursor = begin;
    const gapFill = (from: number, to: number) => {
      const reset = new Message(MsgType.SequenceReset)
        .set(Tag.SenderCompID, this.options.senderCompID)
        .set(Tag.TargetCompID, this.options.targetCompID)
        .set(Tag.MsgSeqNum, from)
        .set(Tag.PossDupFlag, true)
        .set(Tag.SendingTime, toUtcTimestamp())
        .set(Tag.GapFillFlag, true)
        .set(Tag.NewSeqNo, to);
      this.transport.write(encode(reset, this.options.beginString));
    };

    for (const { seq, raw } of stored) {
      if (seq > cursor) gapFill(cursor, seq);
      const original = decode(raw, { validate: false });
      original
        .set(Tag.PossDupFlag, true)
        .set(Tag.OrigSendingTime, original.get(Tag.SendingTime) ?? toUtcTimestamp())
        .set(Tag.SendingTime, toUtcTimestamp());
      this.transport.write(encode(original, this.options.beginString));
      cursor = seq + 1;
    }
    if (cursor <= last) gapFill(cursor, last + 1);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    const tickMs = Math.min(1000, this.heartbeatMs);
    this.heartbeatTimer = setInterval(() => {
      const now = Date.now();
      if (now - this.lastSentAt >= this.heartbeatMs) {
        void this.sendRaw(new Message(MsgType.Heartbeat)).catch((e: Error) =>
          this.emit('error', e),
        );
      }
      const silence = now - this.lastReceivedAt;
      if (this.pendingTestReqId !== undefined && silence >= this.heartbeatMs * 2) {
        this.emit('error', new FixSessionError('Counterparty unresponsive; disconnecting'));
        this.transport.close();
      } else if (this.pendingTestReqId === undefined && silence >= this.heartbeatMs * 1.2) {
        this.pendingTestReqId = `TEST-${now}`;
        void this.sendRaw(
          new Message(MsgType.TestRequest).set(Tag.TestReqID, this.pendingTestReqId),
        ).catch((e: Error) => this.emit('error', e));
      }
    }, tickMs);
    this.heartbeatTimer.unref();
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
  }

  private onDisconnect(): void {
    this.stopHeartbeat();
    this.parser.reset();
    this.pendingTestReqId = undefined;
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
