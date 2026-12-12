import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import BookshelfScreen from '../src/screens/BookshelfScreen';
import { createStore, Provider } from 'jotai';
import { booksAtom } from '../src/store/atoms';
import { ThemeProvider } from '../src/theme/ThemeContext';


jest.mock('../src/components', () => {
  const { View, Text } = require('react-native');
  return {
    Text: Text,
    Icon: () => <View testID="Icon" />,
    BookCover: () => <View testID="BookCover" />,
    LinearGradient: () => <View testID="LinearGradient" />,
    BOOK_COVER_ASPECT_RATIO: 0.75,
  };
});

jest.mock('@react-native-documents/picker', () => ({ pick: jest.fn() }));
jest.mock('react-native-fs', () => ({}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), addListener: jest.fn(() => () => {}) }),
  useIsFocused: () => true,
}));

describe('BookshelfScreen interactions', () => {
  let tree: Renderer.ReactTestRenderer | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(async () => {
    if (tree) {
      await act(() => {
        tree!.unmount();
      });
      tree = undefined;
    }
    jest.useRealTimers();
  });

  it('opens action menu on long press and transitions to delete dialog in the same Modal', async () => {
    const store = createStore();
    const testBook = {
      id: 'test-book-1',
      title: 'Test Book',
      author: 'Test Author',
      progress: 50,
      coverUrl: '',
      isOnline: false,
      lastReadTime: Date.now(),
      chaptersCount: 10, addedAt: Date.now(), updatedAt: Date.now(),
    };
    store.set(booksAtom, [testBook]);

    await act(async () => {
      tree = Renderer.create(
        <Provider store={store}>
          <ThemeProvider>
            
              <BookshelfScreen />
            
          </ThemeProvider>
        </Provider>
      );
    });

    const bookItem = tree!.root.find(node => node.props.accessibilityLabel?.includes('Test Book'));
    
    await act(() => {
      bookItem.props.onLongPress();
    });

    // Check if the action sheet is shown
    expect(tree!.root.findAllByProps({ accessibilityLabel: '移到回收站' }).length).toBeGreaterThan(0);
    
    // Tap on move to trash
    await act(() => {
      tree!.root.findByProps({ accessibilityLabel: '移到回收站' }).props.onPress();
    });

    // Check if it transitioned to delete dialog smoothly
    expect(tree!.root.findAllByProps({ accessibilityLabel: '取消操作' }).length).toBe(0); // Should hide previous sheet
    
    // Wait for state updates
    const deleteConfirm = tree!.root.findByProps({ accessibilityLabel: '将 1 本书移到回收站' });
    expect(deleteConfirm).toBeTruthy();

    await act(() => {
      deleteConfirm.props.onPress();
    });

    // The book should be removed
    expect(store.get(booksAtom)[0].deletedAt).toBeDefined();
  });
});
