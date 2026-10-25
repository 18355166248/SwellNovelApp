import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useAtomValue, useSetAtom } from 'jotai';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, Text } from '../components';
import { JournalHeader } from '../components/JournalHeader';
import { useTheme } from '../theme/ThemeContext';
import type { RootStackParamList } from '../types/navigation';
import { activeBooksAtom, journalsAtom } from '../store/atoms';
import type { BookJournal, JournalReadingState } from '../store/types/journal';
import { JOURNAL_STATES } from '../store/types/journal';
import { cleanJournalDate, newJournalId } from '../utils/journals';
import { confirmAction } from '../utils/confirm';

type Navigation = NativeStackNavigationProp<RootStackParamList>;
type EditorRoute = RouteProp<RootStackParamList, 'JournalEdit'>;

export default function JournalEditScreen() {
  const navigation = useNavigation<Navigation>();
  const route = useRoute<EditorRoute>();
  const { theme } = useTheme();
  const books = useAtomValue(activeBooksAtom);
  const journals = useAtomValue(journalsAtom);
  const setJournals = useSetAtom(journalsAtom);
  const book = books.find(item => item.id === route.params?.bookId);
  const journal =
    journals.find(item => item.id === route.params?.journalId) ??
    journals.find(item => item.linkedBookIds.includes(book?.id ?? ''));
  const editingNote = !!route.params?.noteId;
  const note = journal?.notes.find(item => item.id === route.params?.noteId);
  const [title, setTitle] = React.useState(journal?.title ?? book?.title ?? '');
  const [author, setAuthor] = React.useState(
    journal?.author ?? (book?.author === '本地导入' ? '' : book?.author) ?? '',
  );
  const [state, setState] = React.useState<JournalReadingState>(
    journal?.state ?? 'unmarked',
  );
  const [date, setDate] = React.useState(journal?.events[0]?.date ?? '');
  const [body, setBody] = React.useState(
    editingNote ? note?.body ?? '' : journal?.review ?? '',
  );
  const [error, setError] = React.useState('');
  const savedRef = React.useRef(false);
  const initialRef = React.useRef(
    JSON.stringify({ title, author, state, date, body }),
  );
  const dirty =
    initialRef.current !== JSON.stringify({ title, author, state, date, body });

  React.useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', event => {
      if (savedRef.current || !dirty) return;
      event.preventDefault();
      // 长评和随记在关闭时统一保护，避免误滑返回丢掉多段文字。
      confirmAction(
        '放弃未保存的修改？',
        '这些内容还没有保存。',
        () => {
          savedRef.current = true;
          navigation.dispatch(event.data.action);
        },
        '放弃修改',
      );
    });
    return unsubscribe;
  }, [dirty, navigation]);

  const save = () => {
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    if (!editingNote && !trimmedTitle) {
      setError('请填写书名');
      return;
    }
    if (editingNote && !trimmedBody) {
      setError('请填写随记内容');
      return;
    }
    const parsedDate = date.trim() ? cleanJournalDate(date) : undefined;
    if (!editingNote && date.trim() && !parsedDate) {
      setError('日期请写为 YYYY-MM-DD，例如 2024-11-08');
      return;
    }
    if (
      !journal &&
      !editingNote &&
      journals.some(
        item =>
          item.title.trim() === trimmedTitle &&
          (item.author ?? '').trim() === author.trim(),
      )
    ) {
      setError('已有同名手记，请打开已有记录继续编辑或关联书架');
      return;
    }
    const now = Date.now();
    const id = journal?.id ?? newJournalId();
    const current: BookJournal = journal ?? {
      id,
      title: trimmedTitle,
      author: author.trim() || undefined,
      linkedBookIds: book ? [book.id] : [],
      state,
      review: '',
      notes: [],
      events: [],
      createdAt: now,
      updatedAt: now,
    };
    let next: BookJournal;
    if (editingNote) {
      next = {
        ...current,
        notes: note
          ? current.notes.map(item =>
              item.id === note.id
                ? { ...item, body: trimmedBody, updatedAt: now }
                : item,
            )
          : [
              ...current.notes,
              {
                id: newJournalId(),
                body: trimmedBody,
                createdAt: now,
                updatedAt: now,
              },
            ],
        updatedAt: now,
      };
    } else {
      // 手动阅读日期是独立事件；编辑原日期时修正同一事件，不因重存而重复计数。
      const eventKind =
        state === 'finished' || state === 'abandoned' ? state : 'read';
      let events = current.events;
      if (parsedDate) {
        const existing = current.events.find(item => item.kind === eventKind);
        events = existing
          ? current.events.map(item =>
              item.id === existing.id ? { ...item, date: parsedDate } : item,
            )
          : [
              { id: newJournalId(), kind: eventKind, date: parsedDate },
              ...current.events,
            ];
      } else if (journal && !date.trim()) {
        events = current.events.filter(item => item.kind !== eventKind);
      }
      next = {
        ...current,
        title: trimmedTitle,
        author: author.trim() || undefined,
        state,
        review: trimmedBody,
        events,
        updatedAt: now,
      };
    }
    setJournals(previous =>
      journal
        ? previous.map(item => (item.id === journal.id ? next : item))
        : [...previous, next],
    );
    savedRef.current = true;
    if (journal) navigation.goBack();
    else if (route.params?.journalId?.startsWith('book:')) {
      const routes = navigation.getState().routes;
      if (routes[routes.length - 2]?.name === 'JournalDetail') {
        navigation.pop(2);
        navigation.navigate('JournalDetail', { journalId: id });
      } else {
        navigation.replace('JournalDetail', { journalId: id });
      }
    } else navigation.replace('JournalDetail', { journalId: id });
  };

  const deleteNote = () => {
    if (!journal || !note) return;
    confirmAction('删除这条随记？', '删除后将无法从手记中找回。', () => {
      setJournals(previous =>
        previous.map(item =>
          item.id === journal.id
            ? {
                ...item,
                notes: item.notes.filter(value => value.id !== note.id),
                updatedAt: Date.now(),
              }
            : item,
        ),
      );
      savedRef.current = true;
      navigation.goBack();
    });
  };

  const fieldStyle = [
    styles.input,
    { backgroundColor: theme.colors.surface, color: theme.colors.text },
  ];

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={{ flex: 1, backgroundColor: theme.colors.background }}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <JournalHeader
          title={
            editingNote
              ? note
                ? '编辑随记'
                : '写随记'
              : journal
              ? '编辑手记'
              : '补录一本书'
          }
          onBack={() => navigation.goBack()}
        />
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {!editingNote && (
            <>
              <Text style={styles.label}>书名</Text>
              <TextInput
                accessibilityLabel="书名"
                value={title}
                onChangeText={setTitle}
                placeholder="输入小说名称"
                placeholderTextColor={theme.colors.textSecondary}
                style={fieldStyle}
              />
              <Text style={styles.label}>作者（选填）</Text>
              <TextInput
                accessibilityLabel="作者"
                value={author}
                onChangeText={setAuthor}
                placeholder="可留空"
                placeholderTextColor={theme.colors.textSecondary}
                style={fieldStyle}
              />
              <Text style={styles.label}>阅读状态</Text>
              <View style={styles.states}>
                {JOURNAL_STATES.map(option => (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: state === option.value }}
                    onPress={() => setState(option.value)}
                    style={[
                      styles.state,
                      {
                        backgroundColor:
                          state === option.value
                            ? theme.colors.accentDark
                            : theme.colors.surface,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color:
                          state === option.value ? '#fff' : theme.colors.text,
                        fontSize: 13,
                      }}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.label}>阅读日期（选填）</Text>
              <TextInput
                accessibilityLabel="阅读日期"
                value={date}
                onChangeText={setDate}
                placeholder="YYYY-MM-DD；旧书不清楚可留空"
                placeholderTextColor={theme.colors.textSecondary}
                style={fieldStyle}
              />
              <Text color="textSecondary" style={styles.help}>
                补录旧书不会增加 App 内阅读时长；写感想也不会改变书架进度。
              </Text>
              <Text style={styles.label}>读后感（选填）</Text>
            </>
          )}
          {editingNote && <Text style={styles.label}>这次想到什么</Text>}
          <TextInput
            accessibilityLabel={editingNote ? '随记内容' : '读后感内容'}
            value={body}
            onChangeText={setBody}
            multiline
            textAlignVertical="top"
            placeholder={
              editingNote ? '写下此刻的想法…' : '整本书留给你的印象…'
            }
            placeholderTextColor={theme.colors.textSecondary}
            style={[fieldStyle, styles.body]}
          />
          {!!note && (
            <Pressable
              accessibilityRole="button"
              onPress={deleteNote}
              style={styles.delete}
            >
              <Text color="error">删除这条随记</Text>
            </Pressable>
          )}
        </ScrollView>
        <View style={[styles.footer, { borderTopColor: theme.colors.border }]}>
          {!!error && (
            // 校验提示跟随固定保存栏，长篇正文滚动到任何位置都能看见失败原因。
            <View accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Text color="error" style={styles.error}>
                {error}
              </Text>
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="保存手记"
            onPress={save}
            style={[styles.save, { backgroundColor: theme.colors.accentDark }]}
          >
            <Icon family="feather" name="check" size={20} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>
              保存
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 22, paddingBottom: 32 },
  label: { marginTop: 18, marginBottom: 8, fontWeight: '600', fontSize: 14 },
  input: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 11,
    fontSize: 15,
  },
  states: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  state: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 9 },
  help: { fontSize: 12, lineHeight: 18, marginTop: 12 },
  body: { minHeight: 230, lineHeight: 25, paddingTop: 13 },
  error: { marginBottom: 10, fontSize: 13 },
  delete: { marginTop: 25, paddingVertical: 12 },
  footer: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  save: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
});
