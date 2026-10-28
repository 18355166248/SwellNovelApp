import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { createStore, Provider } from 'jotai';
import CacheManagementScreen from '../src/screens/CacheManagementScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { booksAtom, chaptersAtom } from '../src/store/atoms';
import {
  loadBookChapters,
  saveBookChapters,
} from '../src/utils/libraryStorage';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));
jest.mock('../src/components', () => ({
  Text: require('../src/components/Text').Text,
  Icon: () => null,
}));
jest.mock('../src/utils/libraryStorage', () => ({
  loadBookChapters: jest.fn(),
  saveBookChapters: jest.fn(),
}));

it.each([1, 2])(
  'keeps %i failed books intact and retries only remaining cache',
  async failedCount => {
    const store = createStore();
    const books = ['a', 'b'].map(id => ({
      id,
      title: id,
      author: '作者',
      addedAt: 1,
      updatedAt: 1,
      progress: 90,
      currentChapterId: id + '-5',
      source: { name: 'bookshuku', bookUrl: 'https://example.com/' + id },
    }));
    const chapters = Object.fromEntries(
      books.map(book => [
        book.id,
        Array.from({ length: 6 }, (_, i) => ({
          id: book.id + '-' + i,
          bookId: book.id,
          title: '章节' + i,
          order: i,
          content: '正文',
        })),
      ]),
    );
    store.set(booksAtom, books);
    store.set(chaptersAtom, chapters);
    (loadBookChapters as jest.Mock).mockImplementation(
      async id => chapters[id],
    );
    const save = saveBookChapters as jest.Mock;
    save.mockReset().mockImplementation(async id => {
      if (failedCount === 2 || id === 'b') throw new Error('disk failed');
    });
    let tree!: Renderer.ReactTestRenderer;
    await act(async () => {
      tree = Renderer.create(
        <Provider store={store}>
          <ThemeProvider>
            <CacheManagementScreen />
          </ThemeProvider>
        </Provider>,
      );
    });
    const clear = () =>
      tree.root
        .findAllByProps({ accessibilityLabel: '清理全部已读章节缓存' })[0]
        .props.onPress();
    await act(async () => {
      clear();
      clear();
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(store.get(chaptersAtom).a[0].content).toBe(
      failedCount === 1 ? '' : '正文',
    );
    expect(store.get(chaptersAtom).b).toBe(chapters.b);
    expect(
      tree.root.findAllByProps({
        children: `已清理 ${
          2 - failedCount
        } 本，${failedCount} 本清理失败；失败项已保留，可再次点击清理重试`,
      }).length,
    ).toBeGreaterThan(0);

    save.mockReset().mockResolvedValue(undefined);
    await act(async () => {
      clear();
    });
    expect(save).toHaveBeenCalledTimes(failedCount);
    if (failedCount === 1) expect(save.mock.calls[0][0]).toBe('b');
    for (const id of ['a', 'b']) {
      expect(store.get(chaptersAtom)[id][0].content).toBe('');
      expect(store.get(chaptersAtom)[id][5].content).toBe('正文');
    }
    expect(store.get(booksAtom)).toBe(books);
    await act(async () => tree.unmount());
  },
);
