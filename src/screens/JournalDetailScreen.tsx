import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useAtomValue, useSetAtom } from 'jotai';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BookCover, Icon, Text } from '../components';
import { JournalMarkdown } from '../components/JournalMarkdown';
import { JournalHeader } from '../components/JournalHeader';
import { useTheme } from '../theme/ThemeContext';
import { SERIF_FONT } from '../theme/fonts';
import type { RootStackParamList } from '../types/navigation';
import {
  activeBooksAtom,
  bookmarksAtom,
  journalsAtom,
  readingHistoryAtom,
  readingStatsAtom,
} from '../store/atoms';
import {
  journalEntries,
  journalDateLabel,
  journalStateLabel,
} from '../utils/journals';
import type { Book } from '../store/types/book';

type Navigation = NativeStackNavigationProp<RootStackParamList>;
type DetailRoute = RouteProp<RootStackParamList, 'JournalDetail'>;
type Section = 'review' | 'notes' | 'history';

export default function JournalDetailScreen() {
  const navigation = useNavigation<Navigation>();
  const route = useRoute<DetailRoute>();
  const { theme } = useTheme();
  const books = useAtomValue(activeBooksAtom);
  const bookmarks = useAtomValue(bookmarksAtom);
  const histories = useAtomValue(readingHistoryAtom);
  const stats = useAtomValue(readingStatsAtom);
  const journals = useAtomValue(journalsAtom);
  const setJournals = useSetAtom(journalsAtom);
  const [section, setSection] = React.useState<Section>('review');
  const [linkOpen, setLinkOpen] = React.useState(false);
  const [linkExistingOpen, setLinkExistingOpen] = React.useState(false);
  const entry = journalEntries(books, journals, stats).find(
    item => item.id === route.params.journalId,
  );
  const journal = entry?.journal;
  const book = entry?.book;
  const linkedBookIds = journal?.linkedBookIds ?? (book ? [book.id] : []);
  const activeExcerpts = linkedBookIds.flatMap(
    id => bookmarks[id]?.filter(item => !!item.excerpt || !!item.note) ?? [],
  );
  const archivedExcerpts = (journal?.archivedBookmarks ?? []).filter(
    item =>
      !activeExcerpts.some(
        active => active.id === item.id && active.bookId === item.bookId,
      ),
  );
  const excerpts = [...activeExcerpts, ...archivedExcerpts];
  const linkable = books.filter(
    candidate =>
      !linkedBookIds.includes(candidate.id) &&
      !journals.some(
        other =>
          other.id !== journal?.id &&
          other.linkedBookIds.includes(candidate.id),
      ),
  );
  const bookDays = linkedBookIds
    .flatMap(id => Object.entries(stats.secondsByBookAndDate?.[id] ?? {}))
    .reduce<Record<string, number>>((all, [day, seconds]) => {
      all[day] = (all[day] ?? 0) + seconds;
      return all;
    }, {});

  if (!entry) {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: theme.colors.background,
        }}
      >
        <Text>这条手记暂时找不到</Text>
        <Pressable onPress={() => navigation.navigate('JournalHome')}>
          <Text color="primary">返回阅读手记</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const edit = () =>
    navigation.navigate('JournalEdit', {
      journalId: entry.id,
      bookId: book?.id,
    });
  const writeNote = () =>
    navigation.navigate('JournalEdit', {
      journalId: entry.id,
      bookId: book?.id,
      noteId: 'new',
    });
  const addLink = (candidate: Book) => {
    if (!journal) return;
    // 只关联明确选中的书架版本，个人读后感不被书源元数据覆盖。
    setJournals(previous =>
      previous.map(item =>
        item.id === journal.id
          ? {
              ...item,
              linkedBookIds: [...item.linkedBookIds, candidate.id],
              updatedAt: Date.now(),
            }
          : item,
      ),
    );
    setLinkOpen(false);
  };
  const linkExisting = (targetId: string) => {
    if (!book || journal) return;
    // 从书架入口关联时只使用用户明确选择的档案，防止同名作品误合并。
    setJournals(previous =>
      previous.map(item =>
        item.id === targetId
          ? {
              ...item,
              linkedBookIds: [...new Set([...item.linkedBookIds, book.id])],
              updatedAt: Date.now(),
            }
          : item,
      ),
    );
    setLinkExistingOpen(false);
    navigation.replace('JournalDetail', { journalId: targetId });
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={{ flex: 1, backgroundColor: theme.colors.background }}
    >
      <JournalHeader
        title="阅读手记"
        onBack={() => navigation.goBack()}
        action={{
          label: '编辑',
          accessibilityLabel: '编辑这本书的手记',
          onPress: edit,
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.identity}>
          <BookCover
            id={entry.id}
            title={entry.title}
            uri={entry.cover}
            style={styles.cover}
          />
          <View style={{ flex: 1 }}>
            <Text
              style={[styles.title, { fontFamily: SERIF_FONT }]}
              numberOfLines={2}
            >
              {entry.title}
            </Text>
            {!!entry.author && (
              <Text color="textSecondary" style={styles.author}>
                {entry.author}
              </Text>
            )}
            <Text style={[styles.state, { color: theme.colors.accentDark }]}>
              {journalStateLabel(entry.state)} ·{' '}
              {journalDateLabel(entry.dates[0])}
            </Text>
            {!!book && (
              <Text color="textSecondary" style={styles.progress}>
                书架进度 {Math.round(book.progress)}%
              </Text>
            )}
          </View>
        </View>
        {!!book && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="继续阅读"
            onPress={() => navigation.navigate('Reader', { bookId: book.id })}
            style={[styles.outline, { borderColor: theme.colors.accentDark }]}
          >
            <Icon
              family="feather"
              name="book-open"
              size={18}
              color={theme.colors.accentDark}
            />
            <Text style={{ color: theme.colors.accentDark }}>继续阅读</Text>
          </Pressable>
        )}
        {!!journal && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关联书架"
            onPress={() => setLinkOpen(true)}
            style={styles.linkAction}
          >
            <Icon
              family="feather"
              name="link"
              size={17}
              color={theme.colors.accentDark}
            />
            <Text
              style={{ flex: 1, color: theme.colors.accentDark, marginLeft: 8 }}
            >
              关联书架
              {linkedBookIds.length
                ? ` · 已关联 ${linkedBookIds.length} 个版本`
                : ''}
            </Text>
          </Pressable>
        )}
        {!journal && !!book && journals.length > 0 && (
          <Pressable
            accessibilityRole="button"
            onPress={() => setLinkExistingOpen(true)}
            style={styles.linkAction}
          >
            <Icon
              family="feather"
              name="link"
              size={17}
              color={theme.colors.accentDark}
            />
            <Text
              style={{ flex: 1, color: theme.colors.accentDark, marginLeft: 8 }}
            >
              关联已有手记
            </Text>
          </Pressable>
        )}
        <View style={[styles.tabs, { borderBottomColor: theme.colors.border }]}>
          {(
            [
              ['review', '读后感'],
              ['notes', '随记与摘抄'],
              ['history', '阅读历程'],
            ] as const
          ).map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: section === value }}
              onPress={() => setSection(value)}
              style={[
                styles.tab,
                section === value && {
                  borderBottomColor: theme.colors.accentDark,
                },
              ]}
            >
              <Text
                style={{
                  color:
                    section === value
                      ? theme.colors.accentDark
                      : theme.colors.textSecondary,
                  fontSize: 14,
                }}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        {section === 'review' &&
          (journal?.review ? (
            <JournalMarkdown source={journal.review} />
          ) : (
            <Text color="textSecondary" style={styles.empty}>
              还没有读后感。可以写下整本书留给你的印象。
            </Text>
          ))}
        {section === 'notes' && (
          <View>
            {!journal?.notes.length && !excerpts.length && (
              <Text color="textSecondary" style={styles.empty}>
                阅读时可以随手记录，也能从正文摘抄。
              </Text>
            )}
            {journal?.notes.map(note => (
              <Pressable
                key={note.id}
                accessibilityRole="button"
                accessibilityLabel="编辑随记"
                onPress={() =>
                  navigation.navigate('JournalEdit', {
                    journalId: entry.id,
                    noteId: note.id,
                  })
                }
                style={[
                  styles.note,
                  { borderBottomColor: theme.colors.border },
                ]}
              >
                <JournalMarkdown source={note.body} />
                <Text color="textSecondary" style={styles.noteDate}>
                  {new Date(note.createdAt).toLocaleDateString()}
                </Text>
              </Pressable>
            ))}
            {excerpts.map(item => (
              <View
                key={`${item.bookId}:${item.id}`}
                style={[
                  styles.note,
                  { borderBottomColor: theme.colors.border },
                ]}
              >
                <Text style={{ color: theme.colors.accentDark, fontSize: 12 }}>
                  摘抄
                </Text>
                {!!item.excerpt && (
                  <Text style={styles.noteText}>{item.excerpt}</Text>
                )}
                {!!item.note && (
                  <Text color="textSecondary" style={styles.noteText}>
                    {item.note}
                  </Text>
                )}
                <Text color="textSecondary" style={styles.noteDate}>
                  {new Date(item.createdAt).toLocaleDateString()}
                </Text>
              </View>
            ))}
          </View>
        )}
        {section === 'history' && (
          <View>
            {journal?.events.map(event => (
              <Text key={event.id} style={styles.history}>
                {journalDateLabel(event.date)} ·{' '}
                {event.kind === 'finished'
                  ? '读完'
                  : event.kind === 'abandoned'
                  ? '弃读'
                  : '读过'}
              </Text>
            ))}
            {Object.entries(bookDays)
              .sort(([a], [b]) => b.localeCompare(a))
              .map(([day, seconds]) => (
                <Text key={day} style={styles.history}>
                  {journalDateLabel(day)} · 阅读{' '}
                  {Math.max(1, Math.round(seconds / 60))} 分钟
                </Text>
              ))}
            {!!book?.lastReadAt && (
              <Text color="textSecondary" style={styles.history}>
                最近读过 · {new Date(book.lastReadAt).toLocaleDateString()} ·{' '}
                {histories[book.id] ? '已保留续读位置' : '无续读位置'}
              </Text>
            )}
            {!book && !!journal?.archivedPosition && (
              <Text color="textSecondary" style={styles.history}>
                已保留删除前的续读位置
              </Text>
            )}
            {!journal?.events.length &&
              !Object.keys(bookDays).length &&
              !book?.lastReadAt && (
                <Text color="textSecondary" style={styles.empty}>
                  还没有可回看的阅读日期。
                </Text>
              )}
          </View>
        )}
      </ScrollView>
      <View style={[styles.footer, { borderTopColor: theme.colors.border }]}>
        <Pressable
          accessibilityRole="button"
          onPress={section === 'notes' ? writeNote : edit}
          style={[styles.primary, { backgroundColor: theme.colors.accentDark }]}
        >
          <Icon family="feather" name="edit-3" size={18} color="#fff" />
          <Text style={{ color: '#fff', fontWeight: '700' }}>
            {section === 'notes'
              ? '写一条随记'
              : journal?.review
              ? '编辑读后感'
              : '写读后感'}
          </Text>
        </Pressable>
      </View>
      <Modal
        visible={linkOpen}
        animationType="slide"
        onRequestClose={() => setLinkOpen(false)}
      >
        <SafeAreaView
          edges={['top', 'bottom', 'left', 'right']}
          style={{ flex: 1, backgroundColor: theme.colors.background }}
        >
          <JournalHeader title="关联书架" onBack={() => setLinkOpen(false)} />
          <Text
            color="textSecondary"
            style={{ paddingHorizontal: 22, lineHeight: 22 }}
          >
            请选择确实属于《{entry.title}》的书。相似书名不会自动合并。
          </Text>
          <ScrollView contentContainerStyle={{ padding: 20 }}>
            {linkable.length ? (
              linkable.map(candidate => (
                <Pressable
                  key={candidate.id}
                  accessibilityRole="button"
                  onPress={() => addLink(candidate)}
                  style={[
                    styles.candidate,
                    { borderBottomColor: theme.colors.border },
                  ]}
                >
                  <Text style={{ fontWeight: '600' }}>{candidate.title}</Text>
                  <Text color="textSecondary" style={{ fontSize: 12 }}>
                    {candidate.author} · 已读 {Math.round(candidate.progress)}%
                  </Text>
                </Pressable>
              ))
            ) : (
              <Text color="textSecondary">没有可关联的书架条目。</Text>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
      <Modal
        visible={linkExistingOpen}
        animationType="slide"
        onRequestClose={() => setLinkExistingOpen(false)}
      >
        <SafeAreaView
          style={{ flex: 1, backgroundColor: theme.colors.background }}
        >
          <JournalHeader
            title="关联已有手记"
            onBack={() => setLinkExistingOpen(false)}
          />
          <Text color="textSecondary" style={{ paddingHorizontal: 22 }}>
            选择与书架中的《{entry.title}》确实是同一部作品的手记。
          </Text>
          <ScrollView contentContainerStyle={{ padding: 20 }}>
            {journals.map(candidate => (
              <Pressable
                key={candidate.id}
                accessibilityRole="button"
                onPress={() => linkExisting(candidate.id)}
                style={[
                  styles.candidate,
                  { borderBottomColor: theme.colors.border },
                ]}
              >
                <Text style={{ fontWeight: '600' }}>{candidate.title}</Text>
                {!!candidate.author && (
                  <Text color="textSecondary">{candidate.author}</Text>
                )}
              </Pressable>
            ))}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 22, paddingBottom: 40 },
  identity: { flexDirection: 'row', alignItems: 'center', marginTop: 20 },
  cover: { width: 91, height: 121, marginRight: 18, borderRadius: 7 },
  title: { fontSize: 24, fontWeight: '700', lineHeight: 31 },
  author: { marginTop: 6, fontSize: 13 },
  state: { marginTop: 11, fontSize: 13 },
  progress: { marginTop: 5, fontSize: 12 },
  outline: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 18,
  },
  linkAction: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
  },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, marginTop: 17 },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  empty: { marginTop: 30, lineHeight: 24 },
  note: { paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  noteText: { fontSize: 15, lineHeight: 24, marginTop: 4 },
  noteDate: { fontSize: 12, marginTop: 8 },
  history: { marginTop: 18, fontSize: 14 },
  footer: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  primary: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  candidate: {
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
