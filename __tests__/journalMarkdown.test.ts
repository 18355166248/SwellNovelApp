import {
  parseJournalInline,
  parseJournalMarkdown,
} from '../src/utils/journalMarkdown';

describe('手记 Markdown 展示', () => {
  it('把用户旧记录的加粗小标题、项目符号和行内强调转成结构', () => {
    const source =
      '**剧情脉络**\n\n- **前中期（惊艳扎实）：** 以农村“捞尸”起笔。\n- **大后期：** 转向瑶池。';
    const blocks = parseJournalMarkdown(source);
    expect(blocks.map(block => block.kind)).toEqual([
      'heading',
      'bullet',
      'bullet',
    ]);
    expect(blocks[0].text).toBe('剧情脉络');
    expect(parseJournalInline(blocks[1].text)).toEqual([
      { kind: 'bold', text: '前中期（惊艳扎实）：' },
      { kind: 'text', text: ' 以农村“捞尸”起笔。' },
    ]);
  });

  it('普通感想和未闭合标记保留原文', () => {
    expect(parseJournalMarkdown('看完 烂尾了\n后面跳着看')).toEqual([
      { kind: 'paragraph', text: '看完 烂尾了 后面跳着看' },
    ]);
    expect(parseJournalInline('这里有 **未结束')).toEqual([
      { kind: 'text', text: '这里有 **未结束' },
    ]);
  });
});
