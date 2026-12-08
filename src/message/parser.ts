import { EventEmitter } from 'node:events';
import { SOH, Tag } from '../constants/index.js';
import { FixParseError } from '../errors.js';
import { checksum } from './checksum.js';
import { Message } from './Message.js';

const SOH_BYTE = SOH.charCodeAt(0);
const CHECKSUM_FIELD_LENGTH = 7; // "10=XXX\x01"

/** Decode one complete wire-format message. */
export function decode(raw: Buffer | string, { validate = true } = {}): Message {
  const text = typeof raw === 'string' ? raw : raw.toString('latin1');
  const message = new Message();
  for (const part of text.split(SOH)) {
    if (part === '') continue;
    const eq = part.indexOf('=');
    if (eq <= 0) throw new FixParseError(`Malformed field: "${part}"`);
    const tag = Number(part.slice(0, eq));
    if (!Number.isInteger(tag)) throw new FixParseError(`Non-numeric tag: "${part}"`);
    message.add(tag, part.slice(eq + 1));
  }

  if (validate) {
    const expected = message.get(Tag.CheckSum);
    const end = text.lastIndexOf(`${SOH}${Tag.CheckSum}=`) + 1;
    if (expected === undefined || end === 0) throw new FixParseError('Missing CheckSum (10)');
    const actual = checksum(text.slice(0, end));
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

  push(chunk: Buffer): void {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

    for (;;) {
      const frameLength = this.nextFrameLength();
      if (frameLength === undefined) return;
      const raw = this.buffer.subarray(0, frameLength);
      this.buffer = this.buffer.subarray(frameLength);
      try {
        this.emit('message', decode(raw), Buffer.from(raw));
      } catch (err) {
        this.emit('error', err as Error);
      }
    }
  }

  reset(): void {
    this.buffer = Buffer.alloc(0);
  }

  /** Returns the total length of the next complete frame, or undefined if more data is needed. */
  private nextFrameLength(): number | undefined {
    const firstSoh = this.buffer.indexOf(SOH_BYTE);
    if (firstSoh === -1) return undefined;
    const secondSoh = this.buffer.indexOf(SOH_BYTE, firstSoh + 1);
    if (secondSoh === -1) return undefined;

    const lengthField = this.buffer.subarray(firstSoh + 1, secondSoh).toString('latin1');
    const match = /^9=(\d+)$/.exec(lengthField);
    if (!match) {
      // Unrecoverable framing: drop the buffer so we resync on the next message.
      this.buffer = Buffer.alloc(0);
      this.emit('error', new FixParseError(`Expected BodyLength (9), got "${lengthField}"`));
      return undefined;
    }

    const total = secondSoh + 1 + Number(match[1]) + CHECKSUM_FIELD_LENGTH;
    return this.buffer.length >= total ? total : undefined;
  }
}
