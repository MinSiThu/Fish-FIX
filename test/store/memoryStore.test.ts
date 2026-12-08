import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../../src/index.js';

describe('MemoryStore', () => {
  it('starts both sequence numbers at 1 and stores updates', async () => {
    const s = new MemoryStore();
    expect(await s.getNextSenderSeqNum()).toBe(1);
    expect(await s.getNextTargetSeqNum()).toBe(1);
    await s.setNextSenderSeqNum(10);
    await s.setNextTargetSeqNum(20);
    expect(await s.getNextSenderSeqNum()).toBe(10);
    expect(await s.getNextTargetSeqNum()).toBe(20);
  });

  it('returns sent messages in a range, sorted; end=0 means open-ended', async () => {
    const s = new MemoryStore();
    for (const seq of [5, 2, 3, 9]) await s.saveSent(seq, Buffer.from(String(seq)));
    expect((await s.getSent(2, 5)).map((m) => m.seq)).toEqual([2, 3, 5]);
    expect((await s.getSent(3, 0)).map((m) => m.seq)).toEqual([3, 5, 9]);
    expect((await s.getSent(6, 8)).map((m) => m.seq)).toEqual([]);
    expect((await s.getSent(9, 9))[0]!.raw.toString()).toBe('9');
  });

  it('reset() clears everything', async () => {
    const s = new MemoryStore();
    await s.setNextSenderSeqNum(7);
    await s.saveSent(1, Buffer.from('x'));
    await s.reset();
    expect(await s.getNextSenderSeqNum()).toBe(1);
    expect(await s.getSent(1, 0)).toEqual([]);
  });
});
