import { SOH, Tag } from '../constants/index.js';
import { checksum } from './checksum.js';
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
const HEADER_TAG_SET = new Set(HEADER_TAGS);

/**
 * Serialize a message to wire format, computing BodyLength (9) and CheckSum (10).
 * Field order: 8, 9, 35, standard header, then body fields in insertion order, then 10.
 */
export function encode(message: Message, beginString: string): Buffer {
  const msgType = message.msgType;
  if (msgType === undefined) throw new Error('Cannot encode a message without MsgType (35)');

  let header = `${Tag.MsgType}=${msgType}${SOH}`;
  for (const tag of HEADER_TAGS) {
    for (const value of message.getAll(tag)) header += `${tag}=${value}${SOH}`;
  }

  let body = '';
  for (const { tag, value } of message.fields) {
    if (tag === Tag.MsgType || MANAGED_TAGS.has(tag) || HEADER_TAG_SET.has(tag)) continue;
    body += `${tag}=${value}${SOH}`;
  }

  const payload = header + body;
  const bodyLength = Buffer.byteLength(payload, 'latin1');
  const prefix = `${Tag.BeginString}=${beginString}${SOH}${Tag.BodyLength}=${bodyLength}${SOH}`;
  const withoutTrailer = prefix + payload;
  return Buffer.from(
    `${withoutTrailer}${Tag.CheckSum}=${checksum(withoutTrailer)}${SOH}`,
    'latin1',
  );
}
