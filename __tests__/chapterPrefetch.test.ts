import {
  getForwardCacheSlice,
  getForwardPrefetchIndices,
} from '../src/utils/chapterPrefetch';

describe('chapterPrefetch', () => {
  it('computes forward prefetch indices and truncates at the end', () => {
    expect(getForwardPrefetchIndices(0, 10)).toEqual([1, 2, 3]);
    expect(getForwardPrefetchIndices(8, 10)).toEqual([9]);
    expect(getForwardPrefetchIndices(9, 10)).toEqual([]);
    expect(getForwardPrefetchIndices(0, 0)).toEqual([]);
  });

  it('computes forward cache slices with optional maxChapters limit', () => {
    const chapters = ['c0', 'c1', 'c2', 'c3', 'c4'];
    expect(getForwardCacheSlice(chapters, 2)).toEqual(['c2', 'c3', 'c4']);
    expect(getForwardCacheSlice(chapters, 2, 2)).toEqual(['c2', 'c3']);
    expect(getForwardCacheSlice(chapters, 10, 2)).toEqual(['c4']);
    expect(getForwardCacheSlice(chapters, 1, 0)).toEqual([]);
    expect(getForwardCacheSlice([], 0, 50)).toEqual([]);
  });
});
