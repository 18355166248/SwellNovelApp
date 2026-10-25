import { formatFollowResult } from '../utils/followResult';
import React from 'react';
import { useAtomValue } from 'jotai';
import {
  ActivityIndicator,
  Alert,
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
  TextInput,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { Text, Icon, BookCover, BOOK_COVER_ASPECT_RATIO } from '../components';
import { SERIF_FONT } from '../theme/fonts';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../types/navigation';
import {
  useAllBooks,
  useAddBook,
  useSetChapters,
  useRemoveBook,
  useCheckFollowedBooks,
  libraryHydratedAtom,
} from '../store';
import { useAutomaticFollowCheck } from '../store/hooks/useAutomaticFollowCheck';
import type { Book } from '../store/types/book';
import { parseTxtChapters } from '../utils/txt';
import { pickTxtFile } from '../utils/importBook';
import {
  areVisibleBooksSelected,
  toggleVisibleBookSelection,
} from '../utils/bookSelection';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

const FILTERS = ['全部', '在线', '导入', '未读完', '已读完'] as const;

const waitForNextPaint = () =>
  new Promise<void>(resolve => {
    requestAnimationFrame(() => {
      setTimeout(resolve, 0);
    });
  });

function applyFilter(books: Book[], filter: (typeof FILTERS)[number]) {
  switch (filter) {
    case '在线':
      return books.filter(b => b.fileFormat !== 'txt');
    case '导入':
      return books.filter(b => b.fileFormat === 'txt');
    case '未读完':
      return books.filter(b => b.progress < 100);
    case '已读完':
      return books.filter(b => b.progress >= 100);
    default:
      return books;
  }
}

function bookAccessibilityLabel(book: Book) {
  const progress = Math.round(book.progress);
  const updateLabel = book.unreadUpdates
    ? `，有 ${book.unreadUpdates} 章更新`
    : '';
  return `${book.title}，${book.author}，${
    progress >= 100 ? '已读完' : `已读 ${progress}%`
  }${updateLabel}`;
}

function isToday(timestamp?: number) {
  if (!timestamp) return false;
  const checked = new Date(timestamp);
  const now = new Date();
  return (
    checked.getFullYear() === now.getFullYear() &&
    checked.getMonth() === now.getMonth() &&
    checked.getDate() === now.getDate()
  );
}

export default function BookshelfScreen() {
  const { theme } = useTheme();
  const navigation = useNavigation<NavigationProp>();
  const books = useAllBooks();
  const addBook = useAddBook();
  const setChapters = useSetChapters();
  const removeBook = useRemoveBook();
  const checkFollowedBooks = useCheckFollowedBooks();
  const libraryHydrated = useAtomValue(libraryHydratedAtom);
  const [selectedBookIds, setSelectedBookIds] = React.useState<string[]>([]);
  const [pendingDeleteIds, setPendingDeleteIds] = React.useState<
    string[] | null
  >(null);
  const [selectionMode, setSelectionMode] = React.useState(false);

  const toggleSelection = React.useCallback((bookId: string) => {
    setSelectedBookIds(ids =>
      ids.includes(bookId) ? ids.filter(id => id !== bookId) : [...ids, bookId],
    );
  }, []);

  const enterSelection = React.useCallback((bookId: string) => {
    setSelectionMode(true);
    setSelectedBookIds(ids => (ids.includes(bookId) ? ids : [...ids, bookId]));
  }, []);

  const [filter, setFilter] = React.useState<(typeof FILTERS)[number]>('全部');
  const [gridView, setGridView] = React.useState(true);
  const [shelfSearchOpen, setShelfSearchOpen] = React.useState(false);
  const [shelfQuery, setShelfQuery] = React.useState('');
  const [importState, setImportState] = React.useState({
    active: false,
    message: '',
  });
  const importInFlightRef = React.useRef(false);
  const [followChecking, setFollowChecking] = React.useState(false);
  const [followMessage, setFollowMessage] = React.useState('');
  const handleImportTxt = React.useCallback(async () => {
    // 连点可早于 loading 的 React 提交，先同步加锁，防止弹出两个文件选择器并重复入库。
    if (importInFlightRef.current) return;
    importInFlightRef.current = true;
    try {
      setImportState({ active: true, message: '正在打开文件选择器...' });
      await waitForNextPaint();
      const picked = await pickTxtFile();
      if (!picked) return;
      if (!picked.content.trim()) throw new Error('TXT 文件没有可阅读的正文');

      // 大 TXT 的读取和章节切分都在 JS 线程，先刷新 loading，避免用户看到页面长时间无响应。
      setImportState({ active: true, message: '正在解析本地 TXT...' });
      await waitForNextPaint();

      const bookId = Date.now().toString();
      const newBook: Book = {
        id: bookId,
        title: picked.name,
        author: '本地导入',
        fileFormat: 'txt',
        addedAt: Date.now(),
        updatedAt: Date.now(),
        progress: 0,
      };
      const chapters = parseTxtChapters(bookId, picked.content);
      newBook.totalChapters = chapters.length;

      setImportState({ active: true, message: '正在整理章节...' });
      await waitForNextPaint();

      // 正文保存成功后才显示入库成功，失败时不留下只有书名的空书架条目。
      await setChapters(bookId, chapters);
      addBook(newBook);
      navigation.navigate('BookDetail', { bookId });
    } catch (error) {
      Alert.alert(
        '导入失败',
        error instanceof Error ? error.message : '请确认文件格式后重试',
      );
    } finally {
      importInFlightRef.current = false;
      setImportState({ active: false, message: '' });
    }
  }, [addBook, navigation, setChapters]);

  const unfinishedCount = books.filter(b => b.progress < 100).length;
  const followedCount = books.filter(b => b.following).length;
  const unreadUpdates = books.reduce(
    (sum, book) => sum + (book.unreadUpdates || 0),
    0,
  );
  const needsDailyFollowCheck = books.some(
    book => book.following && !isToday(book.lastUpdateCheckAt),
  );
  const shown = React.useMemo(() => {
    const keyword = shelfQuery.trim().toLowerCase();
    return (
      applyFilter(books, filter)
        .filter(book => {
          if (!keyword) return true;
          return `${book.title} ${book.author}`.toLowerCase().includes(keyword);
        })
        // 新加的书和最近读的书优先露出；追更检查仅改 updatedAt，不应打乱续读顺序。
        .sort(
          (a, b) =>
            Math.max(b.addedAt, b.lastReadAt || 0) -
            Math.max(a.addedAt, a.lastReadAt || 0),
        )
    );
  }, [books, filter, shelfQuery]);
  const shownBookIds = shown.map(book => book.id);
  const allShownSelected = areVisibleBooksSelected(
    selectedBookIds,
    shownBookIds,
  );
  const hasActiveShelfFilters =
    filter !== '全部' || shelfQuery.trim().length > 0;
  const filteredEmptyMessage = React.useMemo(() => {
    const keyword = shelfQuery.trim();
    if (keyword && filter !== '全部') {
      return `“${keyword}”在“${filter}”分类下没有匹配书籍`;
    }
    if (keyword) {
      return `没有找到书名或作者包含“${keyword}”的书籍`;
    }
    return `书架中暂无“${filter}”书籍`;
  }, [filter, shelfQuery]);

  const clearShelfFilters = React.useCallback(() => {
    // 一次重置分类和关键词，避免用户在空结果页逐项排查隐藏条件。
    setFilter('全部');
    setShelfQuery('');
    setShelfSearchOpen(false);
  }, []);

  const openBookFinder = React.useCallback(() => {
    navigation.navigate('MainTabs', { screen: 'Search' });
  }, [navigation]);

  const onCheckFollowed = async () => {
    if (followChecking || automaticCheck.checking || followedCount === 0)
      return;
    setFollowChecking(true);
    try {
      const result = await checkFollowedBooks({ cacheNewChapters: true });
      setFollowMessage(formatFollowResult(result));
    } finally {
      setFollowChecking(false);
    }
  };

  const automaticCheck = useAutomaticFollowCheck(
    libraryHydrated &&
      followedCount > 0 &&
      needsDailyFollowCheck &&
      !followChecking,
    // 启动只检查新章，不自动抓正文；手动“检查更新”仍保留新章缓存能力。
    () => checkFollowedBooks({ onlyIfStale: true, cacheNewChapters: false }),
  );
  React.useEffect(() => {
    if (automaticCheck.result && automaticCheck.result.updated > 0) {
      setFollowMessage(formatFollowResult(automaticCheck.result));
    }
  }, [automaticCheck.result]);

  return (
    <View
      style={[styles.container, { backgroundColor: theme.colors.background }]}
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <View style={styles.headerCopy}>
            <Text style={[styles.title, { color: theme.colors.text }]}>
              {selectionMode ? '书架管理' : '书架'}
            </Text>
            <Text
              variant="caption"
              color="textSecondary"
              style={{ marginTop: 3 }}
            >
              {selectionMode
                ? `已选 ${selectedBookIds.length} 本 · 当前显示 ${shown.length} 本`
                : `共 ${books.length} 本${
                    unfinishedCount > 0 ? ` · ${unfinishedCount} 本未读完` : ''
                  }`}
            </Text>
          </View>
          <View style={styles.headerActions}>
            {selectionMode ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    allShownSelected
                      ? '取消全选当前显示的书籍'
                      : '全选当前显示的书籍'
                  }
                  accessibilityState={{ disabled: shown.length === 0 }}
                  disabled={shown.length === 0}
                  hitSlop={4}
                  onPress={() =>
                    setSelectedBookIds(ids =>
                      toggleVisibleBookSelection(ids, shownBookIds),
                    )
                  }
                  style={[
                    styles.iconBtn,
                    { backgroundColor: theme.colors.surface },
                    shown.length === 0 && styles.disabledHeaderAction,
                    theme.shadows.sm,
                  ]}
                >
                  <Icon
                    family="feather"
                    name={allShownSelected ? 'square' : 'check-square'}
                    size={22}
                    color={theme.colors.text}
                  />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="完成书架管理"
                  hitSlop={4}
                  onPress={() => {
                    setSelectedBookIds([]);
                    setSelectionMode(false);
                  }}
                  style={[
                    styles.iconBtn,
                    { backgroundColor: theme.colors.surface },
                    theme.shadows.sm,
                  ]}
                >
                  <Icon
                    family="feather"
                    name="check"
                    size={24}
                    color={theme.colors.accentDark}
                  />
                </Pressable>
              </>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="管理书架书籍"
                hitSlop={4}
                onPress={() => setSelectionMode(true)}
                style={[
                  styles.iconBtn,
                  { backgroundColor: theme.colors.surface },
                  theme.shadows.sm,
                ]}
              >
                <Icon
                  family="feather"
                  name="edit"
                  size={21}
                  color={theme.colors.text}
                />
              </Pressable>
            )}
            {!selectionMode ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  shelfSearchOpen ? '关闭书架搜索' : '搜索书架'
                }
                accessibilityState={{ expanded: shelfSearchOpen }}
                hitSlop={4}
                onPress={() => {
                  setShelfSearchOpen(open => !open);
                  if (shelfSearchOpen) setShelfQuery('');
                }}
                style={[
                  styles.iconBtn,
                  { backgroundColor: theme.colors.surface },
                  theme.shadows.sm,
                ]}
              >
                <Icon
                  family="feather"
                  name="search"
                  size={18}
                  color={theme.colors.text}
                />
              </Pressable>
            ) : null}
            {!selectionMode ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  gridView ? '切换为列表视图' : '切换为网格视图'
                }
                hitSlop={4}
                onPress={() => setGridView(v => !v)}
                style={[
                  styles.iconBtn,
                  { backgroundColor: theme.colors.surface },
                  theme.shadows.sm,
                ]}
              >
                <Icon
                  family="feather"
                  name={gridView ? 'list' : 'grid'}
                  size={18}
                  color={theme.colors.text}
                />
              </Pressable>
            ) : null}
          </View>
        </View>

        {!selectionMode && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="打开阅读手记，按书和年份回顾"
            onPress={() => navigation.navigate('JournalHome')}
            style={[
              styles.journalEntry,
              { borderBottomColor: theme.colors.border },
            ]}
          >
            <Icon
              family="feather"
              name="edit-3"
              size={18}
              color={theme.colors.accentDark}
            />
            <Text style={styles.journalEntryTitle}>阅读手记</Text>
            <Text color="textSecondary" style={styles.journalEntryDescription}>
              按书和年份回顾
            </Text>
            <Icon
              family="feather"
              name="chevron-right"
              size={18}
              color={theme.colors.textSecondary}
            />
          </Pressable>
        )}

        {shelfSearchOpen ? (
          <View
            style={[
              styles.shelfSearch,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Icon name="search" size={17} color={theme.colors.textSecondary} />
            <TextInput
              accessibilityLabel="搜索书架"
              value={shelfQuery}
              onChangeText={setShelfQuery}
              placeholder="在书架中搜索书名、作者"
              placeholderTextColor={theme.colors.textSecondary}
              autoFocus
              style={[styles.shelfSearchInput, { color: theme.colors.text }]}
            />
            {shelfQuery ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="清除书架搜索关键词"
                onPress={() => setShelfQuery('')}
                hitSlop={8}
                style={styles.searchClearButton}
              >
                <Icon
                  name="close"
                  size={17}
                  color={theme.colors.textSecondary}
                />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterRow}
          contentContainerStyle={{ gap: 8 }}
        >
          {FILTERS.map(f => {
            const on = f === filter;
            return (
              <Pressable
                key={f}
                accessibilityRole="button"
                accessibilityLabel={`筛选：${f}`}
                accessibilityState={{ selected: on }}
                onPress={() => setFilter(f)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: on
                      ? theme.colors.accentDark
                      : theme.colors.surface,
                    borderColor: on
                      ? theme.colors.accentDark
                      : theme.colors.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: on ? '#fff' : theme.colors.text,
                    fontSize: 13,
                    fontWeight: '500',
                  }}
                >
                  {f}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {hasActiveShelfFilters && shown.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="清除书架筛选与搜索"
            onPress={clearShelfFilters}
            style={styles.clearFiltersButton}
          >
            <Icon name="close" size={15} color={theme.colors.accent} />
            <Text
              style={[styles.clearFiltersText, { color: theme.colors.accent }]}
            >
              清除筛选与搜索
            </Text>
          </Pressable>
        ) : null}

        {followedCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              followChecking || automaticCheck.checking
                ? '正在检查追更'
                : `检查 ${followedCount} 本追更书`
            }
            accessibilityState={{
              disabled: followChecking || automaticCheck.checking,
              busy: followChecking || automaticCheck.checking,
            }}
            onPress={onCheckFollowed}
            disabled={followChecking || automaticCheck.checking}
            style={[
              styles.followBar,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Icon
              name="notifications-active"
              size={18}
              color={theme.colors.accentDark}
            />
            <Text style={[styles.followText, { color: theme.colors.text }]}>
              {followChecking || automaticCheck.checking
                ? '正在检查追更…'
                : unreadUpdates > 0
                ? `追更更新：${unreadUpdates} 章`
                : `检查 ${followedCount} 本追更书`}
            </Text>
            <Icon
              name="chevron-right"
              size={18}
              color={theme.colors.textSecondary}
            />
          </Pressable>
        ) : null}
        {followMessage ? (
          <Text
            style={[
              styles.followMessage,
              { color: theme.colors.textSecondary },
            ]}
          >
            {followMessage}
          </Text>
        ) : null}

        {books.length === 0 && !hasActiveShelfFilters ? (
          <View style={styles.empty}>
            <Icon
              name="menu-book"
              size={40}
              color={theme.colors.textSecondary}
            />
            <Text
              variant="body"
              color="textSecondary"
              style={{ marginTop: 12, marginBottom: 20 }}
            >
              书架空空如也，先去搜一本喜欢的书
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="去搜书"
              onPress={openBookFinder}
              style={[
                styles.emptyImportBtn,
                { backgroundColor: theme.colors.accentDark },
              ]}
            >
              <Text
                style={{
                  color: '#fff',
                  fontWeight: Platform.select({ ios: '600', android: 'bold' }),
                  fontSize: 14,
                }}
              >
                去搜书
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="导入本地 TXT"
              accessibilityState={{
                disabled: importState.active,
                busy: importState.active,
              }}
              onPress={handleImportTxt}
              disabled={importState.active}
              style={styles.emptySecondaryImport}
            >
              <Text style={{ color: theme.colors.accent, fontSize: 13.5 }}>
                导入本地 TXT
              </Text>
            </Pressable>
          </View>
        ) : shown.length === 0 ? (
          <View style={styles.emptyFiltered}>
            <Icon
              name="search-off"
              size={32}
              color={theme.colors.textSecondary}
            />
            <Text
              variant="body"
              color="textSecondary"
              style={{ marginTop: 10 }}
            >
              {filteredEmptyMessage}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清除书架筛选与搜索"
              onPress={clearShelfFilters}
              style={[
                styles.emptyClearButton,
                { borderColor: theme.colors.border },
              ]}
            >
              <Icon name="close" size={16} color={theme.colors.accent} />
              <Text
                style={[styles.emptyClearText, { color: theme.colors.accent }]}
              >
                清除筛选与搜索
              </Text>
            </Pressable>
          </View>
        ) : gridView ? (
          <View style={styles.grid}>
            {shown.map(b => {
              const badge =
                (b.unreadUpdates || 0) > 0
                  ? {
                      label: `更新 ${b.unreadUpdates}`,
                      color: theme.colors.accent,
                    }
                  : b.progress >= 100
                  ? { label: '已读完', color: theme.colors.gold }
                  : b.fileFormat === 'txt'
                  ? { label: '导入', color: theme.colors.accent }
                  : null;
              return (
                <Pressable
                  key={b.id}
                  accessibilityRole="button"
                  accessibilityLabel={bookAccessibilityLabel(b)}
                  accessibilityHint={
                    selectionMode
                      ? '双击切换选择状态'
                      : '双击打开书籍，长按进入多选'
                  }
                  accessibilityState={
                    selectionMode
                      ? { selected: selectedBookIds.includes(b.id) }
                      : undefined
                  }
                  style={styles.gridItem}
                  onPress={() =>
                    selectionMode
                      ? toggleSelection(b.id)
                      : navigation.navigate('BookDetail', { bookId: b.id })
                  }
                  onLongPress={() => enterSelection(b.id)}
                  delayLongPress={350}
                >
                  <View style={[styles.shelfCard, theme.shadows.sm]}>
                    <BookCover
                      id={b.id}
                      uri={b.cover}
                      title={b.title}
                      author={b.author}
                      style={styles.gridCover}
                    />
                    <View
                      style={[
                        styles.coverProgress,
                        {
                          backgroundColor: theme.colors.surface,
                          borderTopColor: theme.colors.border,
                        },
                      ]}
                    >
                      <View style={styles.coverProgressRow}>
                        <Text
                          style={[
                            styles.coverProgressText,
                            { color: theme.colors.textSecondary },
                          ]}
                          numberOfLines={1}
                          maxFontSizeMultiplier={1}
                        >
                          读至 {Math.round(b.progress)}%
                        </Text>
                        {badge && (
                          <Text
                            style={[styles.badgeText, { color: badge.color }]}
                            numberOfLines={1}
                            maxFontSizeMultiplier={1}
                          >
                            {badge.label}
                          </Text>
                        )}
                      </View>
                      <View
                        style={[
                          styles.coverProgressTrack,
                          { backgroundColor: theme.colors.border },
                        ]}
                      >
                        <View
                          style={[
                            styles.coverProgressFill,
                            {
                              backgroundColor: theme.colors.accent,
                              width: `${Math.max(
                                0,
                                Math.min(100, b.progress),
                              )}%`,
                            },
                          ]}
                        />
                      </View>
                    </View>
                  </View>
                  <Text
                    numberOfLines={2}
                    style={[styles.gridBookTitle, { color: theme.colors.text }]}
                  >
                    {b.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.gridBookAuthor,
                      { color: theme.colors.textSecondary },
                    ]}
                  >
                    {b.author || '作者未知'}
                  </Text>
                  {selectionMode ? (
                    <View
                      style={[
                        styles.selectionBadge,
                        {
                          backgroundColor: selectedBookIds.includes(b.id)
                            ? theme.colors.accentDark
                            : theme.colors.surface,
                          borderColor: selectedBookIds.includes(b.id)
                            ? theme.colors.accentDark
                            : theme.colors.textSecondary,
                        },
                      ]}
                    >
                      {selectedBookIds.includes(b.id) && (
                        <Icon
                          family="feather"
                          name="check"
                          size={15}
                          color="#fff"
                        />
                      )}
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
            {!selectionMode ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="去搜书"
                style={styles.gridItem}
                onPress={openBookFinder}
              >
                <View
                  style={[styles.addTile, { borderColor: theme.colors.border }]}
                >
                  <View style={styles.cover} />
                  <View style={styles.addTileFooter} />
                  <View style={styles.addTileContent}>
                    <Icon
                      name="add"
                      size={26}
                      color={theme.colors.textSecondary}
                      style={styles.addTileIcon}
                    />
                    <Text
                      variant="caption"
                      color="textSecondary"
                      style={styles.addTileText}
                    >
                      去搜书
                    </Text>
                  </View>
                </View>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={styles.list}>
            {shown.map(b => (
              <Pressable
                key={b.id}
                accessibilityRole="button"
                accessibilityLabel={bookAccessibilityLabel(b)}
                accessibilityHint={
                  selectionMode
                    ? '双击切换选择状态'
                    : '双击打开书籍，长按进入多选'
                }
                accessibilityState={
                  selectionMode
                    ? { selected: selectedBookIds.includes(b.id) }
                    : undefined
                }
                style={[
                  styles.listItem,
                  { borderBottomColor: theme.colors.border },
                ]}
                onPress={() =>
                  selectionMode
                    ? toggleSelection(b.id)
                    : navigation.navigate('BookDetail', { bookId: b.id })
                }
                onLongPress={() => enterSelection(b.id)}
                delayLongPress={350}
              >
                <BookCover
                  id={b.id}
                  uri={b.cover}
                  title={b.title}
                  author={b.author}
                  compact
                  style={styles.listCover}
                />
                <View style={styles.listInfo}>
                  <Text variant="h3" numberOfLines={1}>
                    {b.title}
                  </Text>
                  <Text
                    variant="caption"
                    color="textSecondary"
                    style={{ marginTop: 4 }}
                  >
                    {b.author} · 已读 {b.progress}%
                  </Text>
                </View>
                {selectionMode ? (
                  <Icon
                    family="feather"
                    name={
                      selectedBookIds.includes(b.id) ? 'check-circle' : 'circle'
                    }
                    size={21}
                    color={
                      selectedBookIds.includes(b.id)
                        ? theme.colors.accentDark
                        : theme.colors.textSecondary
                    }
                  />
                ) : null}
              </Pressable>
            ))}
            {!selectionMode ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="去搜书"
                onPress={openBookFinder}
                style={[
                  styles.listImportBtn,
                  { borderColor: theme.colors.border },
                ]}
              >
                <Icon name="add" size={18} color={theme.colors.textSecondary} />
                <Text
                  variant="body"
                  color="textSecondary"
                  style={{ marginLeft: 6 }}
                >
                  去搜书
                </Text>
              </Pressable>
            ) : null}
            {!selectionMode ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="导入本地 TXT"
                accessibilityState={{
                  disabled: importState.active,
                  busy: importState.active,
                }}
                onPress={handleImportTxt}
                disabled={importState.active}
                style={styles.listSecondaryImport}
              >
                <Text style={{ color: theme.colors.accent, fontSize: 13.5 }}>
                  导入本地 TXT
                </Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </ScrollView>
      {selectionMode && (
        <View
          style={[
            styles.selectionActionBar,
            {
              backgroundColor: theme.colors.background,
              borderTopColor: theme.colors.border,
            },
          ]}
        >
          <View style={styles.selectionSummary}>
            <Text style={styles.selectionCount}>
              已选 {selectedBookIds.length} 本
            </Text>
            <Text color="textSecondary" style={styles.selectionHint}>
              {selectedBookIds.length
                ? '移到回收站后可还原'
                : '点选要管理的书籍'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`将已选的 ${selectedBookIds.length} 本书移到回收站`}
            accessibilityState={{ disabled: selectedBookIds.length === 0 }}
            disabled={selectedBookIds.length === 0}
            onPress={() => setPendingDeleteIds([...selectedBookIds])}
            style={[
              styles.selectionDeleteButton,
              {
                backgroundColor: theme.colors.danger,
                opacity: selectedBookIds.length ? 1 : 0.45,
              },
            ]}
          >
            <Icon family="feather" name="trash-2" size={22} color="#fff" />
          </Pressable>
        </View>
      )}
      {importState.active && (
        <View style={styles.importOverlay}>
          <View
            style={[
              styles.importPanel,
              { backgroundColor: theme.colors.surface },
              theme.shadows.md,
            ]}
          >
            <ActivityIndicator size="large" color={theme.colors.accentDark} />
            <Text
              style={[styles.importTitle, { color: theme.colors.text }]}
              numberOfLines={1}
            >
              {importState.message || '正在导入...'}
            </Text>
            <Text
              variant="caption"
              color="textSecondary"
              style={styles.importHint}
            >
              大文件需要切分章节，请稍候
            </Text>
          </View>
        </View>
      )}
      {pendingDeleteIds ? (
        <View style={styles.deleteBackdrop}>
          <View
            style={[
              styles.deleteDialog,
              { backgroundColor: theme.colors.surface },
              theme.shadows.md,
            ]}
          >
            <Text style={[styles.deleteTitle, { color: theme.colors.text }]}>
              移到回收站？
            </Text>
            <Text
              style={[
                styles.deleteMessage,
                { color: theme.colors.textSecondary },
              ]}
            >
              已选的 {pendingDeleteIds.length}{' '}
              本书将移出书架。章节缓存、阅读进度与书签都会保留，可在「我的 -
              回收站」还原。
            </Text>
            <View style={styles.deleteActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="取消移到回收站"
                style={[
                  styles.deleteButton,
                  { borderColor: theme.colors.border },
                ]}
                onPress={() => setPendingDeleteIds(null)}
              >
                <Icon
                  family="feather"
                  name="x"
                  size={23}
                  color={theme.colors.text}
                />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`将 ${pendingDeleteIds.length} 本书移到回收站`}
                style={[
                  styles.deleteButton,
                  { backgroundColor: theme.colors.danger },
                ]}
                onPress={() => {
                  pendingDeleteIds.forEach(removeBook);
                  setPendingDeleteIds(null);
                  setSelectedBookIds([]);
                  setSelectionMode(false);
                }}
              >
                <Icon family="feather" name="trash-2" size={22} color="#fff" />
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const COVER_FOOTER_HEIGHT = 42;

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  scrollContent: { paddingTop: 8, paddingBottom: 24 },
  headerRow: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerCopy: { flex: 1, minWidth: 0 },
  title: {
    fontFamily: SERIF_FONT,
    fontSize: 25,
    lineHeight: 36,
    fontWeight: Platform.select({ ios: '700', android: 'bold' }),
    letterSpacing: 0.5,
  },
  headerActions: { flexDirection: 'row', flexShrink: 0, gap: 8 },
  journalEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 44,
    marginHorizontal: 20,
    marginTop: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  journalEntryTitle: { fontSize: 14, fontWeight: '600' },
  journalEntryDescription: { flex: 1, minWidth: 0, fontSize: 12 },
  shelfSearch: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    height: 44,
    marginHorizontal: 20,
    marginTop: 6,
    paddingHorizontal: 12,
  },
  shelfSearchInput: { flex: 1, fontSize: 13.5, padding: 0 },
  searchClearButton: {
    alignItems: 'center',
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledHeaderAction: { opacity: 0.45 },
  selectionActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  selectionSummary: { flex: 1, minWidth: 0 },
  selectionCount: { fontSize: 15, fontWeight: '600' },
  selectionHint: { fontSize: 12, marginTop: 2 },
  selectionDeleteButton: {
    width: 48,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    borderRadius: 12,
  },
  filterRow: { marginTop: 14, paddingHorizontal: 20 },
  clearFiltersButton: {
    alignItems: 'center',
    alignSelf: 'flex-end',
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'center',
    marginRight: 20,
    minHeight: 44,
    paddingHorizontal: 4,
  },
  clearFiltersText: { fontSize: 12.5 },
  followBar: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    marginHorizontal: 20,
    marginTop: 14,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  followText: { flex: 1, fontSize: 13, fontWeight: '600', marginLeft: 8 },
  followMessage: { fontSize: 12, marginHorizontal: 20, marginTop: 7 },
  filterChip: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
  },
  empty: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 32 },
  emptyFiltered: {
    alignItems: 'center',
    paddingTop: 52,
    paddingHorizontal: 32,
  },
  emptyImportBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: 12,
    paddingHorizontal: 26,
    borderRadius: 10,
  },
  emptySecondaryImport: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    minHeight: 44,
    paddingHorizontal: 12,
  },
  emptyClearButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 5,
    justifyContent: 'center',
    marginTop: 16,
    minHeight: 44,
    paddingHorizontal: 16,
  },
  emptyClearText: { fontSize: 13 },
  grid: {
    paddingHorizontal: 20,
    paddingTop: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 13,
    rowGap: 16,
  },
  gridItem: { width: '30.5%', position: 'relative' },
  shelfCard: { borderRadius: 8, overflow: 'hidden' },
  cover: {
    width: '100%',
    aspectRatio: BOOK_COVER_ASPECT_RATIO,
    overflow: 'hidden',
  },
  gridCover: { borderRadius: 0 },
  gridBookTitle: {
    fontSize: 12,
    lineHeight: 18,
    minHeight: 36,
    marginTop: 8,
    fontWeight: '600',
  },
  gridBookAuthor: { fontSize: 10, lineHeight: 15, marginTop: 2 },
  badgeText: {
    flexShrink: 1,
    fontSize: 9,
    lineHeight: 14,
    textAlign: 'right',
    fontWeight: Platform.select({ ios: '600', android: 'bold' }),
  },
  coverProgress: {
    height: COVER_FOOTER_HEIGHT,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  coverProgressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  coverProgressText: {
    flexShrink: 0,
    fontSize: 10,
    fontWeight: '500',
    lineHeight: 14,
  },
  coverProgressTrack: {
    borderRadius: 2,
    height: 3,
    marginTop: 7,
    overflow: 'hidden',
  },
  coverProgressFill: {
    borderRadius: 2,
    height: '100%',
  },
  addTileFooter: { height: COVER_FOOTER_HEIGHT },
  addTile: {
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  addTileContent: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addTileIcon: {
    height: 26,
    lineHeight: 26,
    textAlign: 'center',
    width: 26,
  },
  addTileText: {
    lineHeight: 15,
    marginTop: 6,
    textAlign: 'center',
    width: '100%',
  },
  list: { paddingHorizontal: 20, paddingTop: 10 },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  listCover: {
    width: 52,
    aspectRatio: BOOK_COVER_ASPECT_RATIO,
    borderRadius: 5,
    overflow: 'hidden',
  },
  listInfo: {
    flex: 1,
    marginLeft: 14,
    justifyContent: 'center',
  },
  listImportBtn: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: 11,
    borderWidth: 1,
    borderRadius: 8,
  },
  listSecondaryImport: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: 12,
  },
  importOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,.18)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  importPanel: {
    width: '100%',
    maxWidth: 280,
    borderRadius: 10,
    paddingVertical: 24,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  importTitle: {
    marginTop: 14,
    fontSize: 15,
    fontWeight: Platform.select({ ios: '600', android: 'bold' }),
  },
  importHint: { marginTop: 6, textAlign: 'center' },
  deleteBackdrop: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,.42)',
    justifyContent: 'center',
    padding: 24,
    zIndex: 20,
  },
  selectionBadge: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    height: 24,
    justifyContent: 'center',
    position: 'absolute',
    right: 5,
    top: 5,
    width: 24,
    zIndex: 3,
  },
  deleteDialog: {
    borderRadius: 8,
    maxWidth: 360,
    padding: 20,
    width: '100%',
  },
  deleteTitle: { fontSize: 18, fontWeight: '700' },
  deleteMessage: { fontSize: 14, lineHeight: 21, marginTop: 10 },
  deleteActions: { flexDirection: 'row', gap: 10, marginTop: 20 },
  deleteButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    borderWidth: 1,
    flex: 1,
    minHeight: 44,
    paddingVertical: 10,
  },
});
