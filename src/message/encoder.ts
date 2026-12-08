import { SOH, Tag } from '../constants/index.js';
import { checksumBytes } from './checksum.js';
import type { Message } from './Message.js';

const MANAGED_TAGS = new Set<number>([Tag.BeginString, Tag.BodyLength, Tag.CheckSum]);

/**
 * Standard header tags (after 8/9/35), in the order they are written.
 * Strict engines (e.g. QuickFIX) reject messages whose header fields appear after body fields.
 */
const HEADER_TAGS: readonly number[] = [
  Tag.SenderCompID, // 49
  Tag.TargetCompID, // 56
  115, // OnBehalfOfCompID
  128, // DeliverToCompID
  90, // SecureDataLen
  91, // SecureData
  Tag.MsgSeqNum, // 34
  50, // SenderSubID
  142, // SenderLocationID
  57, // TargetSubID
  143, // TargetLocationID
  116, // OnBehalfOfSubID
  144, // OnBehalfOfLocationID
  129, // DeliverToSubID
  145, // DeliverToLocationID
  Tag.PossDupFlag, // 43
  97, // PossResend
  Tag.SendingTime, // 52
  Tag.OrigSendingTime, // 122
  212, // XmlDataLen
  213, // XmlData
  347, // MessageEncoding
  369, // LastMsgSeqNumProcessed
  627, // NoHops
  1128, // ApplVerID
  1129, // CstmApplVerID
];
/** tag → position in HEADER_TAGS, or -1. Array lookup is cheaper than a Set/Map on the hot path. */
const MAX_HEADER_TAG = 2048;
const HEADER_POSITION = new Int16Array(MAX_HEADER_TAG).fill(-1);
HEADER_TAGS.forEach((tag, i) => (HEADER_POSITION[tag] = i));

/** Reused scratch slots for header fields. encode() is synchronous, so sharing is safe. */
const headerSlots: Array<string | undefined> = new Array(HEADER_TAGS.length).fill(undefined);

const ZERO = 48; // '0'

/**
 * Serialize a message to wire format, computing BodyLength (9) and CheckSum (10).
 * Field order: 8, 9, 35, standard header, then body fields in insertion order, then 10.
 *
 * Single pass over the fields; the output is written straight into one Buffer and the
 * checksum is computed over those bytes, with no intermediate copies.
 */
export function encode(message: Message, beginString: string): Buffer {
  let msgType: string | undefined;
  let body = '';
  for (const { tag, value } of message.fields) {
    if (tag === Tag.MsgType) {
      msgType ??= value;
      continue;
    }
    if (MANAGED_TAGS.has(tag)) continue;
    const pos = tag < MAX_HEADER_TAG ? HEADER_POSITION[tag]! : -1;
    if (pos >= 0) headerSlots[pos] = (headerSlots[pos] ?? '') + `${tag}=${value}${SOH}`;
    else body += `${tag}=${value}${SOH}`;
  }

  let header = '';
  for (let i = 0; i < headerSlots.length; i++) {
    if (headerSlots[i] !== undefined) {
      header += headerSlots[i];
      headerSlots[i] = undefined; // reset the scratch space for the next call
    }
  }
  if (msgType === undefined) throw new Error('Cannot encode a message without MsgType (35)');

  // latin1: one byte per character, so string length == byte length.
  const payload = `${Tag.MsgType}=${msgType}${SOH}${header}${body}`;
  const prefix = `${Tag.BeginString}=${beginString}${SOH}${Tag.BodyLength}=${payload.length}${SOH}`;
  const out = Buffer.allocUnsafe(prefix.length + payload.length + 7);
  let offset = out.write(prefix, 0, 'latin1');
  offset += out.write(payload, offset, 'latin1');

  const sum = checksumBytes(out, 0, offset);
  out[offset] = 49; // '1'
  out[offset + 1] = 48; // '0'
  out[offset + 2] = 61; // '='
  out[offset + 3] = ZERO + Math.floor(sum / 100);
  out[offset + 4] = ZERO + (Math.floor(sum / 10) % 10);
  out[offset + 5] = ZERO + (sum % 10);
  out[offset + 6] = 1; // SOH
  return out;
}
