import { describe, expect, it } from 'vitest';
import {
  decode,
  encode,
  FixParseError,
  FixParser,
  Message,
  MsgType,
  SOH,
  Tag,
} from '../../src/index.js';

const hb = (seq: number) =>
  encode(new Message(MsgType.Heartbeat).set(Tag.MsgSeqNum, seq), 'FIX.4.4');

function collect(parser: FixParser) {
  const messages: Message[] = [];
  const errors: Error[] = [];
  parser.on('message', (m) => messages.push(m));
  parser.on('error', (e) => errors.push(e));
  return { messages, errors };
}

describe('decode', () => {
  it('throws on a malformed field', () => {
    expect(() => decode(`8=FIX.4.4${SOH}garbage${SOH}`, { validate: false })).toThrow(
      FixParseError,
    );
  });

  it('throws on a non-numeric tag', () => {
    expect(() => decode(`8=FIX.4.4${SOH}abc=1${SOH}`, { validate: false })).toThrow(/Non-numeric/);
  });

  it('throws when CheckSum is missing', () => {
    expect(() => decode(`8=FIX.4.4${SOH}9=5${SOH}35=0${SOH}`)).toThrow(/Missing CheckSum/);
  });

  it('skips validation when asked', () => {
    const text = hb(1)
      .toString('latin1')
      .replace(/10=\d{3}/, '10=999');
    expect(decode(text, { validate: false }).msgType).toBe('0');
  });

  it('keeps "=" inside values', () => {
    const raw = encode(new Message('D').set(Tag.Text, 'a=b=c'), 'FIX.4.4');
    expect(decode(raw).get(Tag.Text)).toBe('a=b=c');
  });
});

describe('FixParser', () => {
  it('emits several messages from a single chunk', () => {
    const parser = new FixParser();
    const { messages } = collect(parser);
    parser.push(Buffer.concat([hb(1), hb(2), hb(3)]));
    expect(messages.map((m) => m.seqNum)).toEqual([1, 2, 3]);
  });

  it('delivers byte-by-byte input', () => {
    const parser = new FixParser();
    const { messages } = collect(parser);
    const raw = hb(9);
    for (const byte of raw) parser.push(Buffer.from([byte]));
    expect(messages).toHaveLength(1);
    expect(messages[0]!.seqNum).toBe(9);
  });

  it('uses BodyLength for framing, so SOH inside a data field does not split the message', () => {
    // Text containing SOH: decode would split it into fields, but framing must still be correct.
    const raw = encode(new Message('D').set(Tag.Text, `x${SOH}58=y`), 'FIX.4.4');
    const parser = new FixParser();
    const { messages, errors } = collect(parser);
    parser.push(Buffer.concat([raw, hb(2)]));
    expect(errors).toEqual([]);
    expect(messages.map((m) => m.msgType)).toEqual(['D', '0']);
  });

  it('emits an error for a bad checksum and keeps parsing the next message', () => {
    const bad = Buffer.from(
      hb(1)
        .toString('latin1')
        .replace(/10=\d{3}/, '10=000'),
      'latin1',
    );
    const parser = new FixParser();
    const { messages, errors } = collect(parser);
    parser.push(Buffer.concat([bad, hb(2)]));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(FixParseError);
    expect(messages.map((m) => m.seqNum)).toEqual([2]);
  });

  it('emits an error and resyncs when the second field is not BodyLength', () => {
    const parser = new FixParser();
    const { messages, errors } = collect(parser);
    parser.push(Buffer.from(`8=FIX.4.4${SOH}35=0${SOH}`, 'latin1'));
    expect(errors[0]?.message).toMatch(/BodyLength/);
    parser.push(hb(5));
    expect(messages.map((m) => m.seqNum)).toEqual([5]);
  });

  it('reset() discards a partial message', () => {
    const parser = new FixParser();
    const { messages } = collect(parser);
    const raw = hb(1);
    parser.push(raw.subarray(0, 10));
    parser.reset();
    parser.push(hb(2));
    expect(messages.map((m) => m.seqNum)).toEqual([2]);
  });

  it('emits the raw bytes alongside the message', () => {
    const parser = new FixParser();
    let rawOut: Buffer | undefined;
    parser.on('message', (_m, raw) => (rawOut = raw));
    parser.push(hb(1));
    expect(rawOut?.equals(hb(1))).toBe(true);
  });
});
