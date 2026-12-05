import { describe, expect, it } from 'vitest';
import { tallyViewers, topWatched } from '@/lib/live-viewers';

describe('live viewers', () => {
  it('counts one viewer per open tab on the channel it plays', () => {
    const s = tallyViewers({
      a: [{ ch: '167' }],
      b: [{ ch: '167' }],
      c: [{ ch: '146' }],
      d: [{ ch: null }],
      e: [],
    });
    expect(s.counts).toEqual({ '167': 2, '146': 1 });
    expect(s.online).toBe(4);
    expect(s.watching).toBe(3);
  });

  it('uses the newest entry when a tab switched channel', () => {
    const s = tallyViewers({ a: [{ ch: '1' }, { ch: '2' }] });
    expect(s.counts).toEqual({ '2': 1 });
  });

  it('orders trending by most viewers first', () => {
    expect(topWatched({ x: 1, y: 5, z: 3 }, 2)).toEqual([
      ['y', 5],
      ['z', 3],
    ]);
  });
});
