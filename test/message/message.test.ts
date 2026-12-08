import { describe, expect, it } from 'vitest';
import { Message, MsgType, Tag } from '../../src/index.js';

describe('Message', () => {
  it('sets MsgType from the constructor and exposes it', () => {
    expect(new Message(MsgType.Logon).msgType).toBe('A');
    expect(new Message().msgType).toBeUndefined();
  });

  it('accepts initial fields in order', () => {
    const m = new Message('D', [
      [Tag.Symbol, 'AAPL'],
      [Tag.OrderQty, 5],
    ]);
    expect(m.fields.map((f) => f.tag)).toEqual([35, 55, 38]);
  });

  it('set() replaces the first occurrence; add() appends duplicates', () => {
    const m = new Message('D').set(Tag.Symbol, 'A').set(Tag.Symbol, 'B');
    expect(m.getAll(Tag.Symbol)).toEqual(['B']);
    m.add(Tag.Symbol, 'C');
    expect(m.getAll(Tag.Symbol)).toEqual(['B', 'C']);
    expect(m.get(Tag.Symbol)).toBe('B');
  });

  it('formats booleans as Y/N, numbers as strings and Dates as UTCTimestamp', () => {
    const m = new Message('D')
      .set(Tag.PossDupFlag, true)
      .set(Tag.GapFillFlag, false)
      .set(Tag.Price, 1.5)
      .set(Tag.TransactTime, new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 6)));
    expect(m.get(Tag.PossDupFlag)).toBe('Y');
    expect(m.get(Tag.GapFillFlag)).toBe('N');
    expect(m.get(Tag.Price)).toBe('1.5');
    expect(m.get(Tag.TransactTime)).toBe('20260102-03:04:05.006');
  });

  it('getNumber / seqNum parse numeric fields', () => {
    const m = new Message('0').set(Tag.MsgSeqNum, 42);
    expect(m.seqNum).toBe(42);
    expect(m.getNumber(Tag.MsgSeqNum)).toBe(42);
    expect(m.getNumber(Tag.Price)).toBeUndefined();
  });

  it('has() and remove() (removes all occurrences)', () => {
    const m = new Message('D').add(Tag.Text, 'a').add(Tag.Text, 'b');
    expect(m.has(Tag.Text)).toBe(true);
    m.remove(Tag.Text);
    expect(m.has(Tag.Text)).toBe(false);
    expect(m.msgType).toBe('D');
  });

  it('isAdmin is true only for session-level types', () => {
    for (const t of ['0', '1', '2', '3', '4', '5', 'A']) expect(new Message(t).isAdmin).toBe(true);
    for (const t of ['D', '8', 'V']) expect(new Message(t).isAdmin).toBe(false);
    expect(new Message().isAdmin).toBe(false);
  });

  it('toJSON groups repeated tags into arrays', () => {
    const m = new Message('D').add(Tag.Text, 'a').add(Tag.Text, 'b').add(Tag.Text, 'c');
    expect(m.toJSON()).toEqual({ 35: 'D', 58: ['a', 'b', 'c'] });
  });
});
