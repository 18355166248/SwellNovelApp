import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSetAtom, useAtomValue } from 'jotai';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '../components';
import { JournalHeader } from '../components/JournalHeader';
import { useTheme } from '../theme/ThemeContext';
import { journalsAtom } from '../store/atoms';
import type { BookJournal } from '../store/types/journal';
import type { RootStackParamList } from '../types/navigation';
import { newJournalId } from '../utils/journals';
import { parseJournalImport } from '../utils/journalImport';

type Navigation = NativeStackNavigationProp<RootStackParamList>;

export default function JournalImportScreen() {
  const navigation = useNavigation<Navigation>();
  const { theme } = useTheme();
  const journals = useAtomValue(journalsAtom);
  const setJournals = useSetAtom(journalsAtom);
  const [input, setInput] = React.useState('');
  const [message, setMessage] = React.useState('');
  const parsed = React.useMemo(() => parseJournalImport(input), [input]);
  const known = new Set(
    journals.map(
      item => `${item.title.trim()}\u0000${(item.author ?? '').trim()}`,
    ),
  );
  const missing = parsed.filter(item => {
    const key = `${item.title}\u0000${item.author ?? ''}`;
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });

  const importRecords = () => {
    if (!parsed.length) {
      setMessage('未识别到记录。请粘贴三列表格或以 ## 书名 分段的 Markdown。');
      return;
    }
    const now = Date.now();
    // 导入只新增缺失档案；重复粘贴不会覆盖已编辑的私人感想。
    setJournals(previous => {
      const next = [...previous];
      for (const item of parsed) {
        if (
          next.some(
            existing =>
              existing.title.trim() === item.title &&
              (existing.author ?? '').trim() === (item.author ?? '').trim(),
          )
        )
          continue;
        const entry: BookJournal = {
          id: newJournalId(),
          title: item.title,
          author: item.author,
          linkedBookIds: [],
          state: item.state,
          review: item.review,
          notes: [],
          events: item.date
            ? [
                {
                  id: newJournalId(),
                  kind: item.state === 'abandoned' ? 'abandoned' : 'finished',
                  date: item.date,
                },
              ]
            : [],
          createdAt: now,
          updatedAt: now,
        };
        next.push(entry);
      }
      return next;
    });
    setMessage(
      `已导入 ${missing.length} 本，重复的 ${
        parsed.length - missing.length
      } 本已跳过。`,
    );
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <JournalHeader title="批量补录" onBack={() => navigation.goBack()} />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text color="textSecondary" style={styles.help}>
          粘贴以前的“书名 | 日期 | 感想”表格，或以“## 书名”分段的
          Markdown。有日期的记录默认标为已读完，写有“直接不看”等内容的标为已弃读；导入后可逐本修改状态并关联书架。
        </Text>
        <TextInput
          multiline
          value={input}
          onChangeText={value => {
            setInput(value);
            setMessage('');
          }}
          placeholder="在这里粘贴旧阅读记录"
          placeholderTextColor={theme.colors.textSecondary}
          accessibilityLabel="粘贴旧阅读记录"
          textAlignVertical="top"
          style={[
            styles.input,
            {
              backgroundColor: theme.colors.surface,
              color: theme.colors.text,
              borderColor: theme.colors.border,
            },
          ]}
        />
        {!!parsed.length && (
          <View style={styles.preview}>
            <Text style={{ fontWeight: '700' }}>
              识别 {parsed.length} 本，新增 {missing.length} 本
            </Text>
            {parsed.map((item, index) => (
              <Text
                key={`${item.title}:${index}`}
                color="textSecondary"
                style={styles.item}
              >
                {item.title}
                {item.author ? ` · ${item.author}` : ''} ·{' '}
                {item.date ?? '未填日期'}
              </Text>
            ))}
          </View>
        )}
        {!!message && <Text style={styles.message}>{message}</Text>}
        <Pressable
          accessibilityRole="button"
          onPress={importRecords}
          style={[styles.button, { backgroundColor: theme.colors.accentDark }]}
        >
          <Text style={{ color: '#fff', fontWeight: '700' }}>导入记录</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 44 },
  help: { lineHeight: 23, marginBottom: 18 },
  input: {
    minHeight: 230,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    lineHeight: 23,
  },
  preview: { marginTop: 20 },
  item: { marginTop: 9 },
  message: { marginTop: 16 },
  button: {
    marginTop: 24,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
  },
});
