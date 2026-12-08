/**
 * Persists sequence numbers and sent messages so a session can survive
 * restarts and answer ResendRequests. Implement this for file/Redis/SQL storage.
 */
export interface MessageStore {
  getNextSenderSeqNum(): Promise<number>;
  getNextTargetSeqNum(): Promise<number>;
  setNextSenderSeqNum(seq: number): Promise<void>;
  setNextTargetSeqNum(seq: number): Promise<void>;
  /** Store an outbound application message for possible resend. */
  saveSent(seq: number, raw: Buffer): Promise<void>;
  /** Fetch outbound messages in [begin, end] (end = 0 means "infinity"). */
  getSent(begin: number, end: number): Promise<Array<{ seq: number; raw: Buffer }>>;
  reset(): Promise<void>;
}
