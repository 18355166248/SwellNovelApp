import React from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useAtomValue } from 'jotai';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BookCover, Icon, Text } from '../components';
import { JournalHeader } from '../components/JournalHeader';
import { useTheme } from '../theme/ThemeContext';
import { SERIF_FONT } from '../theme/fonts';
import type { RootStackParamList } from '../types/navigation';
import {
  activeBooksAtom,
  journalsAtom,
  readingStatsAtom,
} from '../store/atoms';
import {
  journalEntries,
  journalStateLabel,
  journalDateLabel,
} from '../utils/journals';
import type { JournalEntry } from '../utils/journals';

type Navigation = NativeStackNavigationProp<RootStackParamList>;
type ViewMode = 'books' | 'years';
type Filter = 'all' | 'reading' | 'finished' | 'abandoned';

function excerpt(entry: JournalEntry): string {
  const body = entry.journal?.review || entry.journal?.notes[0]?.body || '';
  return body.replace(/[#*\n]+/g, ' ').trim();
}

function sortTime(entry: JournalEntry): number {
  return (
    entry.latestReadAt ?? (entry.dates[0] ? Date.parse(entry.dates[0]) : 0)
  );
}

export default function JournalHomeScreen() {
  const navigation = useNavigation<Navigation>();
  const { theme } = useTheme();
  const books = useAtomValue(activeBooksAtom);
  const journals = useAtomValue(journalsAtom);
  const stats = useAtomValue(readingStatsAtom);
  const [mode, setMode] = React.useState<ViewMode>('books');
  const [filter, setFilter] = React.useState<Filter>('all');
  const [query, setQuery] = React.useState('');
  const hasFilters = !!query.trim() || filter !== 'all';
  const clearFilters = () => {
    setQuery('');
    setFilter('all');
    Keyboard.dismiss();
  };
  const entries = React.useMemo(
    () => journalEntries(books, journals, stats),
    [books, journals, stats],
  );
  const filtered = React.useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase();
    return entries.filter(entry => {
      if (filter !== 'all' && entry.state !== filter) return false;
      if (!keyword) return true;
      return `${entry.title} ${entry.author ?? ''} ${
        entry.journal?.review ?? ''
      } ${entry.journal?.notes.map(note => note.body).join(' ') ?? ''}`
        .toLocaleLowerCase()
        .includes(keyword);
    });
  }, [entries, filter, query]);
  const ordered = React.useMemo(
    () => [...filtered].sort((a, b) => sortTime(b) - sortTime(a)),
    [filtered],
  );
  const years = React.useMemo(() => {
    const grouped = new Map<
      string,
      Array<{ entry: JournalEntry; date?: string }>
    >();
    for (const entry of filtered) {
      const distinctYears = new Set(entry.dates.map(date => date.slice(0, 4)));
      if (distinctYears.size === 0 && entry.journal)
        distinctYears.add('未填日期');
      distinctYears.forEach(year => {
        const items = grouped.get(year) ?? [];
        items.push({
          entry,
          date: entry.dates.find(date => date.startsWith(year)),
        });
        grouped.set(year, items);
      });
    }
    return [...grouped.entries()].sort(([a], [b]) => {
      if (a === '未填日期') return 1;
      if (b === '未填日期') return -1;
      return b.localeCompare(a);
    });
  }, [filtered]);

  // 年份页只计入有归档分组的书，跨年读过的同一本仍只计一次。
  const visibleCount =
    mode === 'books'
      ? ordered.length
      : new Set(
          years.flatMap(([, items]) => items.map(({ entry }) => entry.id)),
        ).size;

  const openEntry = (entry: JournalEntry) =>
    navigation.navigate('JournalDetail', { journalId: entry.id });

  const renderEntry = (entry: JournalEntry, date?: string) => (
    <Pressable
      key={entry.id}
      accessibilityRole="button"
      accessibilityLabel={`查看${entry.title}的阅读手记`}
      onPress={() => openEntry(entry)}
      style={[styles.row, { borderBottomColor: theme.colors.border }]}
    >
      <BookCover
        id={entry.id}
        title={entry.title}
        uri={entry.cover}
        compact
        style={styles.cover}
      />
      <View style={styles.rowCopy}>
        <Text numberOfLines={1} style={styles.rowTitle}>
          {entry.title}
        </Text>
        {!!entry.author && (
          <Text color="textSecondary" numberOfLines={1} style={styles.author}>
            {entry.author}
          </Text>
        )}
        <Text style={[styles.meta, { color: theme.colors.accentDark }]}>
          {journalStateLabel(entry.state)}
          {entry.book
            ? ` · 书架中${
                entry.book.progress > 0
                  ? ` · ${Math.round(entry.book.progress)}%`
                  : ''
              }`
            : ' · 历史补录'}
        </Text>
        <Text color="textSecondary" style={styles.date}>
          {journalDateLabel(date ?? entry.dates[0])}
        </Text>
        {!!excerpt(entry) && (
          <Text numberOfLines={2} style={styles.excerpt}>
            {excerpt(entry)}
          </Text>
        )}
      </View>
      <Icon
        family="feather"
        name="chevron-right"
        size={18}
        color={theme.colors.textSecondary}
      />
    </Pressable>
  );

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={{ flex: 1, backgroundColor: theme.colors.background }}
    >
      <JournalHeader
        title="阅读手记"
        subtitle="书架与回忆，都在这里"
        onBack={() => navigation.goBack()}
        action={{
          label: '导入',
          accessibilityLabel: '批量导入旧记录',
          onPress: () => navigation.navigate('JournalImport'),
        }}
      />
      <View style={[styles.switch, { backgroundColor: theme.colors.surface }]}>
        {(
          [
            ['books', '按书'],
            ['years', '按年份'],
          ] as const
        ).map(([value, label]) => (
          <Pressable
            key={value}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === value }}
            onPress={() => setMode(value)}
            style={[
              styles.switchItem,
              mode === value && { backgroundColor: theme.colors.accentDark },
            ]}
          >
            <Icon
              family="feather"
              name={value === 'books' ? 'book-open' : 'calendar'}
              size={18}
              color={mode === value ? '#fff' : theme.colors.textSecondary}
            />
            <Text
              style={{
                color: mode === value ? '#fff' : theme.colors.text,
                fontWeight: '600',
              }}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={[styles.search, { backgroundColor: theme.colors.surface }]}>
        <Icon
          family="feather"
          name="search"
          size={19}
          color={theme.colors.textSecondary}
        />
        <TextInput
          accessibilityLabel="搜索书名、人物或感想"
          placeholder="搜索书名、人物或感想"
          placeholderTextColor={theme.colors.textSecondary}
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
          autoCorrect={false}
          onSubmitEditing={Keyboard.dismiss}
          style={[styles.searchInput, { color: theme.colors.text }]}
        />
        {!!query.length && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="清空手记搜索"
            onPress={() => setQuery('')}
            style={styles.clearSearch}
          >
            <Icon
              family="feather"
              name="x"
              size={18}
              color={theme.colors.textSecondary}
            />
          </Pressable>
        )}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}
        contentContainerStyle={styles.filters}
        keyboardShouldPersistTaps="handled"
      >
        {(
          [
            ['all', '全部'],
            ['reading', '在读'],
            ['finished', '已读完'],
            ['abandoned', '已弃读'],
          ] as const
        ).map(([value, label]) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === value }}
            onPress={() => setFilter(value)}
            style={[
              styles.filter,
              {
                backgroundColor:
                  filter === value
                    ? theme.colors.accentDark
                    : theme.colors.surface,
              },
            ]}
          >
            <Text
              style={{
                color: filter === value ? '#fff' : theme.colors.text,
                fontSize: 13,
              }}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Text color="textSecondary" style={styles.resultCount}>
          {hasFilters ? '找到' : '共'} {visibleCount} 本
          {mode === 'years' ? ' · 按阅读年份归档' : ''}
        </Text>
        {mode === 'books' ? (
          <View
            style={[styles.list, { backgroundColor: theme.colors.surface }]}
          >
            {ordered.map(entry => renderEntry(entry))}
          </View>
        ) : (
          years.map(([year, items]) => (
            <View key={year} style={styles.yearGroup}>
              <Text
                style={[
                  styles.year,
                  { color: theme.colors.accentDark, fontFamily: SERIF_FONT },
                ]}
              >
                {year} <Text style={{ fontSize: 13 }}>{items.length} 本</Text>
              </Text>
              <View
                style={[styles.list, { backgroundColor: theme.colors.surface }]}
              >
                {items
                  .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
                  .map(({ entry, date }) => renderEntry(entry, date))}
              </View>
            </View>
          ))
        )}
        {(mode === 'books' ? ordered.length === 0 : years.length === 0) && (
          <View style={styles.empty}>
            <Icon
              family="feather"
              name={hasFilters ? 'search' : 'edit-3'}
              size={30}
              color={theme.colors.textSecondary}
            />
            <Text style={styles.emptyTitle}>
              {hasFilters ? '没有找到匹配的手记' : '把读过的故事留下来'}
            </Text>
            <Text color="textSecondary" style={styles.emptyHint}>
              {hasFilters
                ? '试试其他书名或关键词，也可以清除筛选。'
                : mode === 'years' && entries.length > 0
                ? '书架中的书读过后会出现在对应年份，也可以在手记中补填日期。'
                : '书架里的书会自动出现在这里，读过的旧书也可以补录。'}
            </Text>
            {hasFilters && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="清除手记搜索与筛选"
                onPress={clearFilters}
                style={styles.reset}
              >
                <Text style={{ color: theme.colors.accentDark }}>
                  清除搜索与筛选
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>
      <View
        style={[
          styles.footer,
          {
            backgroundColor: theme.colors.background,
            borderTopColor: theme.colors.border,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="补录旧书"
          onPress={() => navigation.navigate('JournalEdit', {})}
          style={[styles.primary, { backgroundColor: theme.colors.accentDark }]}
        >
          <Icon family="feather" name="plus" size={19} color="#fff" />
          <Text style={styles.primaryText}>补录旧书</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  switch: {
    marginHorizontal: 20,
    flexDirection: 'row',
    borderRadius: 14,
    padding: 3,
  },
  switchItem: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 11,
  },
  search: {
    marginHorizontal: 20,
    marginTop: 15,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 4,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 13, marginLeft: 8 },
  clearSearch: {
    width: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterScroll: { flexGrow: 0, flexShrink: 0, marginVertical: 12 },
  filters: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    gap: 8,
  },
  filter: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 22,
  },
  resultCount: { fontSize: 12, marginBottom: 10 },
  content: { paddingHorizontal: 20, paddingBottom: 28 },
  list: { borderRadius: 15, paddingHorizontal: 12, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cover: { width: 58, height: 78, borderRadius: 5, marginRight: 12 },
  rowCopy: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 16, fontWeight: '700' },
  author: { fontSize: 12, marginTop: 2 },
  meta: { fontSize: 12, marginTop: 6 },
  date: { fontSize: 12, marginTop: 3 },
  excerpt: { fontSize: 13, lineHeight: 19, marginTop: 6 },
  yearGroup: { marginBottom: 16 },
  year: { fontSize: 26, marginBottom: 9, fontWeight: '600' },
  empty: { paddingHorizontal: 20, paddingVertical: 32, alignItems: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '600', marginTop: 14 },
  emptyHint: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 23,
    marginTop: 8,
  },
  reset: {
    minHeight: 44,
    justifyContent: 'center',
    marginTop: 12,
    paddingHorizontal: 16,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  primary: {
    borderRadius: 13,
    paddingVertical: 14,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
