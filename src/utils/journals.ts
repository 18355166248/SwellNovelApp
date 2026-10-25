import type { Book, Bookmark, ReadingHistory } from '../store/types/book';
import type { BookJournal, JournalReadingState } from '../store/types/journal';
import { dateKey } from '../store/types/stats';
import type { ReadingStats } from '../store/types/stats';
import { isBookFinished } from './bookCompletion';

/** 在线书到达当前目录末章仍可能继续更新；只有手动标记才算读完。 */
function inferredFinished(book: Book): boolean {
  return !book.source && isBookFinished(book);
}

export interface JournalEntry {
  id: string;
  journal?: BookJournal;
  book?: Book;
  title: string;
  author?: string;
  cover?: string;
  state: JournalReadingState;
  dates: string[];
  latestReadAt?: number;
}

/** 书架版本未写过感想也要出现在手记，使用临时展示身份，首次编辑才创建持久档案。 */
export function journalEntries(
  books: Book[],
  journals: BookJournal[],
  stats?: ReadingStats,
): JournalEntry[] {
  const linked = new Set<string>();
  const entries: JournalEntry[] = journals.map(journal => {
    const linkedBooks = journal.linkedBookIds
      .map(bookId => books.find(candidate => candidate.id === bookId))
      .filter(
        (candidate): candidate is Book => !!candidate && !candidate.deletedAt,
      );
    const book = [...linkedBooks].sort(
      (a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0),
    )[0];
    journal.linkedBookIds.forEach(id => linked.add(id));
    const dates = new Set(journal.events.map(event => event.date));
    (journal.archivedReadingDates ?? []).forEach(day => dates.add(day));
    for (const linkedBook of linkedBooks) {
      if (linkedBook.finishedAt && !linkedBook.source)
        dates.add(dateKey(new Date(linkedBook.finishedAt)));
      if (linkedBook.lastReadAt)
        dates.add(dateKey(new Date(linkedBook.lastReadAt)));
    }
    for (const bookId of journal.linkedBookIds) {
      Object.keys(stats?.secondsByBookAndDate?.[bookId] ?? {}).forEach(day =>
        dates.add(day),
      );
    }
    return {
      id: journal.id,
      journal,
      book,
      title: journal.title,
      author: journal.author || book?.author,
      cover: book?.cover || journal.cover,
      state:
        journal.state === 'unmarked' && book
          ? inferredFinished(book)
            ? 'finished'
            : book.lastReadAt || book.progress > 0
            ? 'reading'
            : 'unmarked'
          : journal.state,
      dates: [...dates].sort().reverse(),
      latestReadAt: Math.max(
        0,
        ...linkedBooks.map(item => item.lastReadAt ?? 0),
      ),
    };
  });
  for (const book of books) {
    if (book.deletedAt || linked.has(book.id)) continue;
    const dates = new Set<string>();
    if (book.finishedAt && !book.source)
      dates.add(dateKey(new Date(book.finishedAt)));
    if (book.lastReadAt) dates.add(dateKey(new Date(book.lastReadAt)));
    Object.keys(stats?.secondsByBookAndDate?.[book.id] ?? {}).forEach(day =>
      dates.add(day),
    );
    entries.push({
      id: `book:${book.id}`,
      book,
      title: book.title,
      author: book.author,
      cover: book.cover,
      state: inferredFinished(book)
        ? 'finished'
        : book.lastReadAt || book.progress > 0
        ? 'reading'
        : 'unmarked',
      dates: [...dates].sort().reverse(),
      latestReadAt: book.lastReadAt,
    });
  }
  return entries;
}

export function cleanJournalDate(input: string): string | undefined {
  const value = input.trim().replace(/[./]/g, '-');
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() + 1 !== month ||
    parsed.getDate() !== day
  )
    return undefined;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(
    2,
    '0',
  )}`;
}

export function journalDateLabel(date?: string): string {
  return date ? date.replace(/-/g, '.') : '未填日期';
}

export function journalStateLabel(state: JournalReadingState): string {
  return {
    unmarked: '未标记',
    reading: '在读',
    finished: '已读完',
    abandoned: '已弃读',
  }[state];
}

export function newJournalId(): string {
  return `journal:${Date.now()}:${Math.random().toString(36).slice(2, 9)}`;
}

/** 清空回收站前先持久化私人记录；重复重试按原书签 ID 合并，不制造副本。 */
export function archiveBooksBeforePurge(
  books: Book[],
  journals: BookJournal[],
  bookmarks: Record<string, Bookmark[]>,
  histories: Record<string, ReadingHistory>,
  bookIds: string[],
): BookJournal[] {
  const next = [...journals];
  for (const bookId of bookIds) {
    const book = books.find(item => item.id === bookId);
    if (!book) continue;
    let journal = next.find(item => item.linkedBookIds.includes(bookId));
    if (!journal) {
      const now = Date.now();
      journal = {
        id: newJournalId(),
        title: book.title,
        author: book.author === '本地导入' ? undefined : book.author,
        cover: book.cover,
        linkedBookIds: [bookId],
        state: inferredFinished(book)
          ? 'finished'
          : book.lastReadAt
          ? 'reading'
          : 'unmarked',
        review: '',
        notes: [],
        events: [],
        createdAt: now,
        updatedAt: now,
      };
      next.push(journal);
    }
    const archived = [...(journal.archivedBookmarks ?? [])];
    for (const bookmark of bookmarks[bookId] ?? []) {
      if (!bookmark.excerpt && !bookmark.note) continue;
      const index = archived.findIndex(
        item => item.bookId === bookmark.bookId && item.id === bookmark.id,
      );
      if (index >= 0) archived[index] = bookmark;
      else archived.push(bookmark);
    }
    const dates = new Set(journal.archivedReadingDates ?? []);
    if (book.lastReadAt) dates.add(dateKey(new Date(book.lastReadAt)));
    if (book.finishedAt && !book.source)
      dates.add(dateKey(new Date(book.finishedAt)));
    const updated: BookJournal = {
      ...journal,
      archivedBookmarks: archived,
      archivedReadingDates: [...dates].sort().reverse(),
      archivedPosition: histories[bookId] ?? journal.archivedPosition,
      updatedAt: Date.now(),
    };
    next[next.findIndex(item => item.id === journal.id)] = updated;
  }
  return next;
}
