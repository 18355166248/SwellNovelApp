/**
 * 统一导出所有 atoms
 */

// 书籍相关
export {
  booksAtom,
  activeBooksAtom,
  deletedBooksAtom,
  libraryHydratedAtom,
  libraryHydrationErrorAtom,
  libraryHydrationAttemptReadAtom,
  retryLibraryHydrationAtom,
  selectedBookIdAtom,
  bookDetailsAtom,
  chaptersAtom,
  currentChaptersAtom,
  bookmarksAtom,
  readingHistoryAtom,
  currentBookHistoryAtom,
  currentBookAtom,
  bookSearchQueryAtom,
  searchHistoryAtom,
  filteredBooksAtom,
} from './bookAtoms';

// 阅读器相关
export {
  readerSettingsAtom,
  readerStateAtom,
  readerDisplayAtom,
  currentChapterContentAtom,
  currentChapterIndexAtom,
  isLoadingChapterAtom,
} from './readerAtoms';

// 设置相关
export { appSettingsAtom, isDarkModeAtom } from './settingsAtoms';

// 阅读统计
export { readingStatsAtom } from './statsAtoms';

// 本地身份装扮
export { profileAppearanceAtom } from './profileAtoms';

// 私人阅读手记
export { journalsAtom } from './journalAtoms';
