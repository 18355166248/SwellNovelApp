import {
  areVisibleBooksSelected,
  toggleVisibleBookSelection,
} from '../src/utils/bookSelection';

describe('book selection across shelf filters', () => {
  it('selects the current results without losing books selected in another filter', () => {
    const selected = toggleVisibleBookSelection(
      ['local-book'],
      ['online-a', 'online-b'],
    );

    expect(selected).toEqual(['local-book', 'online-a', 'online-b']);
    expect(areVisibleBooksSelected(selected, ['online-a', 'online-b'])).toBe(
      true,
    );
    expect(
      toggleVisibleBookSelection(selected, ['online-a', 'online-b']),
    ).toEqual(['local-book']);
  });

  it('fills a partially selected result set and then deselects only that set', () => {
    const selected = toggleVisibleBookSelection(
      ['hidden', 'visible-a'],
      ['visible-a', 'visible-b'],
    );

    expect(selected).toEqual(['hidden', 'visible-a', 'visible-b']);
    expect(toggleVisibleBookSelection(selected, ['visible-a'])).toEqual([
      'hidden',
      'visible-b',
    ]);
    expect(
      areVisibleBooksSelected(['visible-a'], ['visible-a', 'visible-b']),
    ).toBe(false);
  });

  it('keeps selection when a filter has no results and never treats it as all selected', () => {
    expect(areVisibleBooksSelected(['hidden'], [])).toBe(false);
    expect(toggleVisibleBookSelection(['hidden'], [])).toEqual(['hidden']);
    expect(areVisibleBooksSelected([], [])).toBe(false);
  });
});
