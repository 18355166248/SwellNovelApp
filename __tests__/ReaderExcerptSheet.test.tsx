import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native';
import ReaderExcerptSheet from '../src/screens/reader/ReaderExcerptSheet';
import { copyTextToClipboard } from '../src/utils/clipboard';

jest.mock('../src/components', () => ({ Icon: () => null }));
jest.mock('../src/utils/clipboard', () => ({
  copyTextToClipboard: jest.fn().mockResolvedValue(true),
}));

describe('ReaderExcerptSheet', () => {
  const props = {
    draft: {
      chapterId: 'chapter-1',
      position: 20,
      excerpt: '完整摘抄'.repeat(100),
      note: '完整笔记'.repeat(100),
      originalNote: '完整笔记'.repeat(100),
      saved: true,
    },
    chapterTitle: '第1章：很长的章节标题'.repeat(5),
    bottomInset: 34,
    colors: {
      background: '#fff',
      field: '#eee',
      ink: '#222',
      sub: '#666',
      border: '#ddd',
    },
    onChangeNote: jest.fn(),
    onClose: jest.fn(),
    onSave: jest.fn(),
    onReturnToText: jest.fn(),
    onSearchText: jest.fn(),
  };
  let tree: Renderer.ReactTestRenderer;
  afterEach(() => {
    act(() => tree.unmount());
    jest.clearAllMocks();
  });

  const findQuoteInput = () =>
    tree.root
      .findAllByType(TextInput)
      .find(node => node.props.accessibilityLabel === '长按或拖拽选择正文')!;

  const findNoteInput = () =>
    tree.root
      .findAllByType(TextInput)
      .find(node => node.props.accessibilityLabel === '摘抄笔记')!;

  it('renders selectable quote and note without a reading jump; actions stay explicit', () => {
    act(() => {
      tree = Renderer.create(<ReaderExcerptSheet {...props} />);
    });
    const quoteInput = findQuoteInput();
    expect(quoteInput.props.value).toBe(props.draft.excerpt);
    expect(quoteInput.props.editable).toBe(false);
    expect(quoteInput.props.multiline).toBe(true);
    expect(findNoteInput().props.value).toBe(props.draft.note);
    expect(props.onReturnToText).not.toHaveBeenCalled();

    act(() => findNoteInput().props.onChangeText('补充想法'));
    expect(props.onChangeNote).toHaveBeenCalledWith('补充想法');

    act(() =>
      tree.root
        .findAllByProps({ accessibilityLabel: '保存摘抄笔记' })[0]
        .props.onPress(),
    );
    expect(props.onSave).toHaveBeenCalledTimes(1);
    expect(props.onReturnToText).not.toHaveBeenCalled();

    act(() =>
      tree.root
        .findAllByProps({ accessibilityLabel: '返回摘抄原文' })[0]
        .props.onPress(),
    );
    expect(props.onReturnToText).toHaveBeenCalledTimes(1);
  });

  it('supports dragging cursor selection to copy, search, and save partial excerpt', async () => {
    act(() => {
      tree = Renderer.create(
        <ReaderExcerptSheet
          {...props}
          draft={{
            chapterId: 'chapter-1',
            position: 10,
            excerpt: '天地玄黄宇宙洪荒',
            note: '',
            originalNote: '',
            saved: false,
          }}
        />,
      );
    });

    act(() => {
      findQuoteInput().props.onSelectionChange({
        nativeEvent: { selection: { start: 2, end: 6 } },
      });
    });

    await act(async () => {
      tree.root
        .findAllByProps({ accessibilityLabel: '复制文本' })[0]
        .props.onPress();
    });
    expect(copyTextToClipboard).toHaveBeenCalledWith('玄黄宇宙');

    act(() => {
      tree.root
        .findAllByProps({ accessibilityLabel: '书内搜索选中文本' })[0]
        .props.onPress();
    });
    expect(props.onSearchText).toHaveBeenCalledWith('玄黄宇宙');

    act(() => {
      tree.root
        .findAllByProps({ accessibilityLabel: '保存摘抄笔记' })[0]
        .props.onPress();
    });
    expect(props.onSave).toHaveBeenCalledWith({
      excerpt: '玄黄宇宙',
      position: 12,
    });
  });

  it('keeps unavailable-chapter notes editable, but disables jumping to missing text', () => {
    act(() => {
      tree = Renderer.create(
        <ReaderExcerptSheet {...props} onReturnToText={undefined} />,
      );
    });
    expect(
      tree.root.findAllByProps({ accessibilityLabel: '返回摘抄原文' })[0].props
        .disabled,
    ).toBe(true);
    expect(findNoteInput().props.editable).not.toBe(false);
  });

  it('does not truncate imported notes longer than the normal input limit', () => {
    const longNote = '旧笔记'.repeat(300);
    act(() => {
      tree = Renderer.create(
        <ReaderExcerptSheet
          {...props}
          draft={{ ...props.draft, note: longNote, originalNote: longNote }}
        />,
      );
    });
    expect(findNoteInput().props.maxLength).toBe(longNote.length);
    expect(findNoteInput().props.value).toBe(longNote);
  });
});
