import { archiveBooksBeforePurge, journalEntries } from '../src/utils/journals';
import { parseJournalImport } from '../src/utils/journalImport';
import type { Book, Bookmark, ReadingHistory } from '../src/store/types/book';
import type { BookJournal } from '../src/store/types/journal';

const book: Book = {
  id: 'book-1',
  title: '旧书',
  author: '作者',
  addedAt: 1,
  updatedAt: 1,
  progress: 35,
  lastReadAt: new Date(2024, 4, 13).getTime(),
};
const bookmark: Bookmark = {
  id: 'quote-1',
  bookId: book.id,
  chapterId: 'chapter-1',
  position: 8,
  excerpt: '原文摘抄',
  createdAt: 2,
};
const position: ReadingHistory = {
  bookId: book.id,
  chapterId: 'chapter-1',
  position: 12,
  updatedAt: 3,
};

describe('阅读手记', () => {
  it('历史补录保留原文，兼容表格和分段 Markdown', () => {
    const table = parseJournalImport(
      '| 旧书 | 2024.5.13 | 结尾仓促<br>但值得看 |',
    );
    expect(table).toEqual([
      {
        title: '旧书',
        date: '2024-05-13',
        review: '结尾仓促\n但值得看',
        state: 'finished',
      },
    ]);
    const markdown = parseJournalImport(
      '## 捞尸人(纯洁滴小龙)\n\n原日期：2026-10-23\n\n**剧情脉络**\n\n- 前期很好',
    );
    expect(markdown[0]).toMatchObject({
      title: '捞尸人',
      author: '纯洁滴小龙',
      date: '2026-10-23',
      review: '**剧情脉络**\n\n- 前期很好',
    });
  });

  it('未写手记的书架书籍也可按书和阅读年份出现', () => {
    const entries = journalEntries([book], [], {
      secondsByDate: {},
      secondsByBookAndDate: { [book.id]: { '2023-01-17': 120 } },
    });
    expect(entries[0].id).toBe('book:book-1');
    expect(entries[0].dates).toContain('2023-01-17');
    expect(entries[0].dates).toContain('2024-05-13');
  });

  it('连载书读到当前末章不自动标记为读完', () => {
    const online: Book = {
      ...book,
      progress: 100,
      finishedAt: new Date(2024, 4, 13).getTime(),
      source: { name: 'example', bookUrl: 'https://example.com/book' },
    };
    expect(journalEntries([online], [])[0].state).toBe('reading');
  });

  it('彻底删除书籍前保留摘抄、续读位置和日期，重复归档不重复摘抄', () => {
    const first = archiveBooksBeforePurge(
      [book],
      [],
      { [book.id]: [bookmark] },
      { [book.id]: position },
      [book.id],
    );
    const second = archiveBooksBeforePurge(
      [book],
      first,
      { [book.id]: [bookmark] },
      { [book.id]: position },
      [book.id],
    );
    expect(second).toHaveLength(1);
    expect(second[0].archivedBookmarks).toEqual([bookmark]);
    expect(second[0].archivedPosition).toEqual(position);
    expect(second[0].archivedReadingDates).toContain('2024-05-13');
    expect(journalEntries([], second)[0].title).toBe('旧书');
  });

  it('多书架版本合并到同一档案时只显示一条作品', () => {
    const journal: BookJournal = {
      id: 'journal-1',
      title: '旧书',
      linkedBookIds: ['book-1', 'book-2'],
      state: 'finished',
      review: '很好看',
      notes: [],
      events: [{ id: 'event-1', kind: 'finished', date: '2023-01-17' }],
      createdAt: 1,
      updatedAt: 1,
    };
    const newer: Book = {
      ...book,
      id: 'book-2',
      lastReadAt: new Date(2025, 0, 1).getTime(),
    };
    const entries = journalEntries([book, newer], [journal]);
    expect(entries).toHaveLength(1);
    expect(entries[0].book?.id).toBe('book-2');
    expect(entries[0].dates).toContain('2023-01-17');
  });
});
