import { EventEmitter } from 'node:events';
import { SOH, Tag } from '../constants/index.js';
import { FixParseError } from '../errors.js';
import { checksumBytes, formatChecksum } from './checksum.js';
import { Message } from './Message.js';

const SOH_BYTE = SOH.charCodeAt(0);
const CHECKSUM_FIELD_LENGTH = 7; // "10=XXX\x01"

/**
 * Decode one complete wire-format message.
 * Scans the text once (no split array); the checksum is verified on the raw bytes.
 */
export function decode(raw: Buffer | string, { validate = true } = {}): Message {
  const text = typeof raw === 'string' ? raw : raw.toString('latin1');
  const message = new Message();
  const fields = message.fields;
  const length = text.length;
  let checksumFieldStart = -1;
  let pos = 0;

  while (pos < length) {
    let end = text.indexOf(SOH, pos);
    if (end === -1) end = length;
    if (end === pos) {
      pos++; // empty field (e.g. a stray SOH)
      continue;
    }
    const eq = text.indexOf('=', pos);
    if (eq <= pos || eq >= end) {
      throw new FixParseError(`Malformed field: "${text.slice(pos, end)}"`);
    }
    let tag = 0;
    for (let i = pos; i < eq; i++) {
      const digit = text.charCodeAt(i) - 48;
      if (digit < 0 || digit > 9) {
        throw new FixParseError(`Non-numeric tag: "${text.slice(pos, end)}"`);
      }
      tag = tag * 10 + digit;
    }
    if (tag === Tag.CheckSum) checksumFieldStart = pos;
    fields.push({ tag, value: text.slice(eq + 1, end) });
    pos = end + 1;
  }

  if (validate) {
    if (checksumFieldStart <= 0) throw new FixParseError('Missing CheckSum (10)');
    // latin1 maps characters to bytes 1:1, so text offsets are byte offsets.
    const bytes = typeof raw === 'string' ? Buffer.from(raw, 'latin1') : raw;
    const actual = formatChecksum(checksumBytes(bytes, 0, checksumFieldStart));
    const expected = message.get(Tag.CheckSum);
    if (actual !== expected) {
      throw new FixParseError(`CheckSum mismatch: expected ${expected}, computed ${actual}`);
    }
  }
  return message;
}

export interface FixParserEvents {
  message: [message: Message, raw: Buffer];
  error: [error: Error];
}

/**
 * Streaming parser: feed it TCP chunks, it emits whole messages.
 * Frames using BodyLength (9) so that SOH inside data fields does not break framing.
 */
export class FixParser extends EventEmitter<FixParserEvents> {
  private buffer: Buffer = Buffer.alloc(0);
  /** Start of unconsumed data in `buffer`. Advancing an offset avoids re-slicing per message. */
  private offset = 0;

  push(chunk: Buffer): void {
    if (this.offset >= this.buffer.length) this.buffer = chunk;
    else this.buffer = Buffer.concat([this.buffer.subarray(this.offset), chunk]);
    this.offset = 0;

    for (;;) {
      const end = this.nextFrameEnd();
      if (end === undefined) return;
      // `raw` is a view of the received bytes, not a copy. Node never reuses socket chunks,
      // so it is safe to keep; it does keep the chunk it came from alive.
      const raw = this.buffer.subarray(this.offset, end);
      this.offset = end;
      try {
        this.emit('message', decode(raw), raw);
      } catch (err) {
        this.emit('error', err as Error);
      }
    }
  }

  reset(): void {
    this.buffer = Buffer.alloc(0);
    this.offset = 0;
  }

  /** Returns the end offset of the next complete frame, or undefined if more data is needed. */
  private nextFrameEnd(): number | undefined {
    const buf = this.buffer;
    const firstSoh = buf.indexOf(SOH_BYTE, this.offset);
    if (firstSoh === -1) return undefined;
    const secondSoh = buf.indexOf(SOH_BYTE, firstSoh + 1);
    if (secondSoh === -1) return undefined;

    // Expect "9=<digits>" between the first and second SOH; parse the digits in place.
    let bodyLength = 0;
    let valid = secondSoh - firstSoh > 3 && buf[firstSoh + 1] === 57 && buf[firstSoh + 2] === 61;
    for (let i = firstSoh + 3; valid && i < secondSoh; i++) {
      const digit = buf[i]! - 48;
      if (digit < 0 || digit > 9) valid = false;
      else bodyLength = bodyLength * 10 + digit;
    }
    if (!valid) {
      // Unrecoverable framing: drop the buffer so we resync on the next message.
      const lengthField = buf.subarray(firstSoh + 1, secondSoh).toString('latin1');
      this.reset();
      this.emit('error', new FixParseError(`Expected BodyLength (9), got "${lengthField}"`));
      return undefined;
    }

    const end = secondSoh + 1 + bodyLength + CHECKSUM_FIELD_LENGTH;
    return buf.length >= end ? end : undefined;
  }
}
