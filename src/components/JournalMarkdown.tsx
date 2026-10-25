import React from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import {
  parseJournalInline,
  parseJournalMarkdown,
} from '../utils/journalMarkdown';

export function JournalMarkdown({ source }: { source: string }) {
  const { theme } = useTheme();
  const blocks = React.useMemo(() => parseJournalMarkdown(source), [source]);

  const inline = (value: string) =>
    parseJournalInline(value).map((part, index) => (
      <RNText
        key={index}
        style={
          part.kind === 'bold'
            ? styles.bold
            : part.kind === 'italic'
            ? styles.italic
            : part.kind === 'code'
            ? [styles.code, { backgroundColor: theme.colors.surface }]
            : undefined
        }
      >
        {part.text}
      </RNText>
    ));

  return (
    <View style={styles.container}>
      {blocks.map((block, index) => (
        <View
          key={index}
          style={[
            styles.block,
            block.kind === 'bullet' && styles.bulletRow,
            block.kind === 'heading' && styles.headingBlock,
            block.kind === 'quote' && [
              styles.quote,
              { borderLeftColor: theme.colors.accentDark },
            ],
          ]}
        >
          {block.kind === 'bullet' && (
            <RNText
              style={[styles.bulletMark, { color: theme.colors.accentDark }]}
            >
              •
            </RNText>
          )}
          <RNText
            selectable
            style={[
              styles.body,
              { color: theme.colors.text },
              block.kind === 'heading' && styles.heading,
              block.kind === 'quote' && { color: theme.colors.textSecondary },
            ]}
          >
            {inline(block.text)}
          </RNText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: 22 },
  block: { marginBottom: 14 },
  headingBlock: { marginTop: 10, marginBottom: 5 },
  body: { fontSize: 16, lineHeight: 28, flexShrink: 1 },
  heading: { fontSize: 19, lineHeight: 29, fontWeight: '700', marginTop: 6 },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  code: { fontFamily: 'monospace' },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 7,
  },
  bulletMark: { fontSize: 19, lineHeight: 28, marginRight: 11 },
  quote: { borderLeftWidth: 3, paddingLeft: 12 },
});
