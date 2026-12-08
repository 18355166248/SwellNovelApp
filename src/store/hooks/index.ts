/**
 * 统一导出所有自定义 Hooks
 */

// 书籍相关
export {
  useBooks,
  useAllBooks,
  useCurrentBook,
  useCurrentBookHistory,
  useSelectBook,
  useAddBook,
  useRemoveBook,
  useRestoreBook,
  usePurgeBooks,
  useDeletedBooks,
  useUpdateBook,
  useUpdateReadingProgress,
  useSetChapters,
  useBookChapters,
  useBookChaptersState,
  useBookSearch,
  useBookmarks,
  useToggleBookmark,
  useSaveExcerpt,
  useUpdateExcerptNote,
  useRemoveBookmark,
} from './useBooks';

// 阅读器相关
export {
  useReaderSettings,
  useReaderDisplay,
  useSetReaderTheme,
  useSetReaderBackgroundOpacity,
  useAdjustFontSize,
  useSetLineHeightIndex,
  useSetPageMode,
  useSetReaderFont,
  useSetBrightness,
  useSetFullscreenPref,
  useReaderState,
  useUpdateReaderState,
  useToggleToolbar,
  useSetToolbarVisible,
  useCurrentChapterContent,
  useSetChapterContent,
  useCurrentChapterIndex,
  useSetChapterIndex,
  useIsLoadingChapter,
  useSetLoadingChapter,
} from './useReader';

export { useOpenChapter } from './useOpenChapter';

// 网络书源相关
export {
  BOOKSHUKU_CONTENT_VERSION,
  useAddOnlineBook,
  useEnsureChapterContent,
  useLoadNextChapterPage,
  useCacheWholeBook,
  type CacheWholeBookOptions,
  type CacheProgress,
  useCheckBookUpdate,
  useToggleBookFollow,
  useCheckFollowedBooks,
  useAddRecognizedBook,
} from './useOnlineBook';

// 阅读统计
export {
  useAddReadingTime,
  useReadingStats,
  useSetDailyReadingGoal,
} from './useStats';

export {
  useProfileAppearance,
  useSetProfileAvatar,
  useSetProfileFrame,
} from './useProfile';

// 设置相关
export {
  useAppSettings,
  useUpdateAppSettings,
  useToggleTheme,
  useSetTheme,
  useIsDarkMode,
  useToggleNotifications,
  useSetNotificationsEnabled,
} from './useSettings';
