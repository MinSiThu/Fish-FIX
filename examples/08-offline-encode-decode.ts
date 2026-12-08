/**
 * 08 — Encode and decode FIX messages (no network)
 * ================================================
 * A tour of the message layer. No broker or .env file is needed, so this is a good
 * first example if you are new to FIX.
 *
 * What you will learn
 *   1. A FIX message is a list of tag=value fields separated by SOH (byte 0x01).
 *   2. encode() adds BeginString (8), BodyLength (9) and CheckSum (10) for you.
 *   3. decode() turns bytes back into a Message and rejects corrupted data.
 *   4. FixParser splits a TCP byte stream into whole messages, however it is chunked.
 *   5. Repeating groups: a count field followed by repeated entries, built with add().
 *
 * Run
 *   npx tsx examples/08-offline-encode-decode.ts
 */
import {
  checksum,
  decode,
  encode,
  FixParser,
  Message,
  MsgType,
  OrdType,
  Side,
  SOH,
  Tag,
} from '../src/index.js';
import { explain, wire } from './_shared.js';

const heading = (text: string) => console.log(`\n=== ${text} ${'='.repeat(60 - text.length)}`);

// 1. Build a message ---------------------------------------------------------
heading('1. Build an order');
const order = new Message(MsgType.NewOrderSingle)
  .set(Tag.SenderCompID, 'MY_FIRM')
  .set(Tag.TargetCompID, 'BROKER')
  .set(Tag.MsgSeqNum, 7)
  .set(Tag.SendingTime, new Date(Date.UTC(2026, 0, 15, 14, 30, 0)))
  .set(Tag.ClOrdID, 'demo-1')
  .set(Tag.Symbol, 'BRK.B')
  .set(Tag.Side, Side.Buy)
  .set(Tag.OrderQty, 5)
  .set(Tag.OrdType, OrdType.Limit)
  .set(Tag.Price, 455.2) // numbers become strings: "455.2"
  .set(Tag.TransactTime, new Date(Date.UTC(2026, 0, 15, 14, 30, 0)));
console.log(explain(order));

// 2. Encode ------------------------------------------------------------------
heading('2. Encode to wire format');
const raw = encode(order, 'FIX.4.4');
console.log(wire(raw));
const text = raw.toString('latin1');
const bodyStart = text.indexOf(SOH, text.indexOf('9=')) + 1;
const bodyEnd = text.indexOf('10=');
console.log(`\nBodyLength (9) = ${bodyEnd - bodyStart}: bytes from 35= up to (not including) 10=`);
console.log(
  `CheckSum  (10) = ${checksum(text.slice(0, bodyEnd))}: sum of all earlier bytes mod 256`,
);
console.log('Header fields (49, 56, 34, 52) are moved right after 35, as the spec requires.');

// 3. Decode, and detect corruption --------------------------------------------
heading('3. Decode');
const decoded = decode(raw);
console.log(
  `MsgType ${decoded.msgType}, Symbol ${decoded.get(Tag.Symbol)}, Qty ${decoded.getNumber(Tag.OrderQty)}`,
);
console.log('As JSON:', JSON.stringify(decoded.toJSON()));

const tampered = text.replace('38=5', '38=9'); // someone changed the quantity
try {
  decode(tampered);
} catch (err) {
  console.log(`Tampered copy rejected: ${(err as Error).message}`);
}

// 4. Stream parsing ----------------------------------------------------------
heading('4. Parse a chunked TCP stream');
const parser = new FixParser();
parser.on('message', (m) => console.log(`  parsed ${m.msgType} seq ${m.seqNum}`));
const hb = (seq: number) =>
  encode(new Message(MsgType.Heartbeat).set(Tag.MsgSeqNum, seq), 'FIX.4.4');
const stream = Buffer.concat([hb(1), hb(2), raw, hb(8)]);
// TCP gives no message boundaries: feed the bytes in awkward 13-byte pieces.
for (let i = 0; i < stream.length; i += 13) parser.push(stream.subarray(i, i + 13));

// 5. Repeating groups ----------------------------------------------------------
heading('5. Repeating group: market data request');
// NoMDEntryTypes (267) = 2, then one MDEntryType (269) per entry: 0 = Bid, 1 = Offer.
// NoRelatedSym (146) = 3, then one Symbol (55) per entry.
// set() would overwrite repeated tags; add() appends, which is what groups need.
const mdRequest = new Message(MsgType.MarketDataRequest)
  .set(262, 'md-1') // MDReqID
  .set(263, 1) // SubscriptionRequestType: 1 = snapshot + updates
  .set(264, 1) // MarketDepth: 1 = top of book
  .add(267, 2)
  .add(269, 0)
  .add(269, 1)
  .add(146, 3)
  .add(Tag.Symbol, 'AAPL')
  .add(Tag.Symbol, 'MSFT')
  .add(Tag.Symbol, 'GOOGL');
console.log(wire(encode(mdRequest, 'FIX.4.4')));
console.log('All symbols:', decode(encode(mdRequest, 'FIX.4.4')).getAll(Tag.Symbol));
