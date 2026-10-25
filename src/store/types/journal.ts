import type { Bookmark, ReadingHistory } from './book';

export type JournalReadingState =
  | 'unmarked'
  | 'reading'
  | 'finished'
  | 'abandoned';

export interface JournalNote {
  id: string;
  body: string;
  createdAt: number;
  updatedAt: number;
}

export interface JournalEvent {
  id: string;
  kind: 'finished' | 'abandoned' | 'read';
  /** 用户选择的本地日历日期；不能用补录时间代替。 */
  date: string;
}

/** 一部作品的私人档案；书架版本可更换，读后感与历史日期不跟着删除。 */
export interface BookJournal {
  id: string;
  title: string;
  author?: string;
  cover?: string;
  linkedBookIds: string[];
  state: JournalReadingState;
  review: string;
  notes: JournalNote[];
  events: JournalEvent[];
  /** 书架版本被彻底删除前复制其摘抄，原文失效后仍可阅读。 */
  archivedBookmarks?: Bookmark[];
  archivedReadingDates?: string[];
  archivedPosition?: ReadingHistory;
  createdAt: number;
  updatedAt: number;
}

export const JOURNAL_STATES: Array<{
  value: JournalReadingState;
  label: string;
}> = [
  { value: 'unmarked', label: '未标记' },
  { value: 'reading', label: '在读' },
  { value: 'finished', label: '已读完' },
  { value: 'abandoned', label: '已弃读' },
];
