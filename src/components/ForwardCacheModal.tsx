import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { FORWARD_CACHE_PRESETS } from '../utils/chapterPrefetch';
import { Text } from './Text';

export interface ForwardCacheModalColors {
  background: string;
  ink: string;
  secondary: string;
  border: string;
  subtle: string;
  accent: string;
}

interface ForwardCacheModalProps {
  visible: boolean;
  chapterTitle?: string;
  chapterIndex: number;
  totalChapters: number;
  colors?: ForwardCacheModalColors;
  onSelect: (maxChapters?: number) => void;
  onClose: () => void;
}

export function ForwardCacheModal({
  visible,
  chapterTitle,
  chapterIndex,
  totalChapters,
  colors,
  onSelect,
  onClose,
}: ForwardCacheModalProps) {
  const { theme } = useTheme();
  const palette: ForwardCacheModalColors = colors ?? {
    background: theme.colors.surface,
    ink: theme.colors.text,
    secondary: theme.colors.textSecondary,
    border: theme.colors.border,
    subtle: theme.colors.background,
    accent: theme.colors.accent,
  };

  const safeIndex = Math.max(0, Math.min(chapterIndex, Math.max(0, totalChapters - 1)));
  const remainingCount = Math.max(0, totalChapters - safeIndex);
  const presets = FORWARD_CACHE_PRESETS.filter(count => remainingCount > count);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭缓存选项"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: palette.background,
              borderColor: palette.border,
            },
          ]}
        >
          <Text style={[styles.title, { color: palette.ink }]}>
            从当前位置往后缓存
          </Text>
          <Text
            numberOfLines={2}
            style={[styles.subtitle, { color: palette.secondary }]}
          >
            {chapterTitle
              ? `从「${chapterTitle}」（第 ${safeIndex + 1} 章）起，共剩余 ${remainingCount} 章`
              : `从第 ${safeIndex + 1} 章起，共剩余 ${remainingCount} 章`}
          </Text>

          <View style={styles.options}>
            {presets.map(count => (
              <Pressable
                key={count}
                accessibilityRole="button"
                accessibilityLabel={`往后缓存 ${count} 章`}
                onPress={() => onSelect(count)}
                style={[
                  styles.optionBtn,
                  {
                    backgroundColor: palette.subtle,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text style={[styles.optionText, { color: palette.ink }]}>
                  往后 {count} 章
                </Text>
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`缓存全部剩余 ${remainingCount} 章`}
              onPress={() => onSelect(undefined)}
              style={[
                styles.optionBtn,
                {
                  backgroundColor: palette.subtle,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text style={[styles.optionText, { color: palette.accent }]}>
                全部剩余（{remainingCount} 章）
              </Text>
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="取消往后缓存"
            onPress={onClose}
            style={[styles.cancelBtn, { borderColor: palette.border }]}
          >
            <Text style={[styles.cancelText, { color: palette.secondary }]}>
              取消
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  dialog: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
  options: {
    marginTop: 14,
    gap: 8,
  },
  optionBtn: {
    minHeight: 44,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  optionText: {
    fontSize: 14,
    fontWeight: '600',
  },
  cancelBtn: {
    marginTop: 10,
    minHeight: 42,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 14,
  },
});
