import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Icon } from '../../components';
import { NOVEL_ACCENT } from '../../theme/readerThemes';
import { copyTextToClipboard } from '../../utils/clipboard';
import { countCodePoints } from '../../utils/paginate';

export interface ExcerptDraft {
  chapterId: string;
  position: number;
  excerpt: string;
  note: string;
  originalNote: string;
  saved?: boolean;
  bookmarkId?: string;
  returnToList?: boolean;
}

export interface ExcerptSaveOverride {
  excerpt: string;
  position: number;
}

interface SelectionRange {
  start: number;
  end: number;
}

interface Props {
  draft: ExcerptDraft;
  chapterTitle: string;
  bottomInset: number;
  colors: {
    background: string;
    field: string;
    ink: string;
    sub: string;
    border: string;
  };
  onChangeNote: (note: string) => void;
  onClose: () => void;
  onSave: (override?: ExcerptSaveOverride) => void;
  onReturnToText?: () => void;
  onSearchText?: (query: string) => void;
}

/**
 * 长按多功能面板：支持拖拽光标自由选区、复制选中/整段、书内搜索，
 * 以及将选中片段保存为摘抄并附带笔记；打开已有摘抄时只读数据。
 */
export default function ReaderExcerptSheet({
  draft,
  chapterTitle,
  bottomInset,
  colors,
  onChangeNote,
  onClose,
  onSave,
  onReturnToText,
  onSearchText,
}: Props) {
  const [selection, setSelection] = React.useState<SelectionRange>({
    start: 0,
    end: 0,
  });
  const [forcedSelection, setForcedSelection] = React.useState<
    SelectionRange | undefined
  >(undefined);
  const [copiedNotice, setCopiedNotice] = React.useState(false);
  const copiedTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  React.useEffect(() => {
    setSelection({ start: 0, end: 0 });
    setForcedSelection(undefined);
    setCopiedNotice(false);
  }, [draft.chapterId, draft.position, draft.excerpt]);

  React.useEffect(
    () => () => {
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
    },
    [],
  );

  const selStart = Math.max(
    0,
    Math.min(selection.start, selection.end, draft.excerpt.length),
  );
  const selEnd = Math.max(
    selStart,
    Math.min(Math.max(selection.start, selection.end), draft.excerpt.length),
  );
  const hasCustomSelection = selEnd > selStart;
  const activeText = hasCustomSelection
    ? draft.excerpt.slice(selStart, selEnd)
    : draft.excerpt;
  const activeCharCount = countCodePoints(activeText);

  const handleSelectAll = () => {
    const full = { start: 0, end: draft.excerpt.length };
    setForcedSelection(full);
    setSelection(full);
  };

  const handleClearSelection = () => {
    const empty = { start: 0, end: 0 };
    setForcedSelection(empty);
    setSelection(empty);
  };

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(activeText);
    if (!ok) return;
    setCopiedNotice(true);
    if (copiedTimerRef.current) {
      clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = setTimeout(() => {
      setCopiedNotice(false);
      copiedTimerRef.current = null;
    }, 2000);
  };

  const handleSave = () => {
    if (!draft.bookmarkId && hasCustomSelection) {
      const selectedOffset = countCodePoints(draft.excerpt.slice(0, selStart));
      onSave({
        excerpt: activeText,
        position: draft.position + selectedOffset,
      });
      return;
    }
    onSave();
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="关闭摘抄面板"
        onPress={onClose}
        style={styles.overlay}
      />
      <KeyboardAvoidingView
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardLayer}
      >
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.background,
              paddingBottom: Math.max(bottomInset + 12, 24),
            },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.heading}>
              <Text style={[styles.title, { color: colors.ink }]}>
                {draft.saved ? '摘抄与笔记' : '长按正文操作'}
              </Text>
              <Text style={[styles.chapter, { color: colors.sub }]}>
                {chapterTitle}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭摘抄与笔记"
              onPress={onClose}
              style={styles.close}
            >
              <Icon name="close" size={22} color={colors.sub} />
            </Pressable>
          </View>

          <View style={styles.selectionBar}>
            <Text style={[styles.selectionHint, { color: colors.sub }]}>
              {hasCustomSelection
                ? `已选 ${activeCharCount} 字`
                : '长按或双击原文，拖拽光标选择指定文本'}
            </Text>
            <View style={styles.selectionActions}>
              {hasCustomSelection ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="重置文本选区"
                  onPress={handleClearSelection}
                  style={styles.selectionChip}
                >
                  <Text style={[styles.selectionChipText, { color: colors.sub }]}>
                    重置
                  </Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="全选当前段落"
                onPress={handleSelectAll}
                style={styles.selectionChip}
              >
                <Text
                  style={[styles.selectionChipText, { color: NOVEL_ACCENT }]}
                >
                  全选
                </Text>
              </Pressable>
            </View>
          </View>

          <View
            testID="excerpt-full-text"
            style={[styles.preview, { backgroundColor: colors.field }]}
          >
            <TextInput
              accessibilityLabel="长按或拖拽选择正文"
              editable={false}
              multiline
              scrollEnabled
              value={draft.excerpt}
              selection={forcedSelection}
              onSelectionChange={event => {
                const next = event.nativeEvent.selection;
                if (forcedSelection) {
                  setForcedSelection(undefined);
                }
                setSelection({ start: next.start, end: next.end });
              }}
              style={[styles.quote, { color: colors.ink }]}
            />
          </View>

          <View style={styles.toolRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="复制文本"
              onPress={() => {
                handleCopy().catch(() => {});
              }}
              style={[
                styles.toolButton,
                {
                  borderColor: copiedNotice ? NOVEL_ACCENT : colors.border,
                  backgroundColor: colors.field,
                },
              ]}
            >
              <Icon
                name={copiedNotice ? 'check' : 'content-copy'}
                size={15}
                color={copiedNotice ? NOVEL_ACCENT : colors.ink}
              />
              <Text
                style={[
                  styles.toolButtonText,
                  { color: copiedNotice ? NOVEL_ACCENT : colors.ink },
                ]}
              >
                {copiedNotice
                  ? '已复制'
                  : hasCustomSelection
                  ? `复制选中 (${activeCharCount})`
                  : '复制整段'}
              </Text>
            </Pressable>
            {onSearchText ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="书内搜索选中文本"
                onPress={() => {
                  const keyword = activeText.replace(/\s+/g, ' ').trim();
                  if (keyword) {
                    onSearchText(keyword.slice(0, 32));
                  }
                }}
                style={[
                  styles.toolButton,
                  { borderColor: colors.border, backgroundColor: colors.field },
                ]}
              >
                <Icon name="search" size={15} color={colors.ink} />
                <Text style={[styles.toolButtonText, { color: colors.ink }]}>
                  {hasCustomSelection ? '搜选中词句' : '书内搜索'}
                </Text>
              </Pressable>
            ) : null}
          </View>

          {draft.saved && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="返回摘抄原文"
              accessibilityState={{ disabled: !onReturnToText }}
              disabled={!onReturnToText}
              onPress={onReturnToText}
              style={styles.returnButton}
            >
              <Icon
                name="my-location"
                size={16}
                color={onReturnToText ? colors.ink : colors.sub}
              />
              <Text
                style={{
                  color: onReturnToText ? colors.ink : colors.sub,
                  fontSize: 12,
                  fontWeight: '600',
                }}
              >
                {onReturnToText ? '回到原文' : '原章节暂不可用，摘抄仍已保留'}
              </Text>
            </Pressable>
          )}
          <TextInput
            accessibilityLabel="摘抄笔记"
            value={draft.note}
            onChangeText={onChangeNote}
            multiline
            maxLength={Math.max(500, draft.originalNote.length)}
            placeholder="写下想法（可选）"
            placeholderTextColor={colors.sub}
            style={[
              styles.note,
              { color: colors.ink, borderColor: colors.border },
            ]}
          />
          <Text style={[styles.count, { color: colors.sub }]}>
            {draft.note.length} / {Math.max(500, draft.originalNote.length)}
          </Text>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="取消编辑摘抄"
              onPress={onClose}
              style={[styles.button, { borderColor: colors.border }]}
            >
              <Text style={{ color: colors.sub, fontSize: 13 }}>取消</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="保存摘抄笔记"
              onPress={handleSave}
              style={[
                styles.button,
                { backgroundColor: NOVEL_ACCENT, borderColor: NOVEL_ACCENT },
              ]}
            >
              <Text style={styles.saveText}>
                {!draft.bookmarkId && hasCustomSelection
                  ? '保存选中摘抄'
                  : '保存摘抄'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,.35)',
    zIndex: 7,
  },
  keyboardLayer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    zIndex: 8,
  },
  sheet: {
    maxHeight: '85%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  heading: { flex: 1, marginRight: 8 },
  title: { fontSize: 17, fontWeight: '600' },
  chapter: { fontSize: 11, lineHeight: 17, marginTop: 4 },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  selectionHint: { fontSize: 11.5 },
  selectionActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  selectionChip: { paddingVertical: 4, paddingHorizontal: 6 },
  selectionChipText: { fontSize: 12, fontWeight: '600' },
  preview: {
    maxHeight: 200,
    minHeight: 72,
    flexShrink: 1,
    borderRadius: 10,
    marginBottom: 10,
  },
  quote: {
    fontSize: 13.5,
    lineHeight: 21,
    paddingHorizontal: 13,
    paddingVertical: 11,
    textAlignVertical: 'top',
  },
  toolRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  toolButton: {
    flex: 1,
    height: 38,
    borderRadius: 9,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  toolButtonText: { fontSize: 12.5, fontWeight: '500' },
  returnButton: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 8,
  },
  note: {
    minHeight: 72,
    maxHeight: 130,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    lineHeight: 19,
    textAlignVertical: 'top',
  },
  count: { fontSize: 11, textAlign: 'right', marginTop: 6, marginBottom: 12 },
  actions: { flexDirection: 'row', gap: 10 },
  button: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { color: '#fff', fontSize: 13, fontWeight: '600' },
});
