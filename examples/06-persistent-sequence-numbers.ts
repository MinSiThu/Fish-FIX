/**
 * 06 — Persistent sequence numbers (custom MessageStore)
 * =======================================================
 * Every FIX message carries a MsgSeqNum (34). Production sessions keep counting
 * across restarts and days, so both sides can detect lost messages and ask for them
 * again (ResendRequest). That means your app must remember:
 *
 *   - the next sequence number it will send,
 *   - the next sequence number it expects to receive,
 *   - the messages it sent, so it can replay them if asked.
 *
 * The built-in MemoryStore forgets all this when the process exits. This example
 * implements the MessageStore interface with a JSON file instead.
 *
 * Try it: run it twice. The first run starts at 1 (and asks the broker to reset).
 * The second run continues where the first stopped. If the broker has reset in the
 * meantime, it sends a ResendRequest and the session answers it from this store.
 *
 * Run
 *   npm run example examples/06-persistent-sequence-numbers.ts
 *   rm -rf .fix-store   # start over
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  createClient,
  Message,
  MsgType,
  OrdType,
  Side,
  Tag,
  type MessageStore,
} from '../src/index.js';
import { loadConfig, newClOrdId, sleep } from './_shared.js';

interface StoreFile {
  nextSender: number;
  nextTarget: number;
  /** Sent application messages, by sequence number, base64-encoded. */
  sent: Record<number, string>;
}

/**
 * A minimal file-backed store. It rewrites the whole file on every change, which is
 * fine for an example. A production store would append to a log or use a database.
 */
class FileStore implements MessageStore {
  private data: StoreFile;

  constructor(private readonly path: string) {
    this.data = existsSync(path)
      ? (JSON.parse(readFileSync(path, 'utf8')) as StoreFile)
      : { nextSender: 1, nextTarget: 1, sent: {} };
  }

  /** True when no earlier run has saved state. */
  get isFresh(): boolean {
    return !existsSync(this.path);
  }

  private save() {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.data, null, 2));
  }

  async getNextSenderSeqNum() {
    return this.data.nextSender;
  }
  async getNextTargetSeqNum() {
    return this.data.nextTarget;
  }
  async setNextSenderSeqNum(seq: number) {
    this.data.nextSender = seq;
    this.save();
  }
  async setNextTargetSeqNum(seq: number) {
    this.data.nextTarget = seq;
    this.save();
  }
  async saveSent(seq: number, raw: Buffer) {
    this.data.sent[seq] = raw.toString('base64');
    this.save();
  }
  async getSent(begin: number, end: number) {
    const last = end === 0 ? Infinity : end;
    return Object.entries(this.data.sent)
      .map(([seq, b64]) => ({ seq: Number(seq), raw: Buffer.from(b64, 'base64') }))
      .filter(({ seq }) => seq >= begin && seq <= last)
      .sort((a, b) => a.seq - b.seq);
  }
  async reset() {
    this.data = { nextSender: 1, nextTarget: 1, sent: {} };
    this.save();
  }
}

const config = loadConfig();
const store = new FileStore(`.fix-store/${config.senderCompID}-${config.targetCompID}.json`);
const firstRun = store.isFresh;

console.log(
  firstRun
    ? 'No saved state: this run starts at MsgSeqNum 1 and asks the broker to reset.'
    : `Saved state found: continuing from MsgSeqNum ${await store.getNextSenderSeqNum()}.`,
);

const session = createClient({ ...config, store, resetSeqNumOnLogon: firstRun });
session.on('error', (err) => console.error('session error:', err.message));
session.on('outbound', (msg) => console.log(`→ ${msg.msgType} seq ${msg.seqNum}`));
session.on('inbound', (msg) => {
  const note =
    msg.msgType === MsgType.ResendRequest
      ? '  (broker asks us to replay; answered from the store)'
      : '';
  console.log(`← ${msg.msgType} seq ${msg.seqNum}${note}`);
});

await session.logon();
await session.send(
  new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, newClOrdId('persist'))
    .set(Tag.Symbol, 'KO')
    .set(Tag.Side, Side.Buy)
    .set(Tag.OrderQty, 10)
    .set(Tag.OrdType, OrdType.Limit)
    .set(Tag.Price, '60.00')
    .set(Tag.TransactTime, new Date()),
);
await sleep(1_500);
await session.logout();

console.log(
  `\nSaved: next outgoing MsgSeqNum ${await store.getNextSenderSeqNum()},` +
    ` next expected incoming ${await store.getNextTargetSeqNum()}. Run again to continue.`,
);
