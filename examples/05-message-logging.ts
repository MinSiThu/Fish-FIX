/**
 * 05 — Message logging and inspection
 * ====================================
 * When something goes wrong in FIX, the raw messages are the first thing anyone asks
 * for. This example records the session two ways:
 *
 *   - logs/fix-<date>.log : one raw message per line, the format brokers and support
 *                           desks expect (SOH shown as "|").
 *   - the console         : each message expanded with tag names and value meanings.
 *
 * What you will learn
 *   - The 'outbound' and 'inbound' events give you every message plus its exact bytes,
 *     including session-level ones (Logon, Heartbeat, Logout).
 *   - How to read a FIX message: 8 BeginString, 9 BodyLength, 35 MsgType, the header,
 *     the body, and 10 CheckSum.
 *
 * Run
 *   npm run example examples/05-message-logging.ts
 */
import { createWriteStream, mkdirSync } from 'node:fs';
import { createClient, decode, Message, MsgType, OrdType, Side, Tag } from '../src/index.js';
import { explain, loadConfig, newClOrdId, sleep } from './_shared.js';

mkdirSync('logs', { recursive: true });
const file = `logs/fix-${new Date().toISOString().slice(0, 10)}.log`;
const log = createWriteStream(file, { flags: 'a' });

const session = createClient(loadConfig({ resetSeqNumOnLogon: true }));
session.on('error', (err) => console.error('session error:', err.message));

function record(direction: 'OUT' | 'IN ', raw: Buffer) {
  // File: timestamp, direction and the exact bytes on the wire, with SOH made visible.
  log.write(
    `${new Date().toISOString()} ${direction} ${raw.toString('latin1').replaceAll('\x01', '|')}\n`,
  );
  // Console: an annotated breakdown that is easy to read.
  const arrow = direction === 'OUT' ? '→ sent' : '← received';
  // Decode the bytes (rather than using the Message object) so you see exactly what
  // went over the wire, in wire order, including 8, 9 and 10.
  console.log(`\n${arrow} (${raw.length} bytes)\n${explain(decode(raw))}`);
}

session.on('outbound', (_msg, raw) => record('OUT', raw));
session.on('inbound', (_msg, raw) => record('IN ', raw));

await session.logon();
await session.send(
  new Message(MsgType.NewOrderSingle)
    .set(Tag.ClOrdID, newClOrdId('log'))
    .set(Tag.Symbol, 'IBM')
    .set(Tag.Side, Side.Sell)
    .set(Tag.OrderQty, 30)
    .set(Tag.OrdType, OrdType.Limit)
    .set(Tag.Price, '225.00')
    .set(Tag.TransactTime, new Date()),
);
await sleep(1_000);
await session.logout('logging example done');

log.end();
console.log(`\nRaw log written to ${file}`);
