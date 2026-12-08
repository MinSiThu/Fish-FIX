import type { MessageStore } from './MessageStore.js';

/** Non-persistent store. Fine for tests and sessions that reset on every logon. */
export class MemoryStore implements MessageStore {
  private senderSeq = 1;
  private targetSeq = 1;
  private readonly sent = new Map<number, Buffer>();

  async getNextSenderSeqNum() {
    return this.senderSeq;
  }
  async getNextTargetSeqNum() {
    return this.targetSeq;
  }
  async setNextSenderSeqNum(seq: number) {
    this.senderSeq = seq;
  }
  async setNextTargetSeqNum(seq: number) {
    this.targetSeq = seq;
  }
  async saveSent(seq: number, raw: Buffer) {
    this.sent.set(seq, raw);
  }
  async getSent(begin: number, end: number) {
    const last = end === 0 ? Infinity : end;
    return [...this.sent.entries()]
      .filter(([seq]) => seq >= begin && seq <= last)
      .sort(([a], [b]) => a - b)
      .map(([seq, raw]) => ({ seq, raw }));
  }
  async reset() {
    this.senderSeq = 1;
    this.targetSeq = 1;
    this.sent.clear();
  }
}
