import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from './Icon';
import { Text } from './Text';
import { useTheme } from '../theme/ThemeContext';
import { SERIF_FONT } from '../theme/fonts';

type Props = {
  title: string;
  subtitle?: string;
  onBack: () => void;
  action?: { label: string; accessibilityLabel: string; onPress: () => void };
};

export function JournalHeader({ title, subtitle, onBack, action }: Props) {
  const { theme } = useTheme();
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="返回"
        onPress={onBack}
        style={styles.back}
      >
        <Icon family="feather" name="arrow-left" size={22} />
      </Pressable>
      <View style={styles.copy}>
        <Text
          style={[
            styles.title,
            !!subtitle && [styles.largeTitle, { fontFamily: SERIF_FONT }],
          ]}
        >
          {title}
        </Text>
        {!!subtitle && (
          <Text color="textSecondary" style={styles.subtitle}>
            {subtitle}
          </Text>
        )}
      </View>
      {!!action && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action.accessibilityLabel}
          onPress={action.onPress}
          style={styles.action}
        >
          <Text style={{ color: theme.colors.accentDark, fontWeight: '600' }}>
            {action.label}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  back: {
    width: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 标题独占剩余宽度并允许增高，操作按钮不会挤压或裁切标题文字。
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 20, lineHeight: 28, fontWeight: '700' },
  largeTitle: { fontSize: 27, lineHeight: 38 },
  subtitle: { fontSize: 13, lineHeight: 20, marginTop: 3 },
  action: {
    minWidth: 48,
    minHeight: 44,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
