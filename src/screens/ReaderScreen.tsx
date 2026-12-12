import { createReaderNativeTapTracker } from '../utils/readerNativeTap';
import ReadingRecordsList from '../components/ReadingRecordsList';
import ReaderExcerptSheet, { ExcerptDraft } from './reader/ReaderExcerptSheet';
import { confirmAction } from '../utils/confirm';
import { displayReadingRecords } from '../utils/readingRecords';
import { usePreserveReadingPosition } from '../store/hooks/useOpenChapter';
import { useScreenTaskSignal } from '../store/hooks/useScreenTaskSignal';
import { forwardAbort, isAbortError } from '../utils/abort';
import React from 'react';
import { useAtomValue } from 'jotai';
import { journalsAtom } from '../store/atoms';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  ActivityIndicator,
  Pressable,
  TextInput,
  Platform,
  Animated,
  Easing,
  BackHandler,
  Alert,
  Image,
  useWindowDimensions,
  InteractionManager,
  AppState,
} from 'react-native';
import {
  useNavigation,
  useRoute,
  useIsFocused,
  RouteProp,
} from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Brightness from '../native/Brightness';
import * as Orientation from '../native/Orientation';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../types/navigation';
import { Icon } from '../components';
import { ForwardCacheModal } from '../components/ForwardCacheModal';
import { getSourceById, resolveSource } from '../services/source/registry';
import {
  useAllBooks,
  useSelectBook,
  useBookChapters,
  useCurrentChapterIndex,
  useCurrentChapterContent,
  useOpenChapter,
  useUpdateReadingProgress,
  useCurrentBookHistory,
  useReaderSettings,
  useReaderDisplay,
  useSetReaderTheme,
  useSetReaderBackgroundOpacity,
  useAdjustFontSize,
  useSetLineHeightIndex,
  useSetReaderFont,
  useSetPageMode,
  useSetBrightness,
  useToggleToolbar,
  useSetToolbarVisible,
  useReaderState,
  useBookmarks,
  useToggleBookmark,
  useSaveExcerpt,
  useUpdateExcerptNote,
  useRemoveBookmark,
  useEnsureChapterContent,
  useLoadNextChapterPage,
  useCacheWholeBook,
  useAddReadingTime,
} from '../store';
import {
  DRAWER_WIDTH,
  FONT_SIZES,
  NOVEL_ACCENT,
  NOVEL_GOLD,
  READER_THEMES,
  ReaderThemeKey,
  getReaderChrome,
  isReaderNightTheme,
} from '../theme/readerThemes';
import {
  getReaderArtworkOpacity,
  READER_BACKGROUND_ARTWORK,
  READER_BACKGROUND_DECORATION,
} from '../theme/readerBackgroundAssets';
import type { Chapter } from '../store/types/book';
import { isBadChapterTitle } from '../services/source/contentGuards';
import { isOnlineChapterCacheUsable } from '../services/source/contentQuality';
import { SERIF_FONT } from '../theme/fonts';
import { useReaderFontFamily } from '../services/fonts/useReaderFontFamily';
import { FONTS, getFontDef } from '../theme/fontCatalog';
import {
  ensureFont,
  fontFamilyFor,
  isAnyFontLoading,
  isFontReady,
  isFontLoading,
} from '../services/fonts/fontManager';
import {
  breakLines,
  breakLinesCooperatively,
  buildPages,
  calculatePageHeightCorrection,
  countCodePoints,
  getNativePageEndOffset,
  type NativeReaderLine,
  findPageByOffset,
  ReaderLine,
  ReaderPageData,
} from '../utils/paginate';
import { getCharWidthMeasurer } from '../utils/charWidth';
import { estimateReaderHeadingHeight } from '../utils/readerHeading';
import { animateReaderPage } from '../utils/readerPageAnimation';
import { getReaderKeyTurn } from '../utils/readerKeyboard';
import { useWebReaderGestures } from './reader/useWebReaderGestures';
import { startReadingSession } from '../utils/readingSession';
import {
  formatReaderChapterLabel,
  formatReaderClock,
} from '../utils/readerChrome';
import { createLatestRequestTracker } from '../utils/latestRequest';
import { devInfo } from '../utils/devLog';
import {
  readingPositionToScrollOffset,
  scrollOffsetToReadingPosition,
} from '../utils/readerProgress';
import { calculateReadingProgress } from '../utils/readingProgressPercent';
import {
  buildReaderLineCacheKey,
  buildReaderScrollMeasurementKey,
  fingerprintReaderContent,
} from '../utils/readerScrollMeasurement';
import {
  canHandleBoundaryTurnGesture,
  ChapterNavigationIntent,
  getChapterLanding,
  getChapterLandingPage,
  getBoundaryTurn,
  isChapterSwitchInFlight,
  isStaleScrollSync,
} from '../utils/readerScrollGuard';
import {
  resolveChapterSearchIndex,
  searchChapterText,
} from '../utils/chapterSearch';
import { getForwardPrefetchIndices } from '../utils/chapterPrefetch';
import { useReaderGuards } from './reader/useReaderGuards';
import { useWebDavAutoBackup } from '../services/webdav/useWebDavAutoBackup';
import {
  paragraphsFromContent,
  resolveExcerptDraft,
  resolveExcerptRange,
} from '../utils/readerExcerpt';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;
type ReaderRoute = RouteProp<RootStackParamList, 'Reader'>;
type DrawerChapterItem = { c: Chapter; idx: number };

function hasUsableChapterContent(
  chapter: Chapter | undefined,
  sourceName?: string,
): boolean {
  return isOnlineChapterCacheUsable(chapter, sourceName);
}

function displayChapterTitle(chapter: Chapter, index: number): string {
  const fallback = `第${index + 1}章`;
  const title = chapter.title.replace(/\s+/g, ' ').trim();
  const suffix = title
    .replace(/^第\s*(?:\d+|[零一二三四五六七八九十百千两万]+)\s*章\s*/, '')
    .trim();
  if (isBadChapterTitle(title) || isBadChapterTitle(suffix)) {
    return fallback;
  }
  return title || fallback;
}

const LINE_LABELS = ['紧凑', '适中', '宽松'];
const SOLID_THEME_ORDER: ReaderThemeKey[] = ['paper', 'gray', 'green', 'night'];
const SCENIC_THEME_ORDER: ReaderThemeKey[] = [
  'cosmos',
  'lake',
  'bamboo',
  'sunset',
];
/** 一级设置只保留高频且差异明显的四种背景，其余主题继续在完整背景面板中选择。 */
const QUICK_THEME_ORDER: ReaderThemeKey[] = [
  'paper',
  'green',
  'cosmos',
  'bamboo',
];
// 左右各 30% 用于翻页，中间 40% 呼出阅读工具栏；适当放宽中心区，降低单手点击误翻页率。
const PAGE_TURN_EDGE_RATIO = 0.3;
const BACKGROUND_INTENSITY_PRESETS = [
  { label: '淡', value: 0.3 },
  { label: '适中', value: 0.5 },
  { label: '清晰', value: 0.75 },
  { label: '原图', value: 1 },
] as const;

function closestBackgroundIntensity(value: number): number {
  let closest: number = BACKGROUND_INTENSITY_PRESETS[0].value;
  for (const preset of BACKGROUND_INTENSITY_PRESETS) {
    if (Math.abs(preset.value - value) < Math.abs(closest - value)) {
      closest = preset.value;
    }
  }
  return closest;
}
/**
 * 正文左右固定留白。字号和字体只改变排版测量，不参与边距计算，避免切换设置后
 * 阅读列左右跳动；28pt 延续大字号（36）下已经确认过的视觉间距。
 */
const PAGE_HORIZONTAL_PADDING = 28;
const PAGE_TOP_PADDING = 36;
const READER_PROGRESS_LINE_HEIGHT = 14;
const READER_PROGRESS_GAP = 8;
/** 阅读列最大宽度（含左右内边距）：宽屏下超出则居中留白，避免一行几十字难读。 */
const READER_MAX_CONTENT = 680;
/** 章节边界越界回弹翻章的位移阈值 */
// 单章列表只在边界回弹时识别跨章，阈值过大会让用户需要反复用力拖动。
const CHAPTER_TURN_THRESHOLD = 18;
// 快速甩动可能在越界位移达到阈值前就结束，用松手速度及时确认跨章意图。
const CHAPTER_TURN_VELOCITY_THRESHOLD = 0.18;
// 先给 React 一次提交和原生一帧绘制机会，确保分页计算开始前 Loading 已可见。
const CHAPTER_SWITCH_COMMIT_DELAY = 32;
const DRAWER_CHAPTER_ROW_HEIGHT = 46;

// react-native-web 透传 CSS scroll-snap，横向列表在 web 获得整页吸附。
const WEB_SNAP_CONTAINER =
  Platform.OS === 'web'
    ? ({
        overscrollBehaviorX: 'contain',
        scrollSnapType: 'x mandatory',
        WebkitOverflowScrolling: 'touch',
      } as any)
    : null;
const WEB_SNAP_ITEM =
  Platform.OS === 'web'
    ? ({ scrollSnapAlign: 'start', scrollSnapStop: 'normal' } as any)
    : null;

function findReaderPageScrollNode(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const root = document.querySelector(
    '[data-testid="reader-page-list"]',
  ) as HTMLElement | null;
  if (!root) return null;

  const candidates = [
    root,
    ...Array.from(root.querySelectorAll<HTMLElement>('*')),
  ];
  return (
    candidates.find(
      node =>
        node.clientWidth > 0 &&
        node.scrollWidth > node.clientWidth &&
        ['auto', 'scroll'].includes(getComputedStyle(node).overflowX),
    ) ?? null
  );
}

// 当前章与相邻章节统一使用跨端字符宽度表断行。不要再挂载包含整章正文的隐藏
// Text 做 onTextLayout：它会在首屏出现后继续占用原生布局与 JS 线程数秒。
const estimatedLinesCache = new Map<string, ReaderLine[]>();
const READER_LINES_CACHE_LIMIT = 48;
type ParsedChapterContent = {
  content: string;
  paragraphs: string[];
  textLength: number;
};
// 来回切章时分页虽已缓存，但重新 split 正文并逐字符统计 Unicode 长度仍会阻塞
// 超长章节。按章节保留最近解析结果，让返回相邻章节只做 O(1) 命中检查。
const parsedChapterCache = new Map<string, ParsedChapterContent>();
const PARSED_CHAPTER_CACHE_LIMIT = 24;
// 完整分页结果也要缓存。只缓存断行仍会在章节边界同步遍历所有行重新组页，
// 大字号章节会占住 JS 线程，直接表现为手势结束时掉帧。
const readerPagesCache = new Map<string, ReaderPageData[]>();
const READER_PAGES_CACHE_LIMIT = 64;

const yieldToReaderInteraction = () =>
  new Promise<void>(resolve => setTimeout(resolve, 0));

function getParsedChapterContent(
  chapterId: string,
  content: string,
): ParsedChapterContent {
  const cached = parsedChapterCache.get(chapterId);
  if (cached?.content === content) {
    parsedChapterCache.delete(chapterId);
    parsedChapterCache.set(chapterId, cached);
    return cached;
  }

  const startedAt = Date.now();
  const paragraphs = paragraphsFromContent(content);
  const parsed = {
    content,
    paragraphs,
    textLength: paragraphs.reduce(
      (sum, paragraph) => sum + countCodePoints(paragraph),
      0,
    ),
  };
  if (
    !parsedChapterCache.has(chapterId) &&
    parsedChapterCache.size >= PARSED_CHAPTER_CACHE_LIMIT
  ) {
    const oldest = parsedChapterCache.keys().next().value;
    if (oldest != null) parsedChapterCache.delete(oldest);
  }
  parsedChapterCache.set(chapterId, parsed);
  devInfo('[ReaderPerf] chapter parse', {
    chapterId,
    textLength: parsed.textLength,
    paragraphs: paragraphs.length,
    ms: Date.now() - startedAt,
  });
  return parsed;
}

function cacheReaderLines(
  cache: Map<string, ReaderLine[]>,
  key: string,
  lines: ReaderLine[],
) {
  if (cache.size >= READER_LINES_CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest != null) cache.delete(oldest);
  }
  cache.set(key, lines);
}

function readerPagesCacheKey({
  lineCacheKey,
  lineHeight,
  paraGap,
  bodyHeight,
  firstBodyHeight,
}: {
  lineCacheKey: string;
  lineHeight: number;
  paraGap: number;
  bodyHeight: number;
  firstBodyHeight: number;
}): string {
  return `${lineCacheKey}|${lineHeight}|${paraGap}|${bodyHeight}|${firstBodyHeight}`;
}

function cacheReaderPages(key: string, pages: ReaderPageData[]) {
  if (readerPagesCache.has(key)) readerPagesCache.delete(key);
  if (readerPagesCache.size >= READER_PAGES_CACHE_LIMIT) {
    const oldest = readerPagesCache.keys().next().value;
    if (oldest != null) readerPagesCache.delete(oldest);
  }
  readerPagesCache.set(key, pages);
}

// 浮层进出场过渡：open 关闭后先播完退场动画再卸载，避免直接闪现/闪没。
function useOverlayTransition(open: boolean, duration = 220) {
  const [mounted, setMounted] = React.useState(open);
  const value = React.useRef(new Animated.Value(open ? 1 : 0)).current;
  React.useEffect(() => {
    if (open) {
      setMounted(true);
      Animated.timing(value, {
        toValue: 1,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    } else {
      Animated.timing(value, {
        toValue: 0,
        duration,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [open, duration, value]);
  return { mounted, value };
}

const SCROLL_PARAGRAPH_GROUP_SIZE = 6;

type ScrollParagraphEntry = {
  index: number;
  text: string;
  position: number;
  length: number;
};

type ScrollParagraphGroup = {
  key: string;
  items: ScrollParagraphEntry[];
};

const ScrollParagraphGroupRow = React.memo(function ScrollParagraphGroupRow({
  group,
  bodyFont,
  fontSize,
  lineHeight,
  paraGap,
  textColor,
  isExcerptRange,
  onToggleToolbar,
  onTextPress,
  onExcerptLongPress,
}: {
  group: ScrollParagraphGroup;
  bodyFont: string | undefined;
  fontSize: number;
  lineHeight: number;
  paraGap: number;
  textColor: string;
  isExcerptRange: (start: number, end: number) => boolean;
  onToggleToolbar: () => void;
  onTextPress: (event: any) => void;
  onExcerptLongPress: (paragraph: string, position: number) => void;
}) {
  return (
    <Pressable onPress={onToggleToolbar}>
      {group.items.map(entry => {
        const highlighted = isExcerptRange(
          entry.position,
          entry.position + entry.length,
        );
        return (
          <Text
            key={entry.index}
            suppressHighlighting
            onPress={onTextPress}
            onLongPress={event => {
              event.stopPropagation();
              onExcerptLongPress(entry.text, entry.position);
            }}
            style={{
              fontFamily: bodyFont,
              fontSize,
              lineHeight,
              marginBottom: paraGap,
              color: textColor,
              textAlign: 'justify',
              backgroundColor: highlighted
                ? 'rgba(202,154,70,.18)'
                : 'transparent',
            }}
          >
            {'　　' + entry.text}
          </Text>
        );
      })}
    </Pressable>
  );
});

const ReaderBrightnessSlider = React.memo(function ReaderBrightnessSlider({
  initialLevel,
  trackBgColor,
  onCommit,
}: {
  initialLevel: number;
  trackBgColor: string;
  onCommit: (value: number) => void;
}) {
  const [localLevel, setLocalLevel] = React.useState(initialLevel);
  const latestLevelRef = React.useRef(initialLevel);
  const trackWRef = React.useRef(0);

  React.useEffect(() => {
    latestLevelRef.current = initialLevel;
    setLocalLevel(initialLevel);
  }, [initialLevel]);

  const previewBrightness = React.useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    latestLevelRef.current = clamped;
    setLocalLevel(clamped);
    Brightness.setBrightness(clamped);
    return clamped;
  }, []);

  const pct = Math.round(localLevel * 100);

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="阅读亮度"
      accessibilityValue={{
        min: 0,
        max: 100,
        now: pct,
        text: `${pct}%`,
      }}
      accessibilityActions={[
        { name: 'increment', label: '提高亮度' },
        { name: 'decrement', label: '降低亮度' },
      ]}
      onAccessibilityAction={event => {
        const next = previewBrightness(
          latestLevelRef.current +
            (event.nativeEvent.actionName === 'increment' ? 0.1 : -0.1),
        );
        onCommit(next);
      }}
      style={[styles.sliderTrack, { backgroundColor: trackBgColor, height: 5 }]}
      onLayout={e => {
        trackWRef.current = e.nativeEvent.layout.width;
      }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={e =>
        previewBrightness(e.nativeEvent.locationX / (trackWRef.current || 1))
      }
      onResponderMove={e =>
        previewBrightness(e.nativeEvent.locationX / (trackWRef.current || 1))
      }
      onResponderRelease={() => onCommit(latestLevelRef.current)}
      onResponderTerminate={() => onCommit(latestLevelRef.current)}
    >
      <View
        style={[
          styles.sliderFill,
          {
            width: `${pct}%`,
            backgroundColor: NOVEL_GOLD,
          },
        ]}
      />
      <View style={[styles.sliderThumb, { left: `${pct}%` }]} />
    </View>
  );
});

const ReaderTocRow = React.memo(function ReaderTocRow({
  chapter,
  idx,
  isCur,
  isCached,
  isOnline,
  sheetInk,
  sheetSub,
  onSelect,
}: {
  chapter: Chapter;
  idx: number;
  isCur: boolean;
  isCached: boolean;
  isOnline: boolean;
  sheetInk: string;
  sheetSub: string;
  onSelect: (idx: number) => void;
}) {
  const title = displayChapterTitle(chapter, idx);
  return (
    <Pressable
      accessibilityRole="button"
      // 在线列表序号包含公告和上下篇，不能作为原书章号读给 VoiceOver。
      accessibilityLabel={`${isOnline ? '目录第' : '第'} ${idx + 1} ${
        isOnline ? '项' : '章'
      } ${title}${isCached ? '，已缓存' : ''}`}
      accessibilityState={{
        selected: isCur,
      }}
      onPress={() => onSelect(idx)}
      style={[
        styles.chapterRow,
        {
          backgroundColor: isCur ? 'rgba(46,107,94,.1)' : 'transparent',
        },
      ]}
    >
      <Text
        style={{
          color: isCur ? NOVEL_ACCENT : sheetSub,
          fontSize: 12,
          width: 34,
        }}
      >
        {idx + 1}
      </Text>
      <View style={styles.chapterTitleGroup}>
        <Text
          numberOfLines={1}
          style={{
            flexShrink: 1,
            fontSize: 13.5,
            color: isCur ? NOVEL_ACCENT : sheetInk,
            fontWeight: isCur ? '700' : '400',
          }}
        >
          {title}
        </Text>
        {isCached && (
          <View style={styles.chapterCacheBadge}>
            <Text style={styles.chapterCacheBadgeText}>已缓存</Text>
          </View>
        )}
      </View>
      {isCur && (
        <Text style={{ color: NOVEL_ACCENT, fontSize: 10 }}>在读</Text>
      )}
    </Pressable>
  );
});

export default function ReaderScreen() {
  const navigation = useNavigation<NavigationProp>();
  const route = useRoute<ReaderRoute>();
  const winDims = useWindowDimensions();
  // 分页断行必须用阅读器容器的真实宽高：web 大屏下 app 可能被约束得比窗口窄，
  // useWindowDimensions 返回的是窗口尺寸，按它分页会让每行过宽、右侧溢出被裁切。
  // 用根 View 的 onLayout 量实际尺寸（原生即全屏，web 即受约束的容器）。
  const [layout, setLayout] = React.useState<{ w: number; h: number } | null>(
    null,
  );
  const viewportWidth = layout?.w ?? winDims.width;
  const viewportHeight = layout?.h ?? winDims.height;
  const insets = useSafeAreaInsets();
  // 顶/底工具栏与进度提示按安全区避让刘海/灵动岛与底部手势条。
  // web 无状态栏/刘海，顶栏 44 的状态栏预留会变成大片空白，收到 12。
  const topBarPad = Platform.OS === 'web' ? 12 : Math.max(insets.top, 12) + 8;
  const readerStatusTop = Platform.OS === 'web' ? 10 : Math.max(insets.top, 8);
  // 正文标题必须落在常驻章节状态行下方；仅按安全区加偏移会在刘海屏上只剩
  // 1～2pt 间隔，大字号标题的字形上沿容易与状态行叠住。
  const readerTopPadding =
    Platform.OS === 'web'
      ? PAGE_TOP_PADDING
      : Math.max(
          PAGE_TOP_PADDING + Math.max(0, insets.top - 12),
          readerStatusTop + 32,
        );
  const bottomBarPad =
    Platform.OS === 'web' ? 22 : Math.max(insets.bottom, 8) + 14;
  const progressHintBottom =
    Platform.OS === 'web' ? 10 : Math.max(insets.bottom, 10);
  // 正文止于进度文字上方 8pt，不再额外叠加固定底边距，避免安全区较小时多留空白。
  const readerBottomPadding =
    progressHintBottom + READER_PROGRESS_LINE_HEIGHT + READER_PROGRESS_GAP;
  const { bookId, openDrawer } = route.params;
  const readerFocused = useIsFocused();
  const taskSignal = useScreenTaskSignal(navigation, bookId, readerFocused);
  // 从详情页“仅查看目录”进入时，先保持预览态；真正选章或关闭目录开始阅读后，
  // 才允许记录阅读时长与进度，避免一次目录浏览污染续读位置和阅读统计。
  const [readingEngaged, setReadingEngaged] = React.useState(!openDrawer);
  // 仅阅读器存活期间检查自动备份，避免书架浏览也产生不必要的云端上传。
  const { trackReadingPosition } = useWebDavAutoBackup();

  const books = useAllBooks();
  const journals = useAtomValue(journalsAtom);
  const book = books.find(b => b.id === bookId);
  const isOnline = !!book?.source;
  const selectBook = useSelectBook();
  const chapters = useBookChapters(bookId, taskSignal);
  const chapterIndex = useCurrentChapterIndex() ?? 0;
  const content = useCurrentChapterContent();
  const openChapter = useOpenChapter();
  const preservePosition = usePreserveReadingPosition();
  const updateProgress = useUpdateReadingProgress();
  const bookHistory = useCurrentBookHistory();
  // 在线书章节正文按需抓取，用 ref 持有以免作为副作用依赖导致重复触发。
  const ensureChapterContent = useEnsureChapterContent();
  const ensureRef = React.useRef(ensureChapterContent);
  React.useEffect(() => {
    ensureRef.current = ensureChapterContent;
  });
  const loadNextChapterPage = useLoadNextChapterPage();
  const loadNextPageRef = React.useRef(loadNextChapterPage);
  React.useEffect(() => {
    loadNextPageRef.current = loadNextChapterPage;
  });
  const cacheWholeBook = useCacheWholeBook();
  const supportsForwardCache =
    isOnline &&
    !!book?.source &&
    !!(getSourceById(book.source.name) || resolveSource(book.source.bookUrl)) &&
    chapters.length > 0;
  const [forwardCacheModalOpen, setForwardCacheModalOpen] =
    React.useState(false);
  const [forwardCaching, setForwardCaching] = React.useState({
    active: false,
    done: 0,
    total: 0,
  });
  const [forwardCacheMsg, setForwardCacheMsg] = React.useState('');
  const forwardCacheAbortRef = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => forwardCacheAbortRef.current?.abort(), []);
  React.useEffect(() => {
    if (!forwardCacheMsg || forwardCaching.active) return;
    const timer = setTimeout(() => setForwardCacheMsg(''), 3500);
    return () => clearTimeout(timer);
  }, [forwardCacheMsg, forwardCaching.active]);
  const forwardCachePct =
    forwardCaching.total > 0
      ? Math.round((forwardCaching.done / forwardCaching.total) * 100)
      : 0;
  const startForwardCache = async (maxChapters?: number) => {
    if (
      forwardCacheAbortRef.current ||
      !supportsForwardCache ||
      taskSignal.aborted
    )
      return;
    const controller = new AbortController();
    const unlink = forwardAbort(taskSignal, controller);
    forwardCacheAbortRef.current = controller;
    const targetTotal =
      maxChapters == null
        ? Math.max(0, chapters.length - chapterIndex)
        : Math.min(maxChapters, Math.max(0, chapters.length - chapterIndex));
    setForwardCaching({ active: true, done: 0, total: targetTotal });
    setForwardCacheMsg('');
    try {
      const res = await cacheWholeBook(
        bookId,
        p => {
          if (!taskSignal.aborted) {
            setForwardCaching({ active: true, done: p.done, total: p.total });
          }
        },
        controller.signal,
        {
          startChapterId: chapters[chapterIndex]?.id,
          startIndex: chapterIndex,
          maxChapters,
        },
      );
      if (taskSignal.aborted) return;
      setForwardCacheMsg(
        res.cancelled
          ? `已停止缓存（${res.done}/${res.total} 章）`
          : res.done >= res.total
          ? `已缓存后续 ${res.total} 章`
          : `已缓存后续 ${res.done}/${res.total} 章（部分失败）`,
      );
    } catch {
      if (taskSignal.aborted) return;
      setForwardCacheMsg('往后缓存失败，请检查网络后重试');
    } finally {
      unlink();
      if (forwardCacheAbortRef.current === controller) {
        forwardCacheAbortRef.current = null;
        setForwardCaching(prev => ({ ...prev, active: false }));
      }
    }
  };
  const onPressForwardCache = () => {
    if (forwardCacheAbortRef.current) {
      forwardCacheAbortRef.current.abort();
      return;
    }
    if (!supportsForwardCache || taskSignal.aborted) return;
    setForwardCacheModalOpen(true);
  };

  const settings = useReaderSettings();
  const storedDisplay = useReaderDisplay();
  // 阅读正文字体：随设置切换，远程字体就绪后自动重渲染；用于正文与分页测量。
  const bodyFont = useReaderFontFamily();
  const fontDownloadBusy = isAnyFontLoading();
  const setReaderTheme = useSetReaderTheme();
  const setReaderBackgroundOpacity = useSetReaderBackgroundOpacity();
  const { inc: incFont, dec: decFont } = useAdjustFontSize();
  const canDecreaseFont = settings.fontSizeIndex > 0;
  const canIncreaseFont = settings.fontSizeIndex < FONT_SIZES.length - 1;
  const setLineHeightIndex = useSetLineHeightIndex();
  const setReaderFont = useSetReaderFont();
  const setPageMode = useSetPageMode();
  const setBrightness = useSetBrightness();

  const { isToolbarVisible } = useReaderState();
  const toggleToolbar = useToggleToolbar();
  const setToolbarVisible = useSetToolbarVisible();

  // 原生状态栏交给 native-stack 对应的 UIViewController 管理；现代 iOS 已不再
  // 可靠支持 UIApplication 的旧式隐藏 API。工具栏显示时恢复，收起时沉浸。
  React.useEffect(() => {
    if (Platform.OS === 'web') return;
    navigation.setOptions({
      statusBarHidden: !isToolbarVisible,
      statusBarAnimation: 'fade',
      statusBarStyle: isReaderNightTheme(settings.theme) ? 'light' : 'dark',
    });
  }, [isToolbarVisible, navigation, settings.theme]);
  React.useEffect(
    () => () => {
      if (Platform.OS !== 'web') {
        navigation.setOptions({ statusBarHidden: false });
      }
    },
    [navigation],
  );

  // 阅读时长统计：阅读器挂载期间按前台时间累计到今天。用 ref 持有累加器避免作为依赖；
  // 计时由全局单例 startReadingSession 负责，避免导航过渡中出现两个实例时重复计时。
  const addReadingTime = useAddReadingTime();
  const addReadingTimeRef = React.useRef(addReadingTime);
  React.useEffect(() => {
    addReadingTimeRef.current = addReadingTime;
  });
  const bookmarks = useBookmarks(bookId);
  const toggleBookmark = useToggleBookmark();
  const saveExcerpt = useSaveExcerpt();
  const updateExcerptNote = useUpdateExcerptNote();
  const removeBookmark = useRemoveBookmark();
  const plainBookmarks = React.useMemo(
    () => bookmarks.filter(item => !item.excerpt),
    [bookmarks],
  );
  const excerpts = React.useMemo(
    () => bookmarks.filter(item => !!item.excerpt),
    [bookmarks],
  );

  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [excerptDraft, setExcerptDraft] = React.useState<ExcerptDraft | null>(
    null,
  );
  const [backgroundOpen, setBackgroundOpen] = React.useState(false);
  const [backgroundPreviewTheme, setBackgroundPreviewTheme] =
    React.useState<ReaderThemeKey>(settings.theme);
  const [backgroundPreviewOpacity, setBackgroundPreviewOpacity] =
    React.useState(settings.backgroundOpacity ?? 0.45);
  const [backgroundCategory, setBackgroundCategory] = React.useState<
    'solid' | 'scenic'
  >(() => READER_THEMES[settings.theme].category);
  const [readerOrientation, setReaderOrientation] =
    React.useState<Orientation.AppOrientation>('portrait');
  const [readerMenuOpen, setReaderMenuOpen] = React.useState(false);
  const [drawerOpen, setDrawerOpen] = React.useState(!!openDrawer);
  const closeDrawerAndStartReading = React.useCallback(() => {
    setReadingEngaged(true);
    setDrawerOpen(false);
  }, []);

  // 所有关闭入口共用脏状态保护；查看或取消编辑不能顺带改变正文的续读落点。
  const closeExcerptDraft = React.useCallback(
    (afterClose?: () => void) => {
      const close = () => {
        setExcerptDraft(null);
        if (excerptDraft?.returnToList) setDrawerOpen(true);
        afterClose?.();
      };
      if (
        excerptDraft &&
        excerptDraft.note.trim() !== excerptDraft.originalNote.trim()
      ) {
        confirmAction(
          '放弃修改？',
          '笔记尚未保存，关闭后会丢失本次修改。',
          close,
          '放弃修改',
        );
      } else {
        close();
      }
    },
    [excerptDraft],
  );

  const confirmRemoveBookmark = (bookmarkId: string, excerpt = false) => {
    confirmAction(
      excerpt ? '删除摘抄' : '删除书签',
      excerpt ? '确定删除这条摘抄和笔记？' : '确定删除这个书签？',
      () => removeBookmark(bookId, bookmarkId),
    );
  };

  React.useEffect(() => {
    // 阅读页每次进入都从竖屏开始，离开前也恢复竖屏，避免横屏状态泄漏到书架等页面。
    Orientation.lockTo('portrait');
    return () => Orientation.lockTo('portrait');
  }, []);

  const toggleReaderOrientation = React.useCallback(() => {
    const next = readerOrientation === 'portrait' ? 'landscape' : 'portrait';
    setReaderMenuOpen(false);
    setReaderOrientation(next);
    Orientation.lockTo(next);
    setToolbarVisible(false);
  }, [readerOrientation, setToolbarVisible]);
  React.useEffect(() => {
    // 阅读工具栏被正文点击、翻页或打开其他面板收起时，下拉菜单不能独立悬空。
    if (!isToolbarVisible) setReaderMenuOpen(false);
  }, [isToolbarVisible]);
  const barsTransition = useOverlayTransition(isToolbarVisible);
  const sheetTransition = useOverlayTransition(settingsOpen);
  const backgroundTransition = useOverlayTransition(backgroundOpen);
  const drawerTransition = useOverlayTransition(drawerOpen);
  const [sheetHeight, setSheetHeight] = React.useState(420);
  const [backgroundSheetHeight, setBackgroundSheetHeight] = React.useState(330);

  const activeThemeKey = backgroundOpen
    ? backgroundPreviewTheme
    : settings.theme;
  const activeBackgroundOpacity = backgroundOpen
    ? backgroundPreviewOpacity
    : settings.backgroundOpacity ?? 0.45;
  const display = React.useMemo(
    () => ({
      ...storedDisplay,
      theme: READER_THEMES[activeThemeKey],
      chrome: getReaderChrome(activeThemeKey),
      isNight: isReaderNightTheme(activeThemeKey),
    }),
    [activeThemeKey, storedDisplay],
  );

  const openBackgroundStudio = React.useCallback(() => {
    // 工作台打开时同步当前值；后续每次选择直接持久化，关闭只负责收起面板。
    setBackgroundPreviewTheme(settings.theme);
    setBackgroundPreviewOpacity(settings.backgroundOpacity ?? 0.45);
    setBackgroundCategory(READER_THEMES[settings.theme].category);
    setSettingsOpen(false);
    setBackgroundOpen(true);
  }, [settings.backgroundOpacity, settings.theme]);

  const closeBackgroundStudio = React.useCallback(() => {
    setBackgroundOpen(false);
  }, []);

  const updateBackgroundOpacity = React.useCallback(
    (value: number) => {
      const next = Math.max(0, Math.min(1, value));
      setBackgroundPreviewOpacity(next);
      setReaderBackgroundOpacity(next);
    },
    [setReaderBackgroundOpacity],
  );

  // 亮度（仅原生）：进入阅读器记住系统原始亮度、套用已保存的阅读亮度，离开时恢复。
  const [brightnessLevel, setBrightnessLevel] = React.useState(
    settings.brightness ?? 0.5,
  );
  React.useEffect(() => {
    if (!Brightness.isSupported) return;
    let active = true;
    let original: number | null = null;
    Brightness.getBrightness().then(sys => {
      if (!active) return;
      original = sys;
      if (settings.brightness != null) {
        Brightness.setBrightness(settings.brightness);
        setBrightnessLevel(settings.brightness);
      } else if (sys != null) {
        setBrightnessLevel(sys);
      }
    });
    return () => {
      active = false;
      if (original != null) Brightness.setBrightness(original);
    };
    // 仅在进入/离开阅读器时执行一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const commitBrightness = React.useCallback(
    (v: number) => {
      const clamped = Math.max(0, Math.min(1, v));
      setBrightnessLevel(clamped);
      setBrightness(clamped);
    },
    [setBrightness],
  );

  const [drawerOrder, setDrawerOrder] = React.useState<'asc' | 'desc'>('asc');
  const [drawerTab, setDrawerTab] = React.useState<
    'toc' | 'search' | 'notes' | 'marks' | 'history'
  >('toc');
  const [drawerQuery, setDrawerQuery] = React.useState('');
  const [textSearchInput, setTextSearchInput] = React.useState('');
  const [textSearchQuery, setTextSearchQuery] = React.useState('');
  const drawerTocRef = React.useRef<FlatList<DrawerChapterItem>>(null);
  const [status, setStatus] = React.useState<'ready' | 'loading' | 'error'>(
    'ready',
  );
  const [loadErrorKind, setLoadErrorKind] = React.useState<
    'chapter' | 'nextPage'
  >('chapter');
  const [contentReloadKey, setContentReloadKey] = React.useState(0);
  const [pageIndex, setPageIndex] = React.useState(0);
  // status=ready 只代表正文与分页数据已计算完成；原生 FlatList 的首屏 cell
  // 可能仍未挂载。只有对应页面真正可见后才开放连续翻页。
  const [readyPageSessionKey, setReadyPageSessionKey] = React.useState<
    string | null
  >(null);
  const [scrollPosition, setScrollPosition] = React.useState(0);
  const [readingJumpRequest, setReadingJumpRequest] = React.useState(0);
  const [scrollMetrics, setScrollMetrics] = React.useState({
    measurementKey: '',
    contentHeight: 0,
    viewportHeight: 0,
  });
  // 远距离跳页（换章落到末页/续读远页）时先关掉 scroll-snap，否则强制吸附会把
  // 程序滚动拽回已渲染的邻近页；滚动落定并渲染出目标页后再恢复吸附。
  const [snapEnabled, setSnapEnabled] = React.useState(true);
  const snapTimerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const flatListRef = React.useRef<FlatList<ReaderPageData>>(null);
  const scrollViewRef = React.useRef<FlatList<ScrollParagraphGroup>>(null);
  const currentOffsetRef = React.useRef(0);
  // state 用于渲染页码，ref 用于连续手势的同步判定；惯性被下一次拖动打断时，
  // 不能等 React 提交后才知道用户实际已经在哪一页。
  const currentPageIndexRef = React.useRef(0);
  const displayedPageIndexRef = React.useRef(pageIndex);
  displayedPageIndexRef.current = pageIndex;
  const nativeTapTrackerRef = React.useRef(createReaderNativeTapTracker());
  const lastPageSettledAtRef = React.useRef(0);
  const programmaticPageTargetRef = React.useRef<number | null>(null);
  const activePageSessionRef = React.useRef<string | null>(null);
  const applyCurrentPageMeasurementRef = React.useRef<
    (fallback?: boolean) => void
  >(() => {});
  const measurementFrameRef = React.useRef<number | null>(null);
  const nativePageLinesRef = React.useRef<{
    mountKey: string;
    blocks: Map<number, { text: string; lines: NativeReaderLine[] }>;
  }>({ mountKey: '', blocks: new Map() });
  const pageBodyMeasurementsRef = React.useRef<{
    mountKey: string;
    heights: Map<number, { page: ReaderPageData; height: number }>;
  }>({ mountKey: '', heights: new Map() });
  const activeScrollSessionRef = React.useRef<string | null>(null);
  const cancelPageAnimationRef = React.useRef<(() => void) | null>(null);
  const chapterPageLoadInFlightRef = React.useRef(false);
  const suppressPagePressUntilRef = React.useRef(0);
  const pageRenderGateRef = React.useRef<{
    sessionKey: string;
    mountKey: string;
    expectedItemKey: string;
  } | null>(null);
  const pageReadyFrameRef = React.useRef<number | undefined>(undefined);
  // 每次新预分页任务或用户手势都会推进 epoch；异步分片只要发现 token 过期
  // 就停止，避免后台准备继续与当前翻页竞争 JS 线程。
  const pagePreparationEpochRef = React.useRef(0);
  const pageMomentumReleasedAtRef = React.useRef<number | null>(null);
  const pageViewabilityConfigRef = React.useRef({
    itemVisiblePercentThreshold: 95,
  });
  const pendingLandRef = React.useRef<'last' | null>(null);
  // 换章/重排版后需要把横向容器定位到的目标页；setPageIndex 只更新页码，
  // 不会滚动容器，需在新内容布局完成后由 rAF 轮询补一次定位。
  const pendingScrollPageRef = React.useRef<number | null>(null);
  const prevChapterIdRef = React.useRef<string | undefined>(undefined);
  // 续读：捕获打开时保存的页内偏移，仅在首个匹配章节应用一次。
  const resumeRef = React.useRef<{
    chapterId: string;
    position: number;
  } | null>(null);
  const resumeCapturedRef = React.useRef(false);
  if (!resumeCapturedRef.current && bookHistory) {
    resumeCapturedRef.current = true;
    resumeRef.current = {
      chapterId: bookHistory.chapterId,
      position: bookHistory.position,
    };
  }
  // updateProgress 每次渲染换新引用，用 ref 持有，避免作为副作用依赖导致写库循环。
  const updateProgressRef = React.useRef(updateProgress);
  React.useEffect(() => {
    updateProgressRef.current = updateProgress;
  });
  const transitionRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  // 同步 ref 比 loading state 更早生效，拦住 React 提交前连续到达的第二次切章请求。
  const chapterSwitchTargetRef = React.useRef<number | null>(null);
  // 一次原生拖动最多消费一次跨章；chapterId 用来拒绝旧列表卸载后迟到的滚动事件。
  const chapterTurnGestureRef = React.useRef<{
    chapterId?: string;
    startPageIndex: number;
    dragging: boolean;
    consumed: boolean;
  }>({ startPageIndex: 0, dragging: false, consumed: true });
  const scrollProgressTimerRef = React.useRef<
    ReturnType<typeof setTimeout> | undefined
  >(undefined);
  const pendingScrollPositionRef = React.useRef<number | null>(null);
  const contentRequestTrackerRef = React.useRef<ReturnType<
    typeof createLatestRequestTracker
  > | null>(null);
  if (!contentRequestTrackerRef.current) {
    contentRequestTrackerRef.current = createLatestRequestTracker();
  }
  const {
    chapterTurnLockRef,
    invalidateWebScrollSync,
    lockChapterTurn,
    markUserWebScroll,
    markWebProgrammaticScroll,
    unlockChapterTurn,
    webProgrammaticScrollRef,
    webScrollEpochRef,
    webScrollIdleRef,
  } = useReaderGuards();

  React.useEffect(() => {
    selectBook(bookId);
  }, [bookId, selectBook]);

  React.useEffect(
    () => () => {
      if (transitionRef.current) clearTimeout(transitionRef.current);
      cancelPageAnimationRef.current?.();
      activePageSessionRef.current = null;
      contentRequestTrackerRef.current?.reset();
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
      if (pageReadyFrameRef.current != null) {
        cancelAnimationFrame(pageReadyFrameRef.current);
      }
      if (scrollProgressTimerRef.current) {
        clearTimeout(scrollProgressTimerRef.current);
      }
    },
    [],
  );

  const total = chapters.length;
  React.useEffect(() => {
    const timer = setTimeout(
      () => setTextSearchQuery(textSearchInput.trim()),
      220,
    );
    return () => clearTimeout(timer);
  }, [textSearchInput]);

  const drawerVisibleInTree = drawerOpen || drawerTransition.mounted;
  const searchableChapters = React.useMemo(
    () =>
      drawerVisibleInTree && drawerTab === 'search'
        ? chapters.map(item =>
            hasUsableChapterContent(item, book?.source?.name)
              ? item
              : { ...item, content: '' },
          )
        : [],
    [book?.source?.name, chapters, drawerTab, drawerVisibleInTree],
  );
  const textSearchResults = React.useMemo(
    () =>
      drawerVisibleInTree && drawerTab === 'search'
        ? searchChapterText(searchableChapters, textSearchQuery)
        : [],
    [drawerTab, drawerVisibleInTree, searchableChapters, textSearchQuery],
  );
  const searchableChapterCount = React.useMemo(
    () => searchableChapters.filter(item => item.content.length > 0).length,
    [searchableChapters],
  );
  const textSearchPending = textSearchInput.trim() !== textSearchQuery;
  const drawerList = React.useMemo(() => {
    if (!drawerVisibleInTree) return [];
    let list = chapters.map((c, idx) => ({ c, idx }));
    if (drawerOrder === 'desc') list = list.slice().reverse();
    return list;
  }, [chapters, drawerOrder, drawerVisibleInTree]);

  const drawerTargetIndex = React.useMemo(() => {
    const targetChapterIndex = resolveChapterSearchIndex(
      chapters,
      drawerQuery,
      chapterIndex,
    );
    return drawerOrder === 'desc'
      ? total - 1 - targetChapterIndex
      : targetChapterIndex;
  }, [chapterIndex, chapters, drawerOrder, drawerQuery, total]);

  const scrollDrawerToIndex = React.useCallback(
    (index: number, animated: boolean) => {
      if (index < 0 || index >= drawerList.length) return;
      requestAnimationFrame(() => {
        drawerTocRef.current?.scrollToIndex({
          index,
          animated,
          viewPosition: 0.35,
        });
      });
    },
    [drawerList.length],
  );

  React.useEffect(() => {
    if (!drawerOpen || !drawerTransition.mounted || drawerTab !== 'toc') return;
    if (drawerList.length === 0) return;
    // 目录不再按搜索词过滤，输入只驱动滚动定位；打开目录时默认把当前阅读章节带到视野中。
    scrollDrawerToIndex(drawerTargetIndex, drawerQuery.trim().length > 0);
  }, [
    drawerOpen,
    drawerTab,
    drawerTargetIndex,
    drawerQuery,
    drawerList.length,
    drawerTransition.mounted,
    scrollDrawerToIndex,
  ]);

  // 浏览目录只使用已有标题；正文解析与标题校正留到用户明确选章后执行。
  const chapter = chapters[chapterIndex];
  const chapterExcerpts = React.useMemo(
    () => excerpts.filter(item => item.chapterId === chapter?.id),
    [chapter?.id, excerpts],
  );
  // 章节表是按需抓取与分页续载后的最新正文来源；reader atom 只保存打开瞬间的快照，
  // 若优先使用它，同章追加子页后会继续渲染旧内容，也无法触发新的高度测量。
  const chapterSourceContent = chapter?.content || content || '';
  const chapterExcerptRanges = React.useMemo(
    () =>
      chapterExcerpts
        .filter(item => !!item.excerpt)
        .map(item =>
          resolveExcerptRange(
            chapterSourceContent,
            item.excerpt!,
            item.position,
          ),
        ),
    [chapterExcerpts, chapterSourceContent],
  );
  const isExcerptRange = React.useCallback(
    (start: number, end: number) =>
      chapterExcerptRanges.some(
        range => range.start < end && range.end > start,
      ),
    [chapterExcerptRanges],
  );
  const [clockText, setClockText] = React.useState(() =>
    formatReaderClock(new Date()),
  );
  const isNight = isReaderNightTheme(settings.theme);
  const hasBookmark = chapter
    ? plainBookmarks.some(b => b.chapterId === chapter.id)
    : false;
  const progressPct =
    total > 0 ? Math.round(((chapterIndex + 1) / total) * 100) : 0;
  const parsedChapter = React.useMemo(
    () => getParsedChapterContent(chapter?.id || bookId, chapterSourceContent),
    [bookId, chapter?.id, chapterSourceContent],
  );
  const paragraphs = parsedChapter.paragraphs;
  const chapterTextLength = parsedChapter.textLength;
  const chapterContentFingerprint = React.useMemo(
    () => fingerprintReaderContent(chapterSourceContent),
    [chapterSourceContent],
  );
  const scrollMeasurementKey = React.useMemo(
    () =>
      buildReaderScrollMeasurementKey({
        chapterId: chapter?.id,
        contentVersion: chapter?.contentVersion,
        content: chapterSourceContent,
        contentFingerprint: chapterContentFingerprint,
        textLength: chapterTextLength,
        fontSize: display.fontSize,
        lineHeight: display.lineHeight,
        paraGap: display.paraGap,
        fontFamily: bodyFont,
        viewportWidth,
        viewportHeight,
      }),
    [
      bodyFont,
      chapter?.contentVersion,
      chapter?.id,
      chapterContentFingerprint,
      chapterSourceContent,
      chapterTextLength,
      display.fontSize,
      display.lineHeight,
      display.paraGap,
      viewportHeight,
      viewportWidth,
    ],
  );
  const openExcerptDraft = React.useCallback(
    (visibleText: string, fallbackPosition: number) => {
      if (!chapter) return;
      const resolved = resolveExcerptDraft(
        chapterSourceContent,
        visibleText,
        fallbackPosition,
      );
      if (!resolved) return;
      // 再次长按已保存的位置时带回原笔记，避免空草稿覆盖已有想法。
      const previous = excerpts.find(
        item =>
          item.chapterId === chapter.id && item.position === resolved.position,
      );
      setSettingsOpen(false);
      setBackgroundOpen(false);
      setDrawerOpen(false);
      setToolbarVisible(false);
      setExcerptDraft({
        chapterId: chapter.id,
        position: resolved.position,
        excerpt: resolved.excerpt,
        note: previous?.note ?? '',
        originalNote: previous?.note ?? '',
        bookmarkId: previous?.id,
        saved: !!previous,
      });
    },
    [chapter, chapterSourceContent, excerpts, setToolbarVisible],
  );
  const excerptBookmark = excerpts.find(
    item => item.id === excerptDraft?.bookmarkId,
  );
  const excerptAnchor = excerptBookmark ?? excerptDraft;
  const excerptChapter = chapters.find(
    item => item.id === excerptAnchor?.chapterId,
  );
  const topChapterLabel = formatReaderChapterLabel(chapter, chapterIndex);

  React.useEffect(() => {
    const tick = () => setClockText(formatReaderClock(new Date()));
    tick();
    const timer = setInterval(tick, 30000);
    return () => clearInterval(timer);
  }, []);

  // 阅读列宽度：窄屏使用固定对称留白，宽屏封顶到 READER_MAX_CONTENT 并居中。
  // 字号、字体不得参与 paddingH 计算，否则切换排版设置会让正文列左右跳动。
  // 同一 padding 同时用于渲染和分页断行，保证两侧严格对称且不会分页错位。
  const readerColumn = React.useMemo(() => {
    const clamped = Math.min(viewportWidth, READER_MAX_CONTENT);
    const sideGutter = Math.max(0, (viewportWidth - clamped) / 2);
    return {
      paddingH: PAGE_HORIZONTAL_PADDING + sideGutter,
      textWidth: Math.max(1, clamped - PAGE_HORIZONTAL_PADDING * 2),
    };
  }, [viewportWidth]);

  const chapterTitleLineHeight = Math.ceil(display.titleSize * 1.25);
  const headingLayoutKey = JSON.stringify([
    chapter?.id,
    chapter?.title || book?.title,
    book?.title,
    book?.author,
    display.titleSize,
    readerColumn.textWidth,
    winDims.fontScale,
  ]);
  const headingLayoutKeyRef = React.useRef(headingLayoutKey);
  headingLayoutKeyRef.current = headingLayoutKey;
  const [headingLayout, setHeadingLayout] = React.useState<{
    key: string;
    height: number;
  } | null>(null);
  const estimateHeadingHeight = React.useCallback(
    (title: string) =>
      estimateReaderHeadingHeight({
        title,
        maxWidth: readerColumn.textWidth,
        measure: getCharWidthMeasurer(
          SERIF_FONT,
          display.titleSize * winDims.fontScale,
        ),
        lineHeight: chapterTitleLineHeight * winDims.fontScale,
        metaHeight: 15 * winDims.fontScale,
      }),
    [
      chapterTitleLineHeight,
      display.titleSize,
      readerColumn.textWidth,
      winDims.fontScale,
    ],
  );
  const headingHeight =
    headingLayout?.key === headingLayoutKey
      ? headingLayout.height
      : estimateHeadingHeight(chapter?.title || book?.title || '');
  const pendingHeadingLayoutRef = React.useRef<{
    key: string;
    height: number;
  } | null>(null);
  const handleHeadingLayout = React.useCallback(
    (event: { nativeEvent: { layout: { height: number } } }) => {
      const height = Math.ceil(event.nativeEvent.layout.height);
      // 标题换行后按真实高度重新分页；拒绝旧章迟到的布局回调，避免覆盖新章正文预算。
      if (headingLayoutKeyRef.current !== headingLayoutKey || height <= 0)
        return;
      // 标题也可能在章首尚未可见时被预挂载；先保存测量，等章首页停稳再校正，避免挪动中段页首。
      pendingHeadingLayoutRef.current = { key: headingLayoutKey, height };
      applyCurrentPageMeasurementRef.current();
    },
    [headingLayoutKey],
  );

  // 原生 Text 默认跟随系统字号缩放，断行和页高必须使用同一实际字号。
  const effectiveBodyFontSize = display.fontSize * winDims.fontScale;
  const bodyLayoutKey = JSON.stringify([
    chapter?.id,
    chapterContentFingerprint,
    bodyFont,
    display.fontSize,
    display.lineHeight,
    display.paraGap,
    winDims.fontScale,
    viewportWidth,
    viewportHeight,
    readerTopPadding,
    readerBottomPadding,
    headingHeight,
  ]);
  const bodyLayoutKeyRef = React.useRef(bodyLayoutKey);
  bodyLayoutKeyRef.current = bodyLayoutKey;
  const [bodyLayoutCorrection, setBodyLayoutCorrection] = React.useState<{
    key: string;
    byOffset: Record<number, number>;
    endsByOffset: Record<number, number>;
  }>({ key: '', byOffset: {}, endsByOffset: {} });
  const pageHeightCorrections = React.useMemo(
    () =>
      bodyLayoutCorrection.key === bodyLayoutKey
        ? bodyLayoutCorrection.byOffset
        : {},
    [bodyLayoutCorrection, bodyLayoutKey],
  );
  const pageEndOffsets = React.useMemo(
    () =>
      bodyLayoutCorrection.key === bodyLayoutKey
        ? bodyLayoutCorrection.endsByOffset
        : {},
    [bodyLayoutCorrection, bodyLayoutKey],
  );
  const pageCorrectionKey = Object.keys(pageEndOffsets).length
    ? JSON.stringify({ heights: pageHeightCorrections, ends: pageEndOffsets })
    : JSON.stringify(pageHeightCorrections);

  // 左右翻页先按真实字符宽度断行、组页，再交给 FlatList 虚拟渲染，避免大章节一次性挂载所有页面。
  const pageMetrics = React.useMemo(() => {
    const maxWidth = readerColumn.textWidth;
    const bodyHeight = Math.max(
      1,
      viewportHeight - readerTopPadding - readerBottomPadding,
    );
    const lineHeight = effectiveBodyFontSize * display.lineHeight;
    // 首页扣除标题区（章节名 + meta + 间距）真实占用的高度，消除首页尾部留白。
    const firstBodyHeight = Math.max(lineHeight, bodyHeight - headingHeight);

    return {
      maxWidth,
      lineHeight,
      paraGap: display.paraGap,
      bodyHeight,
      firstBodyHeight,
    };
  }, [
    effectiveBodyFontSize,
    display.lineHeight,
    display.paraGap,
    headingHeight,
    readerBottomPadding,
    readerTopPadding,
    viewportHeight,
    readerColumn.textWidth,
  ]);
  const pages = React.useMemo<ReaderPageData[]>(() => {
    const chapterId = chapter?.id || bookId;
    // 断行随正文字体变化：不同字体字宽不同，缓存 key 必须带 bodyFont，
    // 否则切字体后仍复用旧字体的测量结果，断行/每页行数会对不上。
    const lineCacheKey = buildReaderLineCacheKey({
      chapterId,
      textLength: chapterTextLength,
      contentFingerprint: chapterContentFingerprint,
      maxWidth: pageMetrics.maxWidth,
      fontSize: effectiveBodyFontSize,
      lineHeight: display.lineHeight,
      fontFamily: bodyFont,
    });
    const pagesCacheKey = readerPagesCacheKey({
      lineCacheKey,
      lineHeight: pageMetrics.lineHeight,
      paraGap: pageMetrics.paraGap,
      bodyHeight: pageMetrics.bodyHeight,
      firstBodyHeight: pageMetrics.firstBodyHeight,
    });
    const cachedPages = readerPagesCache.get(pagesCacheKey);
    if (cachedPages && pageCorrectionKey === '{}') return cachedPages;
    const prepareStartedAt = Date.now();
    const measure = getCharWidthMeasurer(bodyFont, effectiveBodyFontSize);
    let lines = estimatedLinesCache.get(lineCacheKey);
    const cacheHit = !!lines;
    if (!lines) {
      lines = breakLines(paragraphs, pageMetrics.maxWidth, measure);
      cacheReaderLines(estimatedLinesCache, lineCacheKey, lines);
    }
    const builtPages = buildPages({
      chapterId,
      lines,
      lineHeight: pageMetrics.lineHeight,
      paraGap: pageMetrics.paraGap,
      bodyHeight: pageMetrics.bodyHeight,
      firstBodyHeight: pageMetrics.firstBodyHeight,
      heightCorrections: pageHeightCorrections,
      pageEndOffsets,
    });
    // 实测校正只属于当前章当前排版，不能写回供相邻章预分页复用的估算缓存。
    if (pageCorrectionKey === '{}') cacheReaderPages(pagesCacheKey, builtPages);
    devInfo('[ReaderPerf] foreground pagination', {
      chapterId,
      textLength: chapterTextLength,
      pages: builtPages.length,
      lineCacheHit: cacheHit,
      ms: Date.now() - prepareStartedAt,
    });
    return builtPages;
  }, [
    bookId,
    chapter?.id,
    chapterContentFingerprint,
    chapterTextLength,
    effectiveBodyFontSize,
    display.lineHeight,
    pageMetrics.bodyHeight,
    pageMetrics.firstBodyHeight,
    pageMetrics.lineHeight,
    pageMetrics.maxWidth,
    pageMetrics.paraGap,
    pageHeightCorrections,
    pageEndOffsets,
    pageCorrectionKey,
    paragraphs,
    bodyFont,
  ]);

  // FlatList 在 data 换成新章节时会沿用旧横向 offset。首帧目标必须在列表挂载前
  // 算好，并配合章节级 key 创建全新滚动容器，否则下一章会先露出末页，上一章
  // 会先露出首页再远距离补滚。
  const initialChapterPageIndex = React.useMemo(() => {
    if (pendingLandRef.current === 'last') {
      return getChapterLandingPage('last', pages.length);
    }
    const resume = resumeRef.current;
    if (resume && resume.chapterId === chapter?.id && resume.position > 0) {
      return findPageByOffset(pages, resume.position);
    }
    return 0;
  }, [chapter?.id, pages]);

  const chapterChangedForPageLayout = prevChapterIdRef.current !== chapter?.id;
  const chapterContentReady =
    !isOnline || hasUsableChapterContent(chapter, book?.source?.name);
  // 只结算真正可读且可见的正文，目录、错误/加载页和被其他页面覆盖的阅读器不累计阅历。
  const readingTimeEligible =
    readerFocused &&
    readingEngaged &&
    !drawerOpen &&
    status === 'ready' &&
    chapterContentReady &&
    chapterTextLength > 0;
  React.useEffect(() => {
    if (!readingTimeEligible) return;
    // 会话绑定打开时的书，切书后的尾段仍计入原书，不能归给下一本。
    return startReadingSession(ms => addReadingTimeRef.current(ms, bookId));
  }, [readingTimeEligible, bookId]);
  // 滚动容器在换章、改字号后也会重建；旧测量与迟到滚动不能改写新会话的续读位置。
  activeScrollSessionRef.current =
    settings.pageMode === 'scroll' && status === 'ready' && chapterContentReady
      ? scrollMeasurementKey
      : null;
  // 换章使用预定的首/末页落点；同章因横竖屏、字号等重新分页时，则按当前
  // 逻辑字符偏移寻找新页。门禁必须等待这个真实落点，不能固定等第 1 页，
  // 否则列表定位到后续页后永远收不到“第 1 页可见”，Loading 会无法解除。
  const pageRenderTargetIndex = chapterChangedForPageLayout
    ? initialChapterPageIndex
    : findPageByOffset(pages, currentOffsetRef.current);
  // 布局身份与测量版本分开：页高校正只更新数据，不能重挂 FlatList 关掉点击门禁。
  // 章节/正文/字号/视口变化仍需重建；测量版本继续隔离旧回调，防止迟到事件写回。
  const pageMountKey = `${bookId}|${
    chapter?.id || 'chapter'
  }|${chapterContentFingerprint}|${chapterTextLength}|${viewportWidth}|${viewportHeight}|${bodyFont}|${
    display.fontSize
  }|${pageMetrics.lineHeight}|${pageMetrics.paraGap}|${
    pageMetrics.bodyHeight
  }|${headingLayoutKey}|${settings.pageMode}`;
  const pageSessionKey = `${pageMountKey}|${pageMetrics.firstBodyHeight}|${pageCorrectionKey}`;
  const previousPageMountKeyRef = React.useRef<string | null>(null);
  activePageSessionRef.current =
    status === 'ready' && chapterContentReady ? pageSessionKey : null;
  const expectedRenderedPageKey = pages[pageRenderTargetIndex]?.key;
  pageRenderGateRef.current =
    status === 'ready' &&
    settings.pageMode === 'page' &&
    expectedRenderedPageKey &&
    readyPageSessionKey !== pageMountKey
      ? {
          sessionKey: pageSessionKey,
          mountKey: pageMountKey,
          expectedItemKey: expectedRenderedPageKey,
        }
      : null;
  const pageInteractionReady =
    status === 'ready' &&
    chapterContentReady &&
    (settings.pageMode !== 'page' ||
      pages.length === 0 ||
      readyPageSessionKey === pageMountKey);

  const onPageViewableItemsChanged = React.useMemo(
    () =>
      ({
        viewableItems,
      }: {
        viewableItems: Array<{ item?: ReaderPageData; isViewable?: boolean }>;
      }) => {
        const gate = pageRenderGateRef.current;
        // 同章重排版也会复用页 key；必须拒绝已卸载列表迟到的可见性回调。
        if (!gate || activePageSessionRef.current !== pageSessionKey) return;
        if (
          !viewableItems.some(
            token =>
              token.isViewable !== false &&
              token.item?.key === gate.expectedItemKey,
          )
        )
          return;
        if (pageReadyFrameRef.current != null) {
          cancelAnimationFrame(pageReadyFrameRef.current);
        }
        pageReadyFrameRef.current = requestAnimationFrame(() => {
          if (
            activePageSessionRef.current !== pageSessionKey ||
            pageRenderGateRef.current?.sessionKey !== gate.sessionKey
          )
            return;
          pageReadyFrameRef.current = undefined;
          setReadyPageSessionKey(gate.mountKey);
        });
      },
    [pageSessionKey],
  );

  React.useLayoutEffect(() => {
    cancelPageAnimationRef.current?.();
    cancelPageAnimationRef.current = null;
    programmaticPageTargetRef.current = null;
    return () => {
      cancelPageAnimationRef.current?.();
    };
  }, [pageMountKey, status]);

  React.useEffect(() => {
    // 在线章的空占位页不能消费返回末页或续读的意图。
    if (!chapterContentReady || status !== 'ready') return;
    const chapterChanged = prevChapterIdRef.current !== chapter?.id;
    const mountChanged = previousPageMountKeyRef.current !== pageMountKey;
    previousPageMountKeyRef.current = pageMountKey;
    prevChapterIdRef.current = chapter?.id;

    if (chapterChanged) {
      invalidateWebScrollSync();
      // 续读位置只在首个章节尝试一次，消费后清空，避免回到该章又跳回旧偏移。
      const resume = resumeRef.current;
      resumeRef.current = null;
      if (settings.pageMode === 'scroll') {
        let position = 0;
        if (pendingLandRef.current === 'last') {
          pendingLandRef.current = null;
          position = chapterTextLength;
          pendingScrollPositionRef.current = Number.MAX_SAFE_INTEGER;
        } else if (
          resume &&
          resume.chapterId === chapter?.id &&
          resume.position > 0
        ) {
          position = resume.position;
          pendingScrollPositionRef.current = position;
        } else {
          pendingScrollPositionRef.current = 0;
        }
        currentOffsetRef.current = position;
        setScrollPosition(position);
        currentPageIndexRef.current = 0;
        setPageIndex(0);
        return;
      }
      let landing = 0;
      if (pendingLandRef.current === 'last') {
        pendingLandRef.current = null;
        landing = Math.max(0, pages.length - 1);
        currentOffsetRef.current = pages[landing]?.startOffset ?? 0;
      } else if (
        resume &&
        resume.chapterId === chapter?.id &&
        resume.position > 0
      ) {
        landing = findPageByOffset(pages, resume.position);
        currentOffsetRef.current = resume.position;
      } else {
        landing = 0;
        currentOffsetRef.current = 0;
      }
      currentPageIndexRef.current = landing;
      setPageIndex(landing);
      // 换章会复用同一个横向滚动容器。即使目标是首页，也要在新内容布局完成后
      // 显式滚到 0，否则上一章末页的 scrollLeft 会被浏览器夹到新章最后一页。
      // 原生端改为按章节重建 FlatList，并通过 initialScrollIndex 首帧直达；不再
      // 等下一帧二次补位。Web 端仍保留 DOM 宽度就绪后的兜底定位。
      pendingScrollPageRef.current = Platform.OS === 'web' ? landing : null;
      // 远距离落点先关吸附，避免程序滚动被 mandatory-snap 拽回；首页无需处理。
      if (Platform.OS === 'web') setSnapEnabled(landing <= 0);
      return;
    }

    // 同布局的当前页校正不会移动页首；既不用二次定位，也不取消正在接续的点击。
    if (
      settings.pageMode === 'page' &&
      !mountChanged &&
      findPageByOffset(pages, currentOffsetRef.current) ===
        currentPageIndexRef.current
    )
      return;
    // 同章重新分页时，用逻辑字符偏移映射回原段落附近，避免字号/行距调整后跳回首页。
    invalidateWebScrollSync();
    if (settings.pageMode === 'scroll') {
      pendingScrollPositionRef.current = currentOffsetRef.current;
      setScrollPosition(currentOffsetRef.current);
      currentPageIndexRef.current = 0;
      setPageIndex(0);
      return;
    }
    const remapped = findPageByOffset(pages, currentOffsetRef.current);
    currentPageIndexRef.current = remapped;
    setPageIndex(remapped);
    // 页宽随分页变化，容器旧 scrollLeft 会指向错页，重排版后同样需要重定位。
    pendingScrollPageRef.current = remapped;
  }, [
    chapter?.id,
    chapterContentReady,
    chapterTextLength,
    invalidateWebScrollSync,
    pageMountKey,
    pages,
    settings.pageMode,
    status,
  ]);

  const scrollChapterFraction =
    settings.pageMode === 'scroll' && chapterTextLength > 0
      ? Math.max(0, Math.min(1, scrollPosition / chapterTextLength))
      : 0;
  const pageProgressPct =
    total > 0
      ? calculateReadingProgress({
          chapterIndex,
          totalChapters: total,
          hasRemainingPages: !!chapter?.nextPageUrl,
          // 翻页模式按当前已展示页计入阅读；最后一页出现时才真正完成本章。
          chapterFraction:
            settings.pageMode === 'page' && pages.length > 0
              ? Math.min(1, (pageIndex + 1) / pages.length)
              : scrollChapterFraction,
        })
      : progressPct;
  const progressLabel =
    settings.pageMode === 'page'
      ? `本章 ${Math.min(pageIndex + 1, pages.length)} / ${
          pages.length
        } 页 · ${pageProgressPct}%`
      : `本章 ${Math.round(
          scrollChapterFraction * 100,
        )}% · ${pageProgressPct}%`;

  // 翻页/滚动落定后，把当前页内偏移与书籍进度持久化，重开时精确续读。
  React.useEffect(() => {
    if (!readingEngaged || drawerOpen || !pageInteractionReady || !chapter) {
      return;
    }
    updateProgressRef.current(
      bookId,
      pageProgressPct,
      chapter.id,
      currentOffsetRef.current,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bookId,
    chapter?.id,
    drawerOpen,
    pageIndex,
    pageInteractionReady,
    pageProgressPct,
    readingEngaged,
    scrollPosition,
    status,
  ]);

  React.useEffect(() => {
    if (!readingEngaged || drawerOpen || status !== 'ready' || !chapter) {
      return;
    }
    trackReadingPosition({
      chapterId: chapter.id,
      pageIndex,
      pageMode: settings.pageMode,
    });
  }, [
    chapter,
    drawerOpen,
    pageIndex,
    readingEngaged,
    settings.pageMode,
    status,
    trackReadingPosition,
  ]);

  // 在线书：当前章正文尚未抓取时按需拉取并缓存，复用现成的 loading / error 态。
  // 本地书章节已带正文，直接置为 ready。effect 以 chapter.id 为键，换章会自动重跑。
  React.useEffect(() => {
    if (
      !readerFocused ||
      taskSignal.aborted ||
      !readingEngaged ||
      drawerOpen ||
      // 目录选章先关闭浮层、稍后提交章节索引；过渡期间不能误请求旧章节。
      (chapterSwitchTargetRef.current != null &&
        chapterSwitchTargetRef.current !== chapterIndex) ||
      !chapter
    )
      return;
    const tracker = contentRequestTrackerRef.current!;
    const hasUsableCachedContent = hasUsableChapterContent(
      chapter,
      book?.source?.name,
    );
    if (hasUsableCachedContent) {
      tracker.reset();
      setStatus(prev => (prev === 'ready' ? prev : 'ready'));
      return;
    }
    if (!isOnline) {
      tracker.reset();
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const unlink = forwardAbort(taskSignal, controller);
    const requestToken = tracker.start();
    setLoadErrorKind('chapter');
    setStatus('loading');
    ensureRef
      .current(bookId, chapterIndex, { signal: controller.signal })
      .then(filled => {
        if (
          cancelled ||
          controller.signal.aborted ||
          !tracker.isLatest(requestToken)
        )
          return;
        if (filled && filled.content) {
          setStatus('ready');
        } else {
          setStatus('error');
        }
      })
      .catch(error => {
        if (controller.signal.aborted || isAbortError(error)) return;
        console.warn('[ReaderScreen] ensure chapter failed', {
          bookId,
          chapterIndex,
          title: chapter.title,
          error: error instanceof Error ? error.message : String(error),
        });
        if (!cancelled && tracker.isLatest(requestToken)) setStatus('error');
      });
    return () => {
      cancelled = true;
      controller.abort();
      unlink();
      tracker.reset();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    book?.source?.name,
    bookId,
    chapter?.content,
    chapter?.contentVersion,
    chapter?.id,
    chapterIndex,
    contentReloadKey,
    isOnline,
    readerFocused,
    readingEngaged,
    drawerOpen,
    taskSignal,
  ]);

  React.useEffect(() => {
    if (
      !readerFocused ||
      !readingEngaged ||
      drawerOpen ||
      taskSignal.aborted ||
      status !== 'ready' ||
      !isOnline ||
      !chapter
    )
      return;
    let cancelled = false;
    const controller = new AbortController();
    const unlink = forwardAbort(taskSignal, controller);
    // 先让当前章完成首屏渲染，再顺序低优先级抓后续三章；串行可避免后台缓存
    // 抢占书源/WebView，用户主动切章时则由请求合并逻辑直接复用在途结果。
    const timer = setTimeout(() => {
      (async () => {
        const indices = getForwardPrefetchIndices(chapterIndex, total);
        for (const index of indices) {
          if (cancelled || controller.signal.aborted) return;
          try {
            await ensureRef.current(bookId, index, {
              background: true,
              signal: controller.signal,
            });
          } catch (error) {
            console.info('[ReaderScreen] background prefetch skipped', {
              bookId,
              index,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }
      })().catch(() => {});
    }, 300);
    return () => {
      cancelled = true;
      controller.abort();
      unlink();
      clearTimeout(timer);
    };
  }, [
    bookId,
    chapter,
    chapterIndex,
    isOnline,
    status,
    total,
    readerFocused,
    readingEngaged,
    drawerOpen,
    taskSignal,
  ]);

  const neighborPreparationIndices = React.useMemo(
    () => [
      ...(chapterIndex > 0 ? [chapterIndex - 1] : []),
      ...getForwardPrefetchIndices(chapterIndex, total),
    ],
    [chapterIndex, total],
  );
  const neighborPreparationSignature = neighborPreparationIndices
    .map(index => {
      const item = chapters[index];
      if (!item) return `${index}:none`;
      return `${index}:${item.id}:${item.contentVersion ?? ''}:${
        hasUsableChapterContent(item, book?.source?.name) ? item.content.length : 0
      }`;
    })
    .join('|');
  const latestChaptersForPrepRef = React.useRef(chapters);
  latestChaptersForPrepRef.current = chapters;

  React.useEffect(() => {
    if (
      !readerFocused ||
      taskSignal.aborted ||
      status !== 'ready' ||
      settings.pageMode !== 'page'
    )
      return;
    const currentChapters = latestChaptersForPrepRef.current;
    const targets = neighborPreparationIndices
      .map(index => currentChapters[index])
      .filter((item): item is Chapter =>
        hasUsableChapterContent(item, book?.source?.name),
      );
    if (targets.length === 0) return;

    // 相邻章只在交互空闲时逐章准备；每章断行按段落和字符预算分片让出事件循环。
    // 用户一开始拖动就推进 epoch，后续分片会立即停止，不再阻塞当前页码回调。
    const preparationEpoch = ++pagePreparationEpochRef.current;
    const shouldCancel = () =>
      taskSignal.aborted ||
      pagePreparationEpochRef.current !== preparationEpoch;
    let task:
      | ReturnType<typeof InteractionManager.runAfterInteractions>
      | undefined;
    // 新章开放后的前 500ms 完全留给用户连续翻页；只在这段时间没有任何新手势
    // 时才进入 InteractionManager，避免刚到第二页就撞上后台断行。
    const startTimer = setTimeout(() => {
      if (shouldCancel()) return;
      task = InteractionManager.runAfterInteractions(() => {
        const measure = getCharWidthMeasurer(bodyFont, effectiveBodyFontSize);
        (async () => {
          for (const target of targets) {
            if (shouldCancel()) return;
            const startedAt = Date.now();
            const targetParsed = getParsedChapterContent(
              target.id,
              target.content,
            );
            const lineCacheKey = buildReaderLineCacheKey({
              chapterId: target.id,
              textLength: targetParsed.textLength,
              contentFingerprint: fingerprintReaderContent(
                targetParsed.content,
              ),
              maxWidth: pageMetrics.maxWidth,
              fontSize: effectiveBodyFontSize,
              lineHeight: display.lineHeight,
              fontFamily: bodyFont,
            });
            let lines = estimatedLinesCache.get(lineCacheKey);
            if (!lines) {
              lines =
                (await breakLinesCooperatively({
                  paragraphs: targetParsed.paragraphs,
                  maxWidth: pageMetrics.maxWidth,
                  measure,
                  shouldCancel,
                })) ?? undefined;
              if (!lines || shouldCancel()) return;
              cacheReaderLines(estimatedLinesCache, lineCacheKey, lines);
            }

            // 相邻章各自按标题长度预留高度，不能沿用当前章的单行/多行标题预算。
            const targetFirstBodyHeight = Math.max(
              pageMetrics.lineHeight,
              pageMetrics.bodyHeight -
                estimateHeadingHeight(target.title || book?.title || ''),
            );
            const pagesCacheKey = readerPagesCacheKey({
              lineCacheKey,
              lineHeight: pageMetrics.lineHeight,
              paraGap: pageMetrics.paraGap,
              bodyHeight: pageMetrics.bodyHeight,
              firstBodyHeight: targetFirstBodyHeight,
            });
            if (!readerPagesCache.has(pagesCacheKey)) {
              await yieldToReaderInteraction();
              if (shouldCancel()) return;
              const preparedPages = buildPages({
                chapterId: target.id,
                lines,
                lineHeight: pageMetrics.lineHeight,
                paraGap: pageMetrics.paraGap,
                bodyHeight: pageMetrics.bodyHeight,
                firstBodyHeight: targetFirstBodyHeight,
              });
              cacheReaderPages(pagesCacheKey, preparedPages);
              devInfo('[ReaderPerf] neighbor pagination', {
                chapterId: target.id,
                textLength: targetParsed.textLength,
                pages: preparedPages.length,
                ms: Date.now() - startedAt,
              });
            }
            // 即使本章全部命中缓存，也在进入下一章前让出一次，保证连续操作优先。
            await yieldToReaderInteraction();
          }
        })().catch(error => {
          // 相邻章预排版只是性能优化，失败时交给前台分页重算，不能影响当前阅读。
          devInfo('[ReaderPerf] neighbor pagination skipped', {
            error: error instanceof Error ? error.message : String(error),
          });
        });
      });
    }, 500);
    return () => {
      if (pagePreparationEpochRef.current === preparationEpoch) {
        pagePreparationEpochRef.current += 1;
      }
      clearTimeout(startTimer);
      task?.cancel();
    };
  }, [
    readerFocused,
    taskSignal,
    bodyFont,
    book?.title,
    book?.source?.name,
    neighborPreparationIndices,
    neighborPreparationSignature,
    effectiveBodyFontSize,
    display.lineHeight,
    pageMetrics.bodyHeight,
    estimateHeadingHeight,
    pageMetrics.lineHeight,
    pageMetrics.maxWidth,
    pageMetrics.paraGap,
    settings.pageMode,
    status,
  ]);

  React.useEffect(() => {
    const target = chapterSwitchTargetRef.current;
    if (!isChapterSwitchInFlight(target, chapterIndex, status)) {
      chapterSwitchTargetRef.current = null;
    }
  }, [chapterIndex, status]);

  const closeReadingChrome = React.useCallback(() => {
    // 翻页动作应回到沉浸阅读态：无论当前开的是上下栏、设置面板还是目录抽屉，
    // 都先收起，避免用户点左右翻页后旧浮层继续遮挡正文。
    setReadingEngaged(true);
    setSettingsOpen(false);
    setDrawerOpen(false);
    setToolbarVisible(false);
  }, [setToolbarVisible]);

  const preserveReaderPosition = React.useCallback(
    (targetChapterId: string | undefined, targetPosition?: number) => {
      if (!readingEngaged || !pageInteractionReady || !chapter) {
        // 从书架仅预览目录时正文尚未参与阅读，仍需保护这本书已有的续读记录。
        preservePosition(bookId, targetChapterId, targetPosition);
        return;
      }
      // 滚动位置的回写有节流；跳转前直接保存已展示的字符偏移，不能等旧章 effect 再结算。
      preservePosition(bookId, targetChapterId, targetPosition, {
        bookId,
        chapterId: chapter.id,
        position: currentOffsetRef.current,
        updatedAt: Date.now(),
      });
    },
    [bookId, chapter, pageInteractionReady, preservePosition, readingEngaged],
  );

  const goToChapter = React.useCallback(
    (idx: number, intent: ChapterNavigationIntent = 'direct') => {
      if (idx < 0 || idx >= total) return;
      // 切换期间旧手势、惯性回调和连续点击都可能再次进入这里；首个请求完成前
      // 一律拒绝后续请求，避免目标章被覆盖或一次拖动连跳多章。
      const activeTarget = chapterSwitchTargetRef.current;
      if (isChapterSwitchInFlight(activeTarget, chapterIndex, status)) return;
      // 新章节的首帧可能早于上方清锁 effect；事件阶段同步收口，确保用户一看到
      // 正文就能立即反向翻回，不会吞掉这次手势。
      chapterSwitchTargetRef.current = null;
      if (intent === 'direct' && idx !== chapterIndex)
        preserveReaderPosition(chapters[idx]?.id);
      const targetReady = hasUsableChapterContent(
        chapters[idx],
        book?.source?.name,
      );
      if (idx !== chapterIndex) chapterSwitchTargetRef.current = idx;
      setLoadErrorKind('chapter');
      // 失败重试延续原来的阅读方向，不能把尚未消费的“返回末页”清成首页。
      if (idx !== chapterIndex || status !== 'error') {
        pendingLandRef.current =
          getChapterLanding(intent) === 'last' ? 'last' : null;
      }
      activePageSessionRef.current = null;
      cancelPageAnimationRef.current?.();
      lockChapterTurn();
      invalidateWebScrollSync();
      closeReadingChrome();
      if (transitionRef.current) clearTimeout(transitionRef.current);

      const commitChapter = () => {
        transitionRef.current = undefined;
        // 同一章节重试/重开时 chapter.id 不变；显式触发正文加载 effect。
        if (!targetReady) setContentReloadKey(key => key + 1);
        openChapter(bookId, idx, { preservePreviousPosition: false });
      };

      if (idx !== chapterIndex) {
        if (!targetReady && !isOnline) {
          // 离线且无缓存没有可等待的任务，直接切到目标章错误态。
          setStatus('error');
          commitChapter();
          return;
        }
        if (targetReady) {
          // 目标章正文已就绪时直接切换，跳过 32ms loading 遮罩与整表卸载闪动。
          setStatus('ready');
          commitChapter();
          return;
        }
        // 未缓存章节先独立提交等待态，再切章节触发网络加载；否则 React 批处理会让 Loading
        // 与新正文同批出现，用户只能感知到手势失灵和一段主线程停顿。
        setStatus('loading');
        transitionRef.current = setTimeout(
          commitChapter,
          CHAPTER_SWITCH_COMMIT_DELAY,
        );
        return;
      }

      setStatus(targetReady ? 'ready' : isOnline ? 'loading' : 'error');
      commitChapter();
    },
    [
      bookId,
      book?.source?.name,
      chapters,
      chapterIndex,
      closeReadingChrome,
      invalidateWebScrollSync,
      isOnline,
      lockChapterTurn,
      openChapter,
      preserveReaderPosition,
      status,
      total,
    ],
  );

  const loadCurrentChapterNextPage = React.useCallback(() => {
    if (!readerFocused || taskSignal.aborted || !chapter?.nextPageUrl)
      return false;
    if (status === 'loading' || chapterPageLoadInFlightRef.current) return true;
    chapterPageLoadInFlightRef.current = true;
    activePageSessionRef.current = null;
    cancelPageAnimationRef.current?.();
    const tracker = contentRequestTrackerRef.current!;
    const requestToken = tracker.start();
    const resumePosition = chapterTextLength;
    lockChapterTurn();
    invalidateWebScrollSync();
    setLoadErrorKind('nextPage');
    setStatus('loading');
    closeReadingChrome();
    currentOffsetRef.current = resumePosition;
    pendingScrollPositionRef.current = resumePosition;
    pendingScrollPageRef.current = null;
    // 分页章续载只追加正文，不切换目录章节；加载完成后用旧正文末尾偏移定位到新分页开头。
    loadNextPageRef
      .current(bookId, chapterIndex, { signal: taskSignal })
      .then(filled => {
        if (taskSignal.aborted || !tracker.isLatest(requestToken)) return;
        if (filled?.content) {
          currentOffsetRef.current = resumePosition;
          pendingScrollPositionRef.current = resumePosition;
          setStatus('ready');
        } else {
          setStatus('error');
        }
      })
      .catch(error => {
        if (taskSignal.aborted || isAbortError(error)) return;
        console.warn('[ReaderScreen] load chapter next page failed', {
          bookId,
          chapterIndex,
          title: chapter.title,
          url: chapter.nextPageUrl,
          error: error instanceof Error ? error.message : String(error),
        });
        if (tracker.isLatest(requestToken)) setStatus('error');
      })
      .finally(() => {
        chapterPageLoadInFlightRef.current = false;
      });
    return true;
  }, [
    readerFocused,
    taskSignal,
    bookId,
    chapter?.nextPageUrl,
    chapter?.title,
    chapterIndex,
    chapterTextLength,
    closeReadingChrome,
    invalidateWebScrollSync,
    lockChapterTurn,
    status,
  ]);

  // 把横向翻页容器定位到指定页。同章翻页平滑滚动，换章/续读补位用即时定位。
  const scrollToPage = React.useCallback(
    (index: number, smooth: boolean) => {
      const offset = index * viewportWidth;
      cancelPageAnimationRef.current?.();
      cancelPageAnimationRef.current = null;
      // react-native-web 上 FlatList 的 scrollToIndex/scrollToOffset 会静默不滚动，
      // 需要定位真正横向 overflow 的 DOM 节点，scroll-snap 会把落点吸附到整页。
      if (Platform.OS === 'web') {
        const node = findReaderPageScrollNode();
        // RNW 会把 ScrollView DOM 节点的 scrollTo 覆写成 {x,y,animated} 签名，
        // 直接传 DOM 标准的 {left,behavior} 会被忽略，键盘/点击翻页因此不生效。
        if (node) {
          const nativeScrollTo = HTMLElement.prototype.scrollTo as unknown as (
            this: Element,
            options: { left: number; behavior: ScrollBehavior },
          ) => void;
          const writeOffset = (left: number) =>
            nativeScrollTo.call(node, { left, behavior: 'auto' });
          const animate =
            smooth &&
            !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
          // 自己控制动画与结束落点，避免浏览器 smooth-scroll 与强制吸附竞争。
          // 关闭吸附必须同步生效，不能等待 React 的下一次样式提交。
          node.style.scrollSnapType = 'none';
          setSnapEnabled(false);
          markWebProgrammaticScroll(400);
          cancelPageAnimationRef.current = animateReaderPage({
            from: node.scrollLeft,
            to: offset,
            duration: animate ? 180 : 0,
            update: writeOffset,
            complete: () => {
              cancelPageAnimationRef.current = null;
              programmaticPageTargetRef.current = null;
              setPageIndex(index);
              applyCurrentPageMeasurementRef.current();
              markWebProgrammaticScroll(80);
              setSnapEnabled(true);
            },
          });
        }
      } else {
        flatListRef.current?.scrollToOffset({ offset, animated: smooth });
      }
    },
    [markWebProgrammaticScroll, viewportWidth],
  );

  const goToPage = React.useCallback(
    (delta: number) => {
      // 新章节首屏尚未完成原生挂载时，不响应边缘点击、键盘或连续翻页；Loading
      // 消失后再统一开放，避免把用户送到未渲染的虚拟 cell。
      if (
        !pageInteractionReady ||
        activePageSessionRef.current !== pageSessionKey
      )
        return;
      pagePreparationEpochRef.current += 1;
      closeReadingChrome();
      const target = currentPageIndexRef.current + delta;
      if (target < 0) {
        if (chapterIndex > 0) {
          goToChapter(chapterIndex - 1, 'prev');
        }
        return;
      }
      if (target >= pages.length) {
        if (loadCurrentChapterNextPage()) return;
        if (chapterIndex < total - 1) {
          goToChapter(chapterIndex + 1, 'next');
        }
        return;
      }
      programmaticPageTargetRef.current = target;
      currentPageIndexRef.current = target;
      // 请求目标独立累加，正文位置/页码按原生实际 offset 更新，不能把未来目标先写成已读。
      scrollToPage(target, true);
    },
    [
      chapterIndex,
      closeReadingChrome,
      goToChapter,
      loadCurrentChapterNextPage,
      pageInteractionReady,
      pageSessionKey,
      pages,
      scrollToPage,
      total,
    ],
  );

  // 跳转到书签：跨章用 resumeRef 复用换章落点逻辑；同章直接定位到偏移对应页。
  const jumpToBookmark = React.useCallback(
    (chapterId: string, position: number) => {
      const idx = chapters.findIndex(c => c.id === chapterId);
      if (idx < 0) return;
      preserveReaderPosition(chapterId, position);
      // 同章同位置的回跳也要重新定位；不能只依赖 position 变化触发布局 effect。
      // 先清掉旧滚动的延迟回写，防止书签刚跳过去就被上一落点覆盖。
      if (scrollProgressTimerRef.current) {
        clearTimeout(scrollProgressTimerRef.current);
        scrollProgressTimerRef.current = undefined;
      }
      setReadingJumpRequest(request => request + 1);
      setReadingEngaged(true);
      setDrawerOpen(false);
      if (idx !== chapterIndex) {
        resumeRef.current = { chapterId, position };
        goToChapter(idx);
        return;
      }
      if (settings.pageMode === 'page' && pages.length > 0) {
        const target = findPageByOffset(pages, position);
        currentOffsetRef.current = position;
        if (Platform.OS === 'web') setSnapEnabled(target <= 0);
        pendingScrollPageRef.current = target;
        currentPageIndexRef.current = target;
        setPageIndex(target);
      } else if (settings.pageMode === 'scroll') {
        currentOffsetRef.current = position;
        pendingScrollPositionRef.current = position;
        setScrollPosition(position);
      }
    },
    [
      chapters,
      chapterIndex,
      goToChapter,
      pages,
      settings.pageMode,
      preserveReaderPosition,
    ],
  );

  // Web 键盘监听用 ref 取最新 goToPage，避免闭包过期。
  const goToPageRef = React.useRef(goToPage);
  React.useEffect(() => {
    goToPageRef.current = goToPage;
  }, [goToPage]);

  // 换章/重排版后把容器补位到目标页。横向列表在 web 上内容宽度是逐帧铺开的，
  // 过早滚动会被夹到当前最大宽度，故用 rAF 轮询到内容够宽（够到目标页）再定位。
  React.useEffect(() => {
    if (status !== 'ready' || pendingScrollPageRef.current == null) return;
    let rafId = 0;
    let tries = 0;
    const tick = () => {
      const target = pendingScrollPageRef.current;
      if (target == null) return;
      if (Platform.OS === 'web') {
        const node = findReaderPageScrollNode();
        const need = target * viewportWidth;
        if (node && node.scrollWidth >= need + node.clientWidth - 1) {
          pendingScrollPageRef.current = null;
          scrollToPage(target, false);
          // 滚动落定并渲染出目标页后恢复吸附（此时 scrollLeft 已在整页边界，不会跳动）。
          if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
          snapTimerRef.current = setTimeout(() => setSnapEnabled(true), 180);
          return;
        }
        if (tries++ < 60) {
          rafId = requestAnimationFrame(tick);
        } else {
          pendingScrollPageRef.current = null;
          setSnapEnabled(true);
        }
      } else {
        pendingScrollPageRef.current = null;
        scrollToPage(target, false);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    status,
    pageIndex,
    pages.length,
    scrollToPage,
    viewportWidth,
    readingJumpRequest,
  ]);

  const updateScrollMetrics = React.useCallback(
    (next: Partial<typeof scrollMetrics>) => {
      if (activeScrollSessionRef.current !== scrollMeasurementKey) return;
      setScrollMetrics(prev => {
        if (activeScrollSessionRef.current !== scrollMeasurementKey)
          return prev;
        // 正文或排版变化时先丢弃旧测量，避免旧短章高度让新正文首帧误判为已读完。
        const base =
          prev.measurementKey === scrollMeasurementKey
            ? prev
            : {
                measurementKey: scrollMeasurementKey,
                contentHeight: 0,
                viewportHeight: 0,
              };
        const merged = {
          ...base,
          ...next,
          measurementKey: scrollMeasurementKey,
        };
        return prev.contentHeight === merged.contentHeight &&
          prev.viewportHeight === merged.viewportHeight &&
          prev.measurementKey === merged.measurementKey
          ? prev
          : merged;
      });
    },
    [scrollMeasurementKey],
  );

  React.useEffect(() => {
    if (
      status !== 'ready' ||
      settings.pageMode !== 'scroll' ||
      scrollMetrics.measurementKey !== scrollMeasurementKey ||
      pendingScrollPositionRef.current == null ||
      scrollMetrics.contentHeight <= 0 ||
      scrollMetrics.viewportHeight <= 0
    ) {
      return;
    }
    const position = pendingScrollPositionRef.current;
    const rafId = requestAnimationFrame(() => {
      // rAF 取消或旧布局晚到时，保留未消费落点；只有当前容器真正滚动时才清除。
      if (
        activeScrollSessionRef.current !== scrollMeasurementKey ||
        pendingScrollPositionRef.current !== position
      )
        return;
      const y = readingPositionToScrollOffset({
        position,
        contentHeight: scrollMetrics.contentHeight,
        viewportHeight: scrollMetrics.viewportHeight,
        contentLength: chapterTextLength,
      });
      pendingScrollPositionRef.current = null;
      scrollViewRef.current?.scrollToOffset({ offset: y, animated: false });
    });
    return () => cancelAnimationFrame(rafId);
  }, [
    chapterTextLength,
    scrollMetrics.contentHeight,
    scrollMetrics.measurementKey,
    scrollMetrics.viewportHeight,
    scrollMeasurementKey,
    readingJumpRequest,
    settings.pageMode,
    status,
  ]);

  React.useEffect(() => {
    if (
      status !== 'ready' ||
      settings.pageMode !== 'scroll' ||
      scrollMetrics.measurementKey !== scrollMeasurementKey ||
      scrollMetrics.contentHeight <= 0 ||
      scrollMetrics.viewportHeight <= 0 ||
      scrollMetrics.contentHeight > scrollMetrics.viewportHeight ||
      chapterTextLength <= 0
    ) {
      return;
    }
    // 一屏内完整可见的短章通常不会触发 onScroll；测量完成后主动同步一次，
    // 让进度语义与用户实际已经看到整章保持一致。
    const position = scrollOffsetToReadingPosition({
      scrollY: 0,
      contentHeight: scrollMetrics.contentHeight,
      viewportHeight: scrollMetrics.viewportHeight,
      contentLength: chapterTextLength,
    });
    currentOffsetRef.current = position;
    setScrollPosition(prev => (prev === position ? prev : position));
  }, [
    chapterTextLength,
    scrollMetrics.contentHeight,
    scrollMetrics.measurementKey,
    scrollMetrics.viewportHeight,
    scrollMeasurementKey,
    settings.pageMode,
    status,
  ]);

  const handleScrollModeScroll = React.useCallback(
    (event: { nativeEvent: { contentOffset: { y: number } } }) => {
      // 首帧常先上报 offset=0。恢复定位前消费它会清掉保存的字符偏移；尚未测量
      // 或已卸载的容器事件同样不能参与进度换算。
      if (
        activeScrollSessionRef.current !== scrollMeasurementKey ||
        scrollMetrics.measurementKey !== scrollMeasurementKey ||
        pendingScrollPositionRef.current != null ||
        scrollMetrics.contentHeight <= 0 ||
        scrollMetrics.viewportHeight <= 0
      )
        return;
      const position = scrollOffsetToReadingPosition({
        scrollY: event.nativeEvent.contentOffset.y,
        contentHeight: scrollMetrics.contentHeight,
        viewportHeight: scrollMetrics.viewportHeight,
        contentLength: chapterTextLength,
      });
      currentOffsetRef.current = position;
      if (scrollProgressTimerRef.current) {
        clearTimeout(scrollProgressTimerRef.current);
      }
      scrollProgressTimerRef.current = setTimeout(() => {
        if (activeScrollSessionRef.current !== scrollMeasurementKey) return;
        scrollProgressTimerRef.current = undefined;
        setScrollPosition(prev => (prev === position ? prev : position));
      }, 120);
    },
    [
      chapterTextLength,
      scrollMetrics.contentHeight,
      scrollMetrics.measurementKey,
      scrollMetrics.viewportHeight,
      scrollMeasurementKey,
    ],
  );

  const flushScrollModeProgress = React.useCallback(() => {
    if (activeScrollSessionRef.current !== scrollMeasurementKey) return;
    if (scrollProgressTimerRef.current) {
      clearTimeout(scrollProgressTimerRef.current);
      scrollProgressTimerRef.current = undefined;
    }
    const position = currentOffsetRef.current;
    setScrollPosition(prev => (prev === position ? prev : position));
  }, [scrollMeasurementKey]);

  const persistPendingScrollRef = React.useRef<() => void>(() => {});
  persistPendingScrollRef.current = () => {
    if (
      !readingEngaged ||
      drawerOpen ||
      !chapter ||
      activeScrollSessionRef.current !== scrollMeasurementKey ||
      pendingScrollPositionRef.current != null ||
      currentOffsetRef.current === scrollPosition
    )
      return;
    // 离开/切后台时没有机会再等 120ms 节流和 React effect，直接同步写入 atom，
    // 根持久化随后才能保存最后一次实际滚动位置；旧章/恢复中的容器不得提交。
    const position = currentOffsetRef.current;
    updateProgressRef.current(
      bookId,
      calculateReadingProgress({
        chapterIndex,
        totalChapters: total,
        chapterFraction:
          chapterTextLength > 0 ? position / chapterTextLength : 0,
        hasRemainingPages: !!chapter.nextPageUrl,
      }),
      chapter.id,
      position,
    );
  };

  React.useEffect(() => {
    const persist = () => persistPendingScrollRef.current();
    const removeBeforeExit = navigation.addListener?.('beforeRemove', persist);
    const subscription =
      Platform.OS !== 'web'
        ? AppState.addEventListener('change', state => {
            if (state === 'inactive' || state === 'background') persist();
          })
        : null;
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') persist();
    };
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      persist();
      activeScrollSessionRef.current = null;
      removeBeforeExit?.();
      subscription?.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [navigation]);

  React.useLayoutEffect(() => {
    // 页面/正文会话变化时取消上一章的节流回写，防止快速切章后旧 position 重入。
    return () => {
      if (scrollProgressTimerRef.current) {
        clearTimeout(scrollProgressTimerRef.current);
        scrollProgressTimerRef.current = undefined;
      }
    };
  }, [scrollMeasurementKey, settings.pageMode, status]);

  React.useEffect(() => {
    if (Platform.OS !== 'web' || settings.pageMode !== 'page') return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const editing =
        !!target?.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
        ) ||
        (!!target?.closest('button, [role="button"]') &&
          !target?.closest('[data-testid="reader-page-list"]'));
      const delta = getReaderKeyTurn(
        e,
        editing ||
          drawerOpen ||
          settingsOpen ||
          backgroundOpen ||
          !!excerptDraft,
      );
      if (delta == null) return;
      e.preventDefault();
      e.stopPropagation();
      goToPageRef.current(delta);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [
    settings.pageMode,
    drawerOpen,
    settingsOpen,
    backgroundOpen,
    excerptDraft,
  ]);

  // 安卓硬件返回键：优先关闭已打开的浮层（背景工作台 / 设置面板 / 目录抽屉 / 工具栏），
  // 都关闭后才交回导航栈退出阅读页，符合安卓返回习惯。
  React.useEffect(() => {
    if (Platform.OS !== 'android') return;
    const onBack = () => {
      if (excerptDraft) {
        closeExcerptDraft();
        return true;
      }
      if (backgroundOpen) {
        closeBackgroundStudio();
        return true;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return true;
      }
      if (drawerOpen) {
        closeDrawerAndStartReading();
        return true;
      }
      if (isToolbarVisible) {
        setToolbarVisible(false);
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [
    backgroundOpen,
    closeBackgroundStudio,
    closeDrawerAndStartReading,
    excerptDraft,
    closeExcerptDraft,
    settingsOpen,
    drawerOpen,
    isToolbarVisible,
    setToolbarVisible,
  ]);

  const handlePagedReaderPress = React.useCallback(
    (event: any) => {
      if (Date.now() < suppressPagePressUntilRef.current) return;
      // 带长按摘抄的 Text 会成为独立响应节点，轻触正文时必须主动复用页级点击路由；
      // 同时停止冒泡，避免 Text 与外层 Pressable 各切换一次，最终看起来像工具栏没有响应。
      event?.stopPropagation?.();
      const nativeEvent = event?.nativeEvent ?? {};
      if (!nativeTapTrackerRef.current.consume(nativeEvent, pageSessionKey))
        return;
      const pageX = nativeEvent.pageX;
      const windowGutter = Math.max(0, (winDims.width - viewportWidth) / 2);
      const x =
        typeof pageX === 'number'
          ? pageX - windowGutter
          : typeof nativeEvent.locationX === 'number'
          ? nativeEvent.locationX
          : viewportWidth / 2;

      if (x < viewportWidth * PAGE_TURN_EDGE_RATIO) {
        goToPage(-1);
      } else if (x > viewportWidth * (1 - PAGE_TURN_EDGE_RATIO)) {
        goToPage(1);
      } else {
        toggleToolbar();
      }
    },
    [goToPage, toggleToolbar, viewportWidth, winDims.width, pageSessionKey],
  );

  const handleScrollReaderTextPress = React.useCallback(
    (event: any) => {
      // 滚动模式没有左右点击翻页；正文轻触仅负责稳定显示/隐藏阅读工具栏。
      event?.stopPropagation?.();
      toggleToolbar();
    },
    [toggleToolbar],
  );

  const applyCurrentPageMeasurement = React.useCallback(
    (allowHeightFallback = false) => {
      const item = pages[currentPageIndexRef.current];
      const measurements = pageBodyMeasurementsRef.current;
      // 预挂载前后页的 onLayout 只缓存测量；校正必须针对当前页，并等拖动/惯性/
      // 点击动画落定后执行，否则旧页重分页会把正在阅读的页首向前挪并打断翻页。
      if (
        !item ||
        bodyLayoutKeyRef.current !== bodyLayoutKey ||
        activePageSessionRef.current !== pageSessionKey ||
        chapterTurnGestureRef.current.dragging ||
        pageMomentumReleasedAtRef.current != null ||
        programmaticPageTargetRef.current != null
      )
        return;
      const pendingHeading = pendingHeadingLayoutRef.current;
      if (item.showHeader && pendingHeading?.key === headingLayoutKey) {
        pendingHeadingLayoutRef.current = null;
        if (
          headingLayout?.key !== headingLayoutKey ||
          headingLayout.height !== pendingHeading.height
        ) {
          setHeadingLayout(pendingHeading);
          return;
        }
      }
      const availableHeight = item.showHeader
        ? pageMetrics.firstBodyHeight
        : pageMetrics.bodyHeight;
      const nativeMeasurements = nativePageLinesRef.current;
      const nativeBlocks = item.blocks.map(block => ({
        block,
        measured: nativeMeasurements.blocks.get(block.startOffset),
      }));
      const nativeEnd =
        nativeMeasurements.mountKey === pageMountKey &&
        nativeBlocks.every(
          ({ block, measured: native }) => native?.text === block.text,
        )
          ? getNativePageEndOffset({
              blocks: nativeBlocks.map(({ block, measured: native }) => ({
                block,
                lines: native!.lines,
              })),
              availableHeight,
              paraGap: pageMetrics.paraGap,
            })
          : null;
      if (nativeEnd != null && nativeEnd > item.startOffset) {
        const lastBlock = item.blocks[item.blocks.length - 1];
        const currentEnd =
          lastBlock.startOffset +
          Array.from(lastBlock.text.replace(/\n/g, '').replace(/^　　/, ''))
            .length;
        // 正文换了但容器高度未变时，iOS 不重发 onLayout；原生行自身即可决定页尾。
        if (
          nativeEnd >= currentEnd ||
          pageEndOffsets[item.startOffset] === nativeEnd
        )
          return;
        setBodyLayoutCorrection(previous => ({
          key: bodyLayoutKey,
          byOffset: previous.key === bodyLayoutKey ? previous.byOffset : {},
          endsByOffset: {
            ...(previous.key === bodyLayoutKey ? previous.endsByOffset : {}),
            [item.startOffset]: nativeEnd,
          },
        }));
        return;
      }
      if (measurements.mountKey !== pageMountKey) return;
      const measured = measurements.heights.get(item.startOffset);
      // 别页校正不会让尺寸未变的原生 View 重发 onLayout。保留相同排版、相同正文的
      // 预挂载测量；正文已被拆短时必须等新测量，不能反复套用旧页高继续删行。
      if (
        !measured ||
        measured.page.blocks.length !== item.blocks.length ||
        !measured.page.blocks.every(
          (block, index) =>
            block.startOffset === item.blocks[index].startOffset &&
            block.text === item.blocks[index].text,
        )
      )
        return;
      const height = measured.height;
      if (Math.ceil(height - availableHeight) <= 1) return;
      // onLayout 与 onTextLayout 的到达顺序不固定，留一帧收齐原生行，优先精确截在行尾。
      // 不支持文字测量的平台仍用原有高度兜底，不阻塞阅读。
      if (!allowHeightFallback) {
        if (measurementFrameRef.current == null)
          measurementFrameRef.current = requestAnimationFrame(() => {
            measurementFrameRef.current = null;
            applyCurrentPageMeasurementRef.current(true);
          });
        return;
      }
      const estimatedHeight = item.blocks.reduce(
        (sum, block, index) =>
          sum +
          block.text.split('\n').length * pageMetrics.lineHeight +
          (index === 0 ? 0 : pageMetrics.paraGap),
        0,
      );
      const previousCorrection = pageHeightCorrections[item.startOffset] ?? 0;
      const correction = calculatePageHeightCorrection({
        actualHeight: height,
        estimatedHeight,
        availableHeight,
        previousCorrection,
      });
      if (correction <= previousCorrection) return;
      setBodyLayoutCorrection(previous => ({
        key: bodyLayoutKey,
        endsByOffset:
          previous.key === bodyLayoutKey ? previous.endsByOffset : {},
        byOffset: {
          ...(previous.key === bodyLayoutKey ? previous.byOffset : {}),
          [item.startOffset]: correction,
        },
      }));
    },
    [
      bodyLayoutKey,
      pageSessionKey,
      pageMountKey,
      pages,
      pageHeightCorrections,
      pageEndOffsets,
      pageMetrics.firstBodyHeight,
      pageMetrics.bodyHeight,
      pageMetrics.lineHeight,
      pageMetrics.paraGap,
      headingLayout,
      headingLayoutKey,
    ],
  );
  applyCurrentPageMeasurementRef.current = applyCurrentPageMeasurement;

  React.useEffect(
    () => () => {
      if (measurementFrameRef.current != null)
        cancelAnimationFrame(measurementFrameRef.current);
    },
    [],
  );

  const handlePageTextLayout = React.useCallback(
    (
      startOffset: number,
      text: string,
      sessionKey: string,
      lines: NativeReaderLine[],
    ) => {
      if (activePageSessionRef.current !== sessionKey) return;
      if (nativePageLinesRef.current.mountKey !== pageMountKey)
        nativePageLinesRef.current = {
          mountKey: pageMountKey,
          blocks: new Map(),
        };
      const blocks = nativePageLinesRef.current.blocks;
      blocks.set(startOffset, { text, lines });
      if (blocks.size > 80) blocks.delete(blocks.keys().next().value!);
      applyCurrentPageMeasurementRef.current();
    },
    [pageMountKey],
  );

  const handlePageBodyLayout = React.useCallback(
    (item: ReaderPageData, sessionKey: string, height: number) => {
      if (
        bodyLayoutKeyRef.current !== bodyLayoutKey ||
        activePageSessionRef.current !== sessionKey ||
        height <= 0
      )
        return;
      if (pageBodyMeasurementsRef.current.mountKey !== pageMountKey) {
        pageBodyMeasurementsRef.current = {
          mountKey: pageMountKey,
          heights: new Map(),
        };
      }
      const heights = pageBodyMeasurementsRef.current.heights;
      heights.set(item.startOffset, { page: item, height });
      // 仅保留当前虚拟窗口附近的测量，避免长章节累计所有页面记录。
      if (heights.size > 12) heights.delete(heights.keys().next().value!);
      applyCurrentPageMeasurement();
    },
    [bodyLayoutKey, pageMountKey, applyCurrentPageMeasurement],
  );

  const renderPage = React.useCallback(
    ({ item, index }: { item: ReaderPageData; index: number }) => {
      const isLastPage = index === pages.length - 1;

      return (
        <View
          style={[
            styles.pagePanel,
            {
              width: viewportWidth,
              paddingTop: readerTopPadding,
              paddingBottom: readerBottomPadding,
              paddingHorizontal: readerColumn.paddingH,
            },
            WEB_SNAP_ITEM,
          ]}
        >
          <Pressable
            testID={`reader-page-${index}`}
            accessibilityRole="button"
            accessibilityLabel="阅读正文，点击左侧或右侧翻页，点击中间显示工具栏"
            onPress={handlePagedReaderPress}
            // 底层背景图由外层容器单次绘制，Pressable 只承载正文和翻页点击，避免重复全屏图开销。
            style={styles.pagePressTarget}
          >
            {item.showHeader && (
              <View
                testID="reader-chapter-heading"
                onLayout={handleHeadingLayout}
              >
                <Text
                  style={[
                    styles.chapterTitle,
                    {
                      fontSize: display.titleSize,
                      lineHeight: chapterTitleLineHeight,
                      color: display.theme.text,
                    },
                  ]}
                >
                  {chapter?.title || book?.title}
                </Text>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={[styles.chapterMeta, { color: display.theme.sub }]}
                >
                  {book?.title} · {book?.author}
                </Text>
              </View>
            )}
            {item.blocks.length === 0 ? (
              <Text
                style={{
                  fontFamily: bodyFont,
                  fontSize: display.fontSize,
                  lineHeight: display.fontSize * display.lineHeight,
                  color: display.theme.text,
                  textAlign: 'justify',
                }}
              >
                本章暂无内容
              </Text>
            ) : (
              <View
                testID="reader-page-body"
                style={styles.pageBody}
                onLayout={event =>
                  handlePageBodyLayout(
                    item,
                    pageSessionKey,
                    event.nativeEvent.layout.height,
                  )
                }
              >
                {/* 每段独立成块，块间留段间距；页首续段不留间距。 */}
                {item.blocks.map((block, i) => (
                  <Text
                    key={block.startOffset}
                    testID="reader-page-text"
                    onTextLayout={event =>
                      handlePageTextLayout(
                        block.startOffset,
                        block.text,
                        pageSessionKey,
                        event.nativeEvent.lines,
                      )
                    }
                    // 正文长按用于摘抄，但普通轻触仍应只交给页级点击区处理；
                    // 关闭 iOS 的文字按压高亮，避免轻触正文时误以为已触发划线/摘抄。
                    suppressHighlighting
                    onPress={handlePagedReaderPress}
                    onLongPress={event => {
                      event.stopPropagation();
                      openExcerptDraft(block.text, block.startOffset);
                    }}
                    style={{
                      fontFamily: bodyFont,
                      fontSize: display.fontSize,
                      lineHeight: display.fontSize * display.lineHeight,
                      color: display.theme.text,
                      textAlign: 'justify',
                      marginTop: i === 0 ? 0 : display.paraGap,
                      backgroundColor: isExcerptRange(
                        block.startOffset,
                        block.startOffset + countCodePoints(block.text, true),
                      )
                        ? 'rgba(202,154,70,.18)'
                        : 'transparent',
                    }}
                  >
                    {
                      // 分页器保存的换行只用于计算页高，不能作为正文硬换行渲染。
                      // iOS 会把每个硬换行都视为段落末行，导致两端对齐失效，
                      // 尤其在 31 等字号下表现为右侧残留一块明显空白。
                      block.text.replace(/\n/g, '')
                    }
                  </Text>
                ))}
              </View>
            )}
            {isLastPage && (
              <Text style={[styles.pageEndText, { color: display.theme.sub }]}>
                {chapter?.nextPageUrl ? '本页完' : '本章完'}
              </Text>
            )}
          </Pressable>
        </View>
      );
    },
    [
      book?.author,
      book?.title,
      bodyFont,
      chapter?.title,
      chapter?.nextPageUrl,
      display.fontSize,
      display.lineHeight,
      display.paraGap,
      display.theme.sub,
      display.theme.text,
      display.titleSize,
      chapterTitleLineHeight,
      handleHeadingLayout,
      handlePageTextLayout,
      handlePageBodyLayout,
      pageSessionKey,
      handlePagedReaderPress,
      isExcerptRange,
      pages.length,
      openExcerptDraft,
      readerColumn.paddingH,
      readerBottomPadding,
      readerTopPadding,
      viewportWidth,
    ],
  );

  const getPageLayout = React.useCallback(
    (_: ArrayLike<ReaderPageData> | null | undefined, index: number) => ({
      length: viewportWidth,
      offset: viewportWidth * index,
      index,
    }),
    [viewportWidth],
  );

  const handlePageMomentumEnd = React.useCallback(
    (event: { nativeEvent: { contentOffset: { x: number } } }) => {
      if (
        activePageSessionRef.current !== pageSessionKey ||
        !pageInteractionReady
      )
        return;
      const releasedAt = pageMomentumReleasedAtRef.current;
      pageMomentumReleasedAtRef.current = null;
      if (releasedAt != null && Date.now() - releasedAt > 800) {
        devInfo('[ReaderPerf] delayed momentum end', {
          chapterId: chapter?.id,
          delayMs: Date.now() - releasedAt,
        });
      }
      const raw = Math.round(event.nativeEvent.contentOffset.x / viewportWidth);
      const next = Math.max(0, Math.min(pages.length - 1, raw));
      // 连点翻页期间前一个动画可能迟到；只有当前目标的落定事件能提交页码。
      if (
        programmaticPageTargetRef.current != null &&
        programmaticPageTargetRef.current !== next
      )
        return;
      programmaticPageTargetRef.current = null;
      lastPageSettledAtRef.current = Date.now();
      displayedPageIndexRef.current = next;
      currentOffsetRef.current = pages[next]?.startOffset ?? 0;
      currentPageIndexRef.current = next;
      setPageIndex(next);
      applyCurrentPageMeasurementRef.current();
    },
    [chapter?.id, pageInteractionReady, pageSessionKey, pages, viewportWidth],
  );

  const syncDisplayedPageByScrollOffset = React.useCallback(
    (offsetX: number) => {
      if (activePageSessionRef.current !== pageSessionKey) return;
      const next = Math.max(
        0,
        Math.min(pages.length - 1, Math.round(offsetX / viewportWidth)),
      );
      if (displayedPageIndexRef.current === next) return;
      displayedPageIndexRef.current = next;
      currentOffsetRef.current = pages[next]?.startOffset ?? 0;
      // 只提交当前实际显示的页，不覆盖尚在累加的点击目标，避免快点时退回旧目标。
      setPageIndex(next);
    },
    [pageSessionKey, pages, viewportWidth],
  );

  const syncPageByScrollOffset = React.useCallback(
    (offsetX: number) => {
      if (activePageSessionRef.current !== pageSessionKey) return;
      const raw = Math.round(offsetX / viewportWidth);
      const next = Math.max(0, Math.min(pages.length - 1, raw));
      if (currentPageIndexRef.current === next) return;
      currentOffsetRef.current = pages[next]?.startOffset ?? 0;
      currentPageIndexRef.current = next;
      setPageIndex(next);
    },
    [pageSessionKey, pages, viewportWidth],
  );

  const tryTurnChapterFromGesture = React.useCallback(
    (offsetX: number, releaseVelocityX = 0) => {
      if (
        activePageSessionRef.current !== pageSessionKey ||
        !pageInteractionReady
      )
        return false;
      const gesture = chapterTurnGestureRef.current;
      if (!canHandleBoundaryTurnGesture(gesture, chapter?.id)) return false;

      const turn = getBoundaryTurn({
        offsetX,
        // 只允许“从边界页开始”的手势跨章，避免一次长距离拖动从倒数第二页
        // 直接穿过末页并继续切到下一章。
        pageIndex: gesture.startPageIndex,
        pagesLength: pages.length,
        viewportWidth,
        chapterIndex,
        totalChapters: chapter?.nextPageUrl ? total + 1 : total,
        locked: chapterTurnLockRef.current,
        threshold: CHAPTER_TURN_THRESHOLD,
        releaseVelocityX,
        velocityThreshold: CHAPTER_TURN_VELOCITY_THRESHOLD,
      });
      if (!turn) return false;

      // 先同步消费手势再触发任何状态更新，保证同一批 onScroll/onScrollEndDrag
      // 即使连续到达，也只有第一个事件能进入切章路径。
      gesture.consumed = true;
      gesture.dragging = false;
      lockChapterTurn();
      if (turn === 'prev') {
        goToChapter(chapterIndex - 1, 'prev');
      } else if (!loadCurrentChapterNextPage()) {
        goToChapter(chapterIndex + 1, 'next');
      }
      return true;
    },
    [
      chapter?.id,
      chapter?.nextPageUrl,
      chapterIndex,
      chapterTurnLockRef,
      goToChapter,
      loadCurrentChapterNextPage,
      lockChapterTurn,
      pages.length,
      pageSessionKey,
      pageInteractionReady,
      total,
      viewportWidth,
    ],
  );

  useWebReaderGestures({
    sessionKey: pageSessionKey,
    enabled:
      settings.pageMode === 'page' &&
      pageInteractionReady &&
      !drawerOpen &&
      !settingsOpen &&
      !backgroundOpen &&
      !excerptDraft,
    pagesLength: pages.length,
    currentPageIndexRef,
    suppressPressUntilRef: suppressPagePressUntilRef,
    onTurn: goToPage,
    onUserScroll: () => {
      cancelPageAnimationRef.current?.();
      cancelPageAnimationRef.current = null;
      programmaticPageTargetRef.current = null;
      pagePreparationEpochRef.current += 1;
      markUserWebScroll();
      setSnapEnabled(true);
      const node = findReaderPageScrollNode();
      if (node) syncPageByScrollOffset(node.scrollLeft);
    },
  });

  const handlePageScroll = React.useCallback(
    (event: { nativeEvent: { contentOffset: { x: number } } }) => {
      if (activePageSessionRef.current !== pageSessionKey) return;
      const x = event.nativeEvent.contentOffset.x;
      if (Platform.OS === 'web') {
        if (webProgrammaticScrollRef.current) return;
        const scheduledEpoch = webScrollEpochRef.current;
        if (webScrollIdleRef.current) clearTimeout(webScrollIdleRef.current);
        // Web 端滑动期间只记录最后落点，等浏览器惯性 + scroll-snap 落定后再同步页码，避免高频 setState 影响滚动性能。
        webScrollIdleRef.current = setTimeout(() => {
          if (
            webProgrammaticScrollRef.current ||
            isStaleScrollSync(scheduledEpoch, webScrollEpochRef.current)
          ) {
            return;
          }
          syncPageByScrollOffset(x);
        }, 80);
        return;
      }

      // 程序快翻时页码跟随真实 offset，不能一直显示连点前的旧页；手动拖动仍待吸附落定，避免回弹抖号。
      if (programmaticPageTargetRef.current != null)
        syncDisplayedPageByScrollOffset(x);
      tryTurnChapterFromGesture(x);
    },
    [
      pageSessionKey,
      syncPageByScrollOffset,
      syncDisplayedPageByScrollOffset,
      tryTurnChapterFromGesture,
      webProgrammaticScrollRef,
      webScrollEpochRef,
      webScrollIdleRef,
    ],
  );

  const cachedChapterIdSet = React.useMemo(() => {
    if (!isOnline) return null;
    const set = new Set<string>();
    const sourceName = book?.source?.name;
    for (const c of chapters) {
      if (hasUsableChapterContent(c, sourceName)) {
        set.add(c.id);
      }
    }
    return set;
  }, [book?.source?.name, chapters, isOnline]);

  const handleTocSelect = React.useCallback(
    (idx: number) => goToChapter(idx),
    [goToChapter],
  );

  const renderTocItem = React.useCallback(
    ({ item: { c, idx } }: { item: DrawerChapterItem }) => (
      <ReaderTocRow
        chapter={c}
        idx={idx}
        isCur={idx === chapterIndex}
        isCached={cachedChapterIdSet ? cachedChapterIdSet.has(c.id) : false}
        isOnline={isOnline}
        sheetInk={display.chrome.sheetInk}
        sheetSub={display.chrome.sheetSub}
        onSelect={handleTocSelect}
      />
    ),
    [
      cachedChapterIdSet,
      chapterIndex,
      display.chrome.sheetInk,
      display.chrome.sheetSub,
      handleTocSelect,
      isOnline,
    ],
  );

  const scrollParagraphGroups = React.useMemo<ScrollParagraphGroup[]>(() => {
    if (paragraphs.length === 0) return [];
    const groups: ScrollParagraphGroup[] = [];
    let logicalPosition = 0;
    for (let i = 0; i < paragraphs.length; i += SCROLL_PARAGRAPH_GROUP_SIZE) {
      const items: ScrollParagraphEntry[] = [];
      for (
        let j = i;
        j < Math.min(i + SCROLL_PARAGRAPH_GROUP_SIZE, paragraphs.length);
        j++
      ) {
        const text = paragraphs[j];
        const length = countCodePoints(text);
        items.push({
          index: j,
          text,
          position: logicalPosition,
          length,
        });
        logicalPosition += length;
      }
      groups.push({ key: `pg-${i}`, items });
    }
    return groups;
  }, [paragraphs]);

  const renderScrollParagraphGroup = React.useCallback(
    ({ item }: { item: ScrollParagraphGroup }) => (
      <ScrollParagraphGroupRow
        group={item}
        bodyFont={bodyFont}
        fontSize={display.fontSize}
        lineHeight={display.fontSize * display.lineHeight}
        paraGap={display.paraGap}
        textColor={display.theme.text}
        isExcerptRange={isExcerptRange}
        onToggleToolbar={toggleToolbar}
        onTextPress={handleScrollReaderTextPress}
        onExcerptLongPress={openExcerptDraft}
      />
    ),
    [
      bodyFont,
      display.fontSize,
      display.lineHeight,
      display.paraGap,
      display.theme.text,
      handleScrollReaderTextPress,
      isExcerptRange,
      openExcerptDraft,
      toggleToolbar,
    ],
  );

  const handleBack = () => {
    // 阅读页返回必须保持原导航栈语义：从详情进入回详情，从书架进入回书架；无历史栈时再兜底到详情页。
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('BookDetail', { bookId });
  };

  if (!book) {
    return (
      <View style={[styles.missingBook, { backgroundColor: display.theme.bg }]}>
        <Icon name="menu-book" size={40} color={display.theme.sub} />
        <Text
          accessibilityRole="header"
          style={[styles.missingBookTitle, { color: display.theme.text }]}
        >
          无法打开这本书
        </Text>
        <Text style={[styles.missingBookMessage, { color: display.theme.sub }]}>
          书籍可能已被移到回收站，返回书架后可重新选择。
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回书架"
          onPress={() =>
            navigation.navigate('MainTabs', { screen: 'Bookshelf' })
          }
          style={[styles.missingBookButton, { backgroundColor: NOVEL_ACCENT }]}
        >
          <Text style={styles.missingBookButtonText}>返回书架</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={[styles.container, { backgroundColor: display.theme.bg }]}
      onLayout={e => {
        const { width, height } = e.nativeEvent.layout;
        setLayout(prev =>
          prev && prev.w === width && prev.h === height
            ? prev
            : { w: width, h: height },
        );
      }}
    >
      {READER_BACKGROUND_ARTWORK[activeThemeKey] && (
        <Image
          source={READER_BACKGROUND_ARTWORK[activeThemeKey]!}
          // 统一在页面底层单次绘制纹理，避免翻页模式下每个分页 cell 重复挂载全屏原画。
          resizeMode="stretch"
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: getReaderArtworkOpacity(
                activeThemeKey,
                activeBackgroundOpacity,
              ),
            },
          ]}
        />
      )}
      {status === 'ready' &&
        (settings.pageMode === 'page' ? (
          <>
            <FlatList
              // 真正的排版变化才重建列表；页高校正保留当前原生滚动层，避免闪动与短暂吞点击。
              key={pageMountKey}
              ref={flatListRef}
              testID="reader-page-list"
              data={pages}
              renderItem={renderPage}
              keyExtractor={item => item.key}
              horizontal
              scrollEnabled={pageInteractionReady}
              pagingEnabled={Platform.OS !== 'web'}
              style={[
                StyleSheet.absoluteFill,
                WEB_SNAP_CONTAINER,
                Platform.OS === 'web' && !snapEnabled
                  ? ({ scrollSnapType: 'none' } as any)
                  : null,
              ]}
              showsHorizontalScrollIndicator={false}
              // 新章首批至少铺好 3 页，并在一帧内补齐前后页；否则连续快速翻页
              // 会先抵达尚未挂载的 cell，短暂看到空白。
              initialNumToRender={3}
              maxToRenderPerBatch={4}
              updateCellsBatchingPeriod={16}
              windowSize={5}
              // 页面内有绝对定位的边缘原画；iOS 开启裁剪会误删这类子视图，
              // 5 页文本窗口内存增量可控，关闭裁剪可避免正文被误清空。
              removeClippedSubviews={false}
              getItemLayout={getPageLayout}
              initialScrollIndex={pageRenderTargetIndex}
              viewabilityConfig={pageViewabilityConfigRef.current}
              onViewableItemsChanged={onPageViewableItemsChanged}
              // iOS ScrollView 在动画期间会捕获后续触摸，导致子 Text/Pressable 不触发 onPress。
              // 仅补偿未移动的短点击；拖动、长按、多指和旧排版事件均不参与补偿。
              onTouchStart={
                Platform.OS === 'ios'
                  ? event =>
                      nativeTapTrackerRef.current.start(
                        event.nativeEvent,
                        programmaticPageTargetRef.current != null ||
                          Date.now() - lastPageSettledAtRef.current < 32,
                        pageSessionKey,
                      )
                  : undefined
              }
              onTouchMove={
                Platform.OS === 'ios'
                  ? event => nativeTapTrackerRef.current.move(event.nativeEvent)
                  : undefined
              }
              onTouchCancel={
                Platform.OS === 'ios'
                  ? () => nativeTapTrackerRef.current.cancel()
                  : undefined
              }
              onTouchEnd={
                Platform.OS === 'ios'
                  ? event => {
                      if (
                        nativeTapTrackerRef.current.shouldRecover(
                          event.nativeEvent,
                          pageSessionKey,
                        )
                      ) {
                        handlePagedReaderPress(event);
                      }
                    }
                  : undefined
              }
              onScrollBeginDrag={event => {
                if (
                  activePageSessionRef.current !== pageSessionKey ||
                  !pageInteractionReady
                )
                  return;
                nativeTapTrackerRef.current.cancel();
                cancelPageAnimationRef.current?.();
                cancelPageAnimationRef.current = null;
                programmaticPageTargetRef.current = null;
                setSnapEnabled(true);
                // 用户交互优先级最高：终止尚未完成的相邻章节分片预分页。
                pagePreparationEpochRef.current += 1;
                pageMomentumReleasedAtRef.current = null;
                markUserWebScroll();
                if (Platform.OS !== 'web') {
                  // 连续翻页可能在上一段惯性尚未结束时开始；先按原生实际 offset
                  // 补齐页码和逻辑位置，避免后续重定位仍拿到上一页（常见是章首页）。
                  syncPageByScrollOffset(event.nativeEvent.contentOffset.x);
                }
                // 新的用户拖动才重新武装跨章能力。自动滚动、上一手势的惯性以及
                // 换章后的迟到事件都不会自行解锁。
                chapterTurnGestureRef.current = {
                  chapterId: chapter?.id,
                  startPageIndex: currentPageIndexRef.current,
                  dragging: true,
                  consumed: false,
                };
                unlockChapterTurn();
                setToolbarVisible(false);
              }}
              onScrollEndDrag={event => {
                if (activePageSessionRef.current !== pageSessionKey) return;
                let turnedChapter = false;
                if (Platform.OS !== 'web') {
                  const nativeVelocity = event.nativeEvent.velocity?.x ?? 0;
                  // Android 上报的是手指速度，方向与内容滚动相反；iOS 上报内容速度。
                  const releaseVelocity =
                    Platform.OS === 'android'
                      ? -nativeVelocity
                      : nativeVelocity;
                  turnedChapter = tryTurnChapterFromGesture(
                    event.nativeEvent.contentOffset.x,
                    releaseVelocity,
                  );
                  if (!turnedChapter) {
                    pageMomentumReleasedAtRef.current = Date.now();
                  }
                }
                const gesture = chapterTurnGestureRef.current;
                if (gesture.chapterId === chapter?.id) {
                  gesture.dragging = false;
                  gesture.consumed = true;
                }
              }}
              onMomentumScrollEnd={
                Platform.OS === 'web' ? undefined : handlePageMomentumEnd
              }
              scrollEventThrottle={16}
              onScroll={handlePageScroll}
            />
          </>
        ) : (
          <FlatList
            // 正文或排版 key 变化时重挂载滚动容器，确保即使新旧内容等高，
            // onLayout 与 onContentSizeChange 也会为新 key 重新提交完整测量。
            key={scrollMeasurementKey}
            testID="reader-scroll-view"
            ref={scrollViewRef}
            data={scrollParagraphGroups}
            renderItem={renderScrollParagraphGroup}
            keyExtractor={item => item.key}
            initialNumToRender={8}
            maxToRenderPerBatch={8}
            windowSize={9}
            removeClippedSubviews={Platform.OS !== 'web'}
            // 滚动正文必须限制在常驻章节栏与进度栏之间，避免文字滚进灵动岛或叠在页脚上。
            style={[
              StyleSheet.absoluteFill,
              { top: readerTopPadding, bottom: readerBottomPadding },
            ]}
            contentContainerStyle={{
              paddingHorizontal: readerColumn.paddingH,
            }}
            onScrollBeginDrag={() => setToolbarVisible(false)}
            onLayout={e =>
              updateScrollMetrics({
                viewportHeight: e.nativeEvent.layout.height,
              })
            }
            onContentSizeChange={(_, height) =>
              updateScrollMetrics({ contentHeight: height })
            }
            onScroll={handleScrollModeScroll}
            onScrollEndDrag={flushScrollModeProgress}
            onMomentumScrollEnd={flushScrollModeProgress}
            scrollEventThrottle={120}
            ListHeaderComponent={
              <Pressable
                testID="reader-scroll-header-pressable"
                onPress={toggleToolbar}
              >
                <Text
                  style={[
                    styles.chapterTitle,
                    {
                      fontSize: display.titleSize,
                      lineHeight: chapterTitleLineHeight,
                      color: display.theme.text,
                    },
                  ]}
                >
                  {chapter?.title || book.title}
                </Text>
                <Text style={[styles.chapterMeta, { color: display.theme.sub }]}>
                  {book.title} · {book.author}
                </Text>
                {paragraphs.length === 0 && (
                  <Text style={{ color: display.theme.sub, fontSize: 14 }}>
                    本章暂无内容
                  </Text>
                )}
              </Pressable>
            }
            ListFooterComponent={
              <Pressable onPress={toggleToolbar}>
                <View
                  style={[
                    styles.endBlock,
                    { borderTopColor: display.theme.hair },
                  ]}
                >
                  <Text style={{ color: display.theme.sub, fontSize: 12 }}>
                    {chapter?.nextPageUrl ? '本页完' : '本章完'}
                  </Text>
                  <Pressable
                    onPress={() => {
                      if (!loadCurrentChapterNextPage()) {
                        goToChapter(chapterIndex + 1, 'next');
                      }
                    }}
                    disabled={!chapter?.nextPageUrl && chapterIndex >= total - 1}
                    style={[
                      styles.nextBtn,
                      {
                        borderColor: display.theme.text,
                        opacity:
                          !chapter?.nextPageUrl && chapterIndex >= total - 1
                            ? 0.4
                            : 1,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: display.theme.text,
                        fontSize: 14,
                        fontFamily: SERIF_FONT,
                      }}
                    >
                      {chapter?.nextPageUrl
                        ? '继续本章 · 下一页'
                        : chapterIndex >= total - 1
                        ? '已是最新章节'
                        : `下一章 · ${chapters[chapterIndex + 1]?.title}`}
                    </Text>
                  </Pressable>
                </View>
              </Pressable>
            }
          />
        ))}

      {status === 'loading' && (
        <View style={styles.centerFill}>
          <ActivityIndicator size="large" color={NOVEL_ACCENT} />
          <Text style={{ color: display.theme.sub, fontSize: 13 }}>
            正在准备章节…
          </Text>
          {/* 加载时正文点击区和工具栏都未显示，必须提供独立返回入口，避免慢书源困住用户。 */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="取消加载并返回"
            onPress={handleBack}
            style={[
              styles.retryBtn,
              {
                borderWidth: 1,
                borderColor: display.theme.hair,
                marginTop: 18,
              },
            ]}
          >
            <Text style={{ color: display.theme.text, fontSize: 13 }}>
              取消加载并返回
            </Text>
          </Pressable>
        </View>
      )}

      {status === 'ready' &&
        settings.pageMode === 'page' &&
        !pageInteractionReady && (
          <View
            testID="reader-page-preparing"
            style={[
              StyleSheet.absoluteFill,
              styles.pagePreparingOverlay,
              { backgroundColor: display.theme.bg },
            ]}
          >
            <ActivityIndicator size="large" color={NOVEL_ACCENT} />
            <Text style={{ color: display.theme.sub, fontSize: 13 }}>
              正在准备页面…
            </Text>
          </View>
        )}

      {status === 'error' && (
        <View style={[styles.centerFill, { paddingHorizontal: 40 }]}>
          <Icon name="error-outline" size={44} color={display.theme.sub} />
          <Text
            accessibilityRole="header"
            style={{
              color: display.theme.text,
              fontSize: 15,
              fontWeight: '500',
              marginTop: 14,
              marginBottom: 8,
            }}
          >
            {loadErrorKind === 'nextPage'
              ? '本章后续内容加载失败'
              : '章节加载失败'}
          </Text>
          <Text
            accessibilityLiveRegion="polite"
            style={{
              color: display.theme.sub,
              fontSize: 12.5,
              lineHeight: 20,
              textAlign: 'center',
            }}
          >
            {loadErrorKind === 'nextPage'
              ? '本章已读内容已保留，后续内容暂时无法读取。重试成功后会接着上次的位置阅读。'
              : '当前章节暂时无法读取，可能是网络或书源内容异常。你可以重试，或从目录选择已缓存章节。'}
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="重新加载当前章节"
              onPress={() => {
                // 子页失败必须重发续载请求；重开本章只会命中已有缓存，无法取回缺失内容。
                if (loadErrorKind === 'nextPage' && chapter?.nextPageUrl) {
                  loadCurrentChapterNextPage();
                } else {
                  goToChapter(chapterIndex);
                }
              }}
              style={[styles.retryBtn, { backgroundColor: NOVEL_ACCENT }]}
            >
              <Text
                style={{
                  color: '#fff',
                  fontSize: 13,
                  fontWeight: Platform.select({ ios: '600', android: 'bold' }),
                }}
              >
                {loadErrorKind === 'nextPage' ? '重试后续内容' : '重新加载'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="打开章节目录"
              onPress={() => setDrawerOpen(true)}
              style={[
                styles.retryBtn,
                { borderWidth: 1, borderColor: display.theme.hair },
              ]}
            >
              <Text style={{ color: display.theme.text, fontSize: 13 }}>
                查看目录
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="加载失败返回上一页"
              onPress={handleBack}
              style={[
                styles.retryBtn,
                { borderWidth: 1, borderColor: display.theme.hair },
              ]}
            >
              <Text style={{ color: display.theme.text, fontSize: 13 }}>
                返回
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      <View
        style={[styles.progressHint, { bottom: progressHintBottom }]}
        pointerEvents="none"
      >
        <Text
          allowFontScaling={false}
          style={{
            color: display.theme.sub,
            fontSize: 10.5,
            lineHeight: READER_PROGRESS_LINE_HEIGHT,
          }}
        >
          {progressLabel}
        </Text>
      </View>

      <View
        style={[
          styles.readerStatus,
          {
            top: readerStatusTop,
            paddingHorizontal: readerColumn.paddingH,
          },
        ]}
        pointerEvents="none"
      >
        <Text
          numberOfLines={1}
          style={[styles.readerStatusChapter, { color: display.theme.sub }]}
        >
          {topChapterLabel}
        </Text>
        <Text style={[styles.readerStatusTime, { color: display.theme.sub }]}>
          {clockText}
        </Text>
      </View>

      <Animated.View
        pointerEvents={isToolbarVisible ? 'auto' : 'none'}
        style={[
          styles.topBar,
          {
            paddingTop: topBarPad,
            backgroundColor: display.chrome.bg,
            borderBottomColor: display.chrome.hair,
            opacity: barsTransition.value,
            transform: [
              {
                translateY: barsTransition.value.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-16, 0],
                }),
              },
            ],
          },
        ]}
      >
        <Pressable onPress={handleBack} style={styles.barBtn}>
          <Icon name="arrow-back" size={20} color={display.chrome.ink} />
        </Pressable>
        <View style={styles.topTitleWrap}>
          <Text
            numberOfLines={1}
            style={{
              color: display.chrome.ink,
              fontSize: 14,
              fontWeight: Platform.select({ ios: '600', android: 'bold' }),
            }}
          >
            {book.title}
          </Text>
        </View>
        {Orientation.isSupported ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="更多阅读选项"
            onPress={() => setReaderMenuOpen(open => !open)}
            style={styles.barBtn}
          >
            <Icon name="more-vert" size={21} color={display.chrome.ink} />
          </Pressable>
        ) : (
          // 与左侧返回按钮等宽占位，确保书名相对整个屏幕几何居中。
          <View style={styles.barBtn} />
        )}
      </Animated.View>

      {readerMenuOpen && isToolbarVisible && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭更多阅读选项"
            onPress={() => setReaderMenuOpen(false)}
            style={styles.readerMenuDismiss}
          />
          <View
            style={[
              styles.readerMenu,
              {
                top: topBarPad + 46,
                backgroundColor: display.chrome.bg,
                borderColor: display.chrome.hair,
              },
            ]}
          >
            <Pressable
              accessibilityRole="menuitem"
              onPress={toggleReaderOrientation}
              style={({ pressed }) => [
                styles.readerMenuItem,
                pressed && styles.readerMenuItemPressed,
              ]}
            >
              <Icon
                name="screen-rotation"
                size={19}
                color={display.chrome.ink}
              />
              <Text
                style={[styles.readerMenuText, { color: display.chrome.ink }]}
              >
                {readerOrientation === 'portrait' ? '切换横屏' : '切换竖屏'}
              </Text>
            </Pressable>
          </View>
        </>
      )}

      <Animated.View
        pointerEvents={isToolbarVisible ? 'auto' : 'none'}
        style={[
          styles.bottomBar,
          {
            paddingBottom: bottomBarPad,
            backgroundColor: display.chrome.bg,
            borderTopColor: display.chrome.hair,
            opacity: barsTransition.value,
            transform: [
              {
                translateY: barsTransition.value.interpolate({
                  inputRange: [0, 1],
                  outputRange: [16, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.chapterNav}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="上一章"
            accessibilityState={{ disabled: chapterIndex <= 0 }}
            onPress={() => goToChapter(chapterIndex - 1, 'prev')}
            disabled={chapterIndex <= 0}
            style={styles.chapterNavButton}
          >
            <Text
              style={{
                color: display.chrome.ink,
                fontSize: 12.5,
                opacity: chapterIndex <= 0 ? 0.4 : 1,
              }}
            >
              上一章
            </Text>
          </Pressable>
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="整本阅读进度"
            accessibilityValue={{
              min: 0,
              max: 100,
              now: pageProgressPct,
              text: `${pageProgressPct}%`,
            }}
            style={[
              styles.sliderTrack,
              { backgroundColor: display.chrome.hair },
            ]}
          >
            <View
              style={[styles.sliderFill, { width: `${pageProgressPct}%` }]}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={chapter?.nextPageUrl ? '下一页' : '下一章'}
            accessibilityState={{
              disabled: !chapter?.nextPageUrl && chapterIndex >= total - 1,
            }}
            onPress={() => {
              if (!loadCurrentChapterNextPage()) {
                goToChapter(chapterIndex + 1, 'next');
              }
            }}
            disabled={!chapter?.nextPageUrl && chapterIndex >= total - 1}
            style={styles.chapterNavButton}
          >
            <Text
              style={{
                color: display.chrome.ink,
                fontSize: 12.5,
                opacity:
                  !chapter?.nextPageUrl && chapterIndex >= total - 1 ? 0.4 : 1,
              }}
            >
              {chapter?.nextPageUrl ? '下一页' : '下一章'}
            </Text>
          </Pressable>
        </View>
        <View style={styles.actionRow}>
          <ReaderAction
            icon="list-alt"
            label="目录"
            color={display.chrome.ink}
            onPress={() => {
              setDrawerTab('toc');
              setDrawerOpen(true);
              setToolbarVisible(false);
            }}
          />
          <ReaderAction
            icon="history"
            label="记录"
            color={display.chrome.ink}
            onPress={() => {
              setDrawerTab('history');
              setDrawerOpen(true);
              setToolbarVisible(false);
            }}
          />
          <ReaderAction
            icon={hasBookmark ? 'bookmark' : 'bookmark-border'}
            label="书签"
            color={display.chrome.ink}
            onPress={() =>
              chapter &&
              toggleBookmark(bookId, chapter.id, currentOffsetRef.current)
            }
          />
          {supportsForwardCache && (
            <ReaderAction
              icon={forwardCaching.active ? 'stop' : 'file-download'}
              label={forwardCaching.active ? `${forwardCachePct}%` : '缓存'}
              color={display.chrome.ink}
              onPress={onPressForwardCache}
            />
          )}
          <ReaderAction
            icon={isNight ? 'wb-sunny' : 'brightness-2'}
            label={isNight ? '日间' : '夜间'}
            color={display.chrome.ink}
            onPress={() =>
              setReaderTheme(isNight ? settings.dayTheme ?? 'paper' : 'night')
            }
          />
          <ReaderAction
            icon="tune"
            label="设置"
            color={display.chrome.ink}
            onPress={() => {
              setSettingsOpen(true);
              setToolbarVisible(false);
            }}
          />
        </View>
        {(forwardCaching.active || !!forwardCacheMsg) && (
          <Text
            style={{
              color: display.chrome.sheetSub,
              fontSize: 11.5,
              textAlign: 'center',
              marginTop: 6,
            }}
          >
            {forwardCaching.active
              ? `正在从当前章往后缓存：${forwardCaching.done}/${forwardCaching.total} 章（再点缓存可停止）`
              : forwardCacheMsg}
          </Text>
        )}
      </Animated.View>

      <ForwardCacheModal
        visible={forwardCacheModalOpen}
        chapterTitle={chapters[chapterIndex]?.title}
        chapterIndex={chapterIndex}
        totalChapters={chapters.length}
        colors={{
          background: display.chrome.sheetBg,
          ink: display.chrome.sheetInk,
          secondary: display.chrome.sheetSub,
          border: display.chrome.hair,
          subtle: display.chrome.field,
          accent: NOVEL_ACCENT,
        }}
        onClose={() => setForwardCacheModalOpen(false)}
        onSelect={maxChapters => {
          setForwardCacheModalOpen(false);
          startForwardCache(maxChapters);
        }}
      />

      {excerptDraft ? (
        <ReaderExcerptSheet
          draft={excerptDraft}
          chapterTitle={excerptChapter?.title || '原章节暂不可用'}
          bottomInset={insets.bottom}
          colors={{
            background: display.chrome.sheetBg,
            field: display.chrome.field,
            ink: display.chrome.sheetInk,
            sub: display.chrome.sheetSub,
            border: display.chrome.hair,
          }}
          onChangeNote={note =>
            setExcerptDraft(current =>
              current ? { ...current, note } : current,
            )
          }
          onClose={() => closeExcerptDraft()}
          onSave={override => {
            if (excerptDraft.bookmarkId) {
              updateExcerptNote(
                bookId,
                excerptDraft.bookmarkId,
                excerptDraft.note,
              );
            } else {
              saveExcerpt(
                bookId,
                excerptDraft.chapterId,
                override?.position ?? excerptDraft.position,
                override?.excerpt ?? excerptDraft.excerpt,
                excerptDraft.note,
              );
            }
            setExcerptDraft(null);
            if (excerptDraft.returnToList) setDrawerOpen(true);
          }}
          onSearchText={keyword => {
            setExcerptDraft(null);
            setTextSearchInput(keyword);
            setTextSearchQuery(keyword);
            setDrawerTab('search');
            setDrawerOpen(true);
          }}
          onReturnToText={
            excerptDraft.saved && excerptChapter && excerptAnchor
              ? () =>
                  closeExcerptDraft(() =>
                    jumpToBookmark(
                      excerptAnchor.chapterId,
                      excerptAnchor.position,
                    ),
                  )
              : undefined
          }
        />
      ) : null}

      {sheetTransition.mounted && (
        <>
          <Animated.View
            style={[styles.overlay, { opacity: sheetTransition.value }]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭阅读设置"
              style={StyleSheet.absoluteFill}
              onPress={() => setSettingsOpen(false)}
            />
          </Animated.View>
          <Animated.View
            onLayout={e => setSheetHeight(e.nativeEvent.layout.height)}
            style={[
              styles.sheet,
              {
                backgroundColor: display.chrome.sheetBg,
                transform: [
                  {
                    translateY: sheetTransition.value.interpolate({
                      inputRange: [0, 1],
                      outputRange: [sheetHeight + 40, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <View
              style={[styles.grabber, { backgroundColor: display.chrome.hair }]}
            />

            <ScrollView
              contentContainerStyle={[
                styles.sheetContent,
                { paddingBottom: Math.max(insets.bottom, 20) },
              ]}
              showsVerticalScrollIndicator={false}
            >
              {Brightness.isSupported && (
                <View style={styles.brightnessRow}>
                  <Icon
                    name="brightness-6"
                    size={18}
                    color={display.chrome.sheetSub}
                  />
                  <ReaderBrightnessSlider
                    initialLevel={brightnessLevel}
                    trackBgColor={display.chrome.hair}
                    onCommit={commitBrightness}
                  />
                </View>
              )}

              <View style={styles.fontRow}>
                <Text
                  style={{
                    color: display.chrome.sheetSub,
                    fontSize: 12,
                    width: 42,
                  }}
                >
                  字号
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="减小字号"
                  accessibilityState={{ disabled: !canDecreaseFont }}
                  disabled={!canDecreaseFont}
                  onPress={decFont}
                  style={[
                    styles.fontBtn,
                    { borderColor: display.chrome.hair },
                    !canDecreaseFont && styles.fontBtnDisabled,
                  ]}
                >
                  <Text
                    style={{ color: display.chrome.sheetInk, fontSize: 15 }}
                  >
                    A−
                  </Text>
                </Pressable>
                <View style={{ width: 30, alignItems: 'center' }}>
                  <Text
                    style={{
                      color: display.chrome.sheetInk,
                      fontSize: 15,
                      fontFamily: SERIF_FONT,
                    }}
                  >
                    {display.fontSize}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="增大字号"
                  accessibilityState={{ disabled: !canIncreaseFont }}
                  disabled={!canIncreaseFont}
                  onPress={incFont}
                  style={[
                    styles.fontBtn,
                    { borderColor: display.chrome.hair },
                    !canIncreaseFont && styles.fontBtnDisabled,
                  ]}
                >
                  <Text
                    style={{ color: display.chrome.sheetInk, fontSize: 19 }}
                  >
                    A+
                  </Text>
                </Pressable>
              </View>

              <View style={{ marginBottom: 18 }}>
                <Text
                  style={{
                    color: display.chrome.sheetSub,
                    fontSize: 12,
                    marginBottom: 7,
                  }}
                >
                  行间距
                </Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {LINE_LABELS.map((label, i) => {
                    const on = settings.lineHeightIndex === i;
                    return (
                      <Pressable
                        key={label}
                        accessibilityRole="button"
                        accessibilityLabel={`行间距 ${label}`}
                        accessibilityState={{ selected: on }}
                        onPress={() => setLineHeightIndex(i)}
                        style={[
                          styles.optBtn,
                          {
                            backgroundColor: on ? NOVEL_ACCENT : 'transparent',
                            borderColor: on
                              ? NOVEL_ACCENT
                              : display.chrome.hair,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: on ? '#fff' : display.chrome.sheetInk,
                            fontSize: 12,
                          }}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={{ marginBottom: 18 }}>
                <Text
                  style={{
                    color: display.chrome.sheetSub,
                    fontSize: 12,
                    marginBottom: 7,
                  }}
                >
                  {fontDownloadBusy ? '字体下载处理中，请稍候' : '字体'}
                </Text>
                <View
                  style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}
                >
                  {FONTS.map(f => {
                    // 旧版本若保存了已删除的 system/lxgwlite，目录解析会回退宋体，
                    // 这里也用同一解析结果，避免界面出现“没有任何字体被选中”。
                    const on = getFontDef(settings.fontKey).key === f.key;
                    const remote = f.kind === 'remote';
                    const busy = remote && isFontLoading(f.key);
                    const needDl = remote && !isFontReady(f.key) && !busy;
                    return (
                      <Pressable
                        key={f.key}
                        disabled={fontDownloadBusy}
                        accessibilityRole="button"
                        accessibilityLabel={`${f.label}${
                          needDl ? '，需要下载' : ''
                        }`}
                        accessibilityState={{
                          disabled: fontDownloadBusy,
                          busy,
                          selected: on,
                        }}
                        onPress={async () => {
                          // disabled 状态更新前仍可能发生同一帧连点，管理器同步锁再兜底。
                          if (isAnyFontLoading()) return;
                          if (!remote || isFontReady(f.key)) {
                            setReaderFont(f.key);
                            return;
                          }
                          try {
                            // 待下载字体只有在文件下载并完成原生注册后才写入设置；
                            // 失败时继续保留当前字体，避免渲染不存在的 family。
                            await ensureFont(f);
                            if (!isFontReady(f.key)) {
                              throw new Error('字体注册未完成');
                            }
                            setReaderFont(f.key);
                          } catch (error) {
                            console.warn(
                              '[ReaderScreen] font download failed',
                              {
                                key: f.key,
                                error:
                                  error instanceof Error
                                    ? error.message
                                    : String(error),
                              },
                            );
                            Alert.alert(
                              '字体下载失败',
                              '请检查网络后重试，当前阅读字体不会改变。',
                            );
                          }
                        }}
                        style={[
                          styles.fontBtn,
                          {
                            backgroundColor: on ? NOVEL_ACCENT : 'transparent',
                            borderColor: on
                              ? NOVEL_ACCENT
                              : display.chrome.hair,
                            opacity: fontDownloadBusy && !busy ? 0.42 : 1,
                          },
                        ]}
                      >
                        <Text
                          numberOfLines={1}
                          style={{
                            color: on ? '#fff' : display.chrome.sheetInk,
                            fontSize: 12,
                            // 已可用的选项直接用自身字体展示名称，切换结果更直观。
                            fontFamily: fontFamilyFor(f),
                          }}
                        >
                          {f.label}
                          {needDl ? ' ↓' : ''}
                        </Text>
                        {busy && (
                          <ActivityIndicator
                            size="small"
                            color={on ? '#fff' : NOVEL_ACCENT}
                          />
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.quickThemeSection}>
                <View style={styles.quickThemeHeader}>
                  <View>
                    <Text
                      style={{ color: display.chrome.sheetSub, fontSize: 12 }}
                    >
                      常用背景
                    </Text>
                    <Text
                      style={{ color: display.chrome.sheetSub, fontSize: 10 }}
                    >
                      点击立即生效
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="打开全部阅读背景"
                    onPress={openBackgroundStudio}
                    style={styles.quickThemeMore}
                  >
                    <Text style={{ color: NOVEL_ACCENT, fontSize: 12 }}>
                      更多背景
                    </Text>
                    <Icon name="chevron-right" size={16} color={NOVEL_ACCENT} />
                  </Pressable>
                </View>
                <View style={styles.quickThemeRow}>
                  {QUICK_THEME_ORDER.map(key => {
                    const theme = READER_THEMES[key];
                    const selected = settings.theme === key;
                    const artwork =
                      READER_BACKGROUND_DECORATION[key] ||
                      READER_BACKGROUND_ARTWORK[key];
                    return (
                      <Pressable
                        key={key}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`快捷阅读背景 ${theme.label}`}
                        onPress={() => setReaderTheme(key)}
                        style={[
                          styles.quickThemeItem,
                          {
                            borderColor: selected
                              ? NOVEL_ACCENT
                              : display.chrome.hair,
                            backgroundColor: selected
                              ? `${NOVEL_ACCENT}12`
                              : 'transparent',
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.quickThemePreview,
                            { backgroundColor: theme.bg },
                          ]}
                        >
                          {artwork && (
                            <Image
                              source={artwork}
                              resizeMode="stretch"
                              style={StyleSheet.absoluteFill}
                            />
                          )}
                          {selected && (
                            <View style={styles.quickThemeCheck}>
                              <Icon name="check" size={10} color="#fff" />
                            </View>
                          )}
                        </View>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: selected
                              ? NOVEL_ACCENT
                              : display.chrome.sheetInk,
                            fontSize: 10.5,
                          }}
                        >
                          {theme.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View>
                <Text
                  style={{
                    color: display.chrome.sheetSub,
                    fontSize: 12,
                    marginBottom: 7,
                  }}
                >
                  翻页方式
                </Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {[
                    { key: 'scroll', label: '上下滚动' },
                    { key: 'page', label: '左右翻页' },
                  ].map(o => {
                    const on = settings.pageMode === o.key;
                    return (
                      <Pressable
                        key={o.key}
                        accessibilityRole="button"
                        accessibilityLabel={`翻页方式 ${o.label}`}
                        accessibilityState={{ selected: on }}
                        onPress={() => setPageMode(o.key as 'scroll' | 'page')}
                        style={[
                          styles.optBtn,
                          {
                            backgroundColor: on ? NOVEL_ACCENT : 'transparent',
                            borderColor: on
                              ? NOVEL_ACCENT
                              : display.chrome.hair,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: on ? '#fff' : display.chrome.sheetInk,
                            fontSize: 12,
                          }}
                        >
                          {o.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </ScrollView>
          </Animated.View>
        </>
      )}

      {backgroundTransition.mounted && (
        <>
          <Animated.View
            style={[
              styles.backgroundOverlay,
              { opacity: backgroundTransition.value },
            ]}
          >
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={closeBackgroundStudio}
            />
          </Animated.View>
          <Animated.View
            onLayout={e =>
              setBackgroundSheetHeight(e.nativeEvent.layout.height)
            }
            style={[
              styles.backgroundSheet,
              {
                backgroundColor: display.chrome.sheetBg,
                transform: [
                  {
                    translateY: backgroundTransition.value.interpolate({
                      inputRange: [0, 1],
                      outputRange: [backgroundSheetHeight + 40, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <View
              style={[styles.grabber, { backgroundColor: display.chrome.hair }]}
            />
            <View style={styles.backgroundHeader}>
              <View>
                <Text
                  style={[
                    styles.backgroundTitle,
                    { color: display.chrome.sheetInk },
                  ]}
                >
                  阅读背景
                </Text>
                <Text
                  style={{ color: display.chrome.sheetSub, fontSize: 10.5 }}
                >
                  点击即生效
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="取消背景选择"
                onPress={closeBackgroundStudio}
                style={styles.backgroundClose}
              >
                <Icon name="close" size={22} color={display.chrome.sheetSub} />
              </Pressable>
            </View>

            <View style={styles.backgroundTabs}>
              {(
                [
                  { key: 'solid', label: '素色' },
                  { key: 'scenic', label: '意境' },
                ] as const
              ).map(item => {
                const active = backgroundCategory === item.key;
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => setBackgroundCategory(item.key)}
                    style={styles.backgroundTab}
                  >
                    <Text
                      style={{
                        color: active ? NOVEL_ACCENT : display.chrome.sheetSub,
                        fontSize: 15,
                        fontWeight: active ? '600' : '400',
                      }}
                    >
                      {item.label}
                    </Text>
                    {active && <View style={styles.backgroundTabIndicator} />}
                  </Pressable>
                );
              })}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.backgroundThemeList}
            >
              {(backgroundCategory === 'solid'
                ? SOLID_THEME_ORDER
                : SCENIC_THEME_ORDER
              ).map(key => {
                const theme = READER_THEMES[key];
                const selected = backgroundPreviewTheme === key;
                const artwork =
                  READER_BACKGROUND_DECORATION[key] ||
                  READER_BACKGROUND_ARTWORK[key];
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`阅读背景 ${theme.label}`}
                    onPress={() => {
                      setBackgroundPreviewTheme(key);
                      setReaderTheme(key);
                    }}
                    style={styles.backgroundThemeItem}
                  >
                    <View
                      style={[
                        styles.backgroundThemePreview,
                        {
                          backgroundColor: theme.bg,
                          borderColor: selected
                            ? NOVEL_ACCENT
                            : display.chrome.hair,
                        },
                      ]}
                    >
                      {artwork ? (
                        <Image
                          source={artwork}
                          resizeMode="contain"
                          // 缩略卡片必须给出明确尺寸；部分 iOS Release 构建不会为 absoluteFill 图片推导父级尺寸。
                          style={styles.backgroundThemeArtwork}
                        />
                      ) : (
                        <Text
                          style={{
                            color: theme.text,
                            fontFamily: SERIF_FONT,
                            fontSize: 23,
                          }}
                        >
                          文
                        </Text>
                      )}
                      {selected && (
                        <View style={styles.backgroundCheck}>
                          <Icon name="check" size={13} color="#fff" />
                        </View>
                      )}
                    </View>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: selected
                          ? NOVEL_ACCENT
                          : display.chrome.sheetSub,
                        fontSize: 11,
                      }}
                    >
                      {theme.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {READER_THEMES[backgroundPreviewTheme].category === 'scenic' && (
              <View style={styles.backgroundIntensitySection}>
                <Text style={{ color: display.chrome.sheetInk, fontSize: 12 }}>
                  背景浓度
                </Text>
                <View style={styles.backgroundIntensityRow}>
                  {BACKGROUND_INTENSITY_PRESETS.map(preset => {
                    const selected =
                      closestBackgroundIntensity(backgroundPreviewOpacity) ===
                      preset.value;
                    return (
                      <Pressable
                        key={preset.label}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`背景浓度 ${
                          preset.label
                        } ${Math.round(preset.value * 100)}%`}
                        // 离散点击只触发一次图片更新，避免拖动时连续重绘原生分页导致闪动。
                        onPress={() => updateBackgroundOpacity(preset.value)}
                        style={[
                          styles.backgroundIntensityButton,
                          {
                            borderColor: selected
                              ? NOVEL_ACCENT
                              : display.chrome.hair,
                            backgroundColor: selected
                              ? NOVEL_ACCENT
                              : 'transparent',
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: selected ? '#fff' : display.chrome.sheetInk,
                            fontSize: 11.5,
                          }}
                        >
                          {preset.label} {Math.round(preset.value * 100)}%
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}
          </Animated.View>
        </>
      )}

      {drawerTransition.mounted && (
        <>
          <Animated.View
            // 目录是阅读内容的侧向导航，不应复用普通弹窗的黑色遮罩；
            // 透明层仍负责点击正文区域关闭目录，但不会让用户误以为系统亮度被降低。
            style={[
              styles.overlay,
              styles.drawerOverlay,
              { opacity: drawerTransition.value },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="关闭章节目录"
              style={StyleSheet.absoluteFill}
              onPress={closeDrawerAndStartReading}
            />
          </Animated.View>
          <Animated.View
            style={[
              styles.drawer,
              {
                backgroundColor: display.chrome.sheetBg,
                transform: [
                  {
                    translateX: drawerTransition.value.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-viewportWidth * 0.8, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <View style={{ padding: 18, paddingTop: 48, paddingBottom: 12 }}>
              <Text
                style={{
                  fontFamily: SERIF_FONT,
                  fontSize: 18,
                  fontWeight: Platform.select({ ios: '700', android: 'bold' }),
                  color: display.chrome.sheetInk,
                }}
              >
                {book.title}
              </Text>
              <Text
                style={{
                  color: display.chrome.sheetSub,
                  fontSize: 12,
                  marginTop: 3,
                }}
              >
                {drawerTab === 'toc'
                  ? isOnline
                    ? `共 ${total} 项目录`
                    : `共 ${total} 章`
                  : drawerTab === 'search'
                  ? `可搜索 ${searchableChapterCount} / ${total} 章正文`
                  : drawerTab === 'notes'
                  ? `共 ${excerpts.length} 条摘抄`
                  : drawerTab === 'history'
                  ? '最近阅读与跳转前的位置'
                  : `共 ${plainBookmarks.length} 条书签`}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                {(['toc', 'search', 'notes', 'marks', 'history'] as const).map(
                  tab => {
                    const active = drawerTab === tab;
                    const tabLabel =
                      tab === 'toc'
                        ? '目录'
                        : tab === 'search'
                        ? '全文'
                        : tab === 'notes'
                        ? '摘抄'
                        : tab === 'history'
                        ? '记录'
                        : '书签';
                    return (
                      <Pressable
                        key={tab}
                        accessibilityRole="tab"
                        accessibilityLabel={
                          tab === 'history' ? '阅读记录' : tabLabel
                        }
                        accessibilityState={{ selected: active }}
                        onPress={() => setDrawerTab(tab)}
                        style={{
                          paddingVertical: 5,
                          paddingHorizontal: 10,
                          borderRadius: 14,
                          backgroundColor: active
                            ? NOVEL_ACCENT
                            : display.chrome.field,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12.5,
                            color: active ? '#fff' : display.chrome.sheetSub,
                            fontWeight: active ? '600' : '400',
                          }}
                        >
                          {tabLabel}
                        </Text>
                      </Pressable>
                    );
                  },
                )}
              </View>
              {drawerTab === 'notes' && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="写整本书的随记"
                  onPress={() => {
                    setDrawerOpen(false);
                    navigation.navigate('JournalEdit', {
                      journalId:
                        journals.find(item =>
                          item.linkedBookIds.includes(bookId),
                        )?.id ?? `book:${bookId}`,
                      bookId,
                      noteId: 'new',
                    });
                  }}
                  style={{ marginTop: 12, paddingVertical: 10 }}
                >
                  <Text
                    style={{
                      color: NOVEL_ACCENT,
                      fontSize: 13,
                      fontWeight: '600',
                    }}
                  >
                    ＋ 写整本书的随记
                  </Text>
                </Pressable>
              )}
              {(drawerTab === 'toc' || drawerTab === 'search') && (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  <View
                    style={[
                      styles.drawerSearch,
                      { backgroundColor: display.chrome.field },
                    ]}
                  >
                    <Icon
                      name="search"
                      size={14}
                      color={display.chrome.sheetSub}
                    />
                    <TextInput
                      accessibilityLabel={
                        drawerTab === 'toc' ? '搜索章节' : '搜索正文关键词'
                      }
                      value={
                        drawerTab === 'toc' ? drawerQuery : textSearchInput
                      }
                      onChangeText={
                        drawerTab === 'toc'
                          ? setDrawerQuery
                          : setTextSearchInput
                      }
                      placeholder={
                        drawerTab === 'toc' ? '搜索章节' : '搜索正文关键词'
                      }
                      placeholderTextColor={display.chrome.sheetSub}
                      returnKeyType="search"
                      style={{
                        flex: 1,
                        color: display.chrome.sheetInk,
                        fontSize: 12,
                        padding: 0,
                        marginLeft: 7,
                      }}
                    />
                  </View>
                  {drawerTab === 'toc' ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`切换为${
                        drawerOrder === 'asc' ? '倒序' : '正序'
                      }章节列表`}
                      onPress={() =>
                        setDrawerOrder(o => (o === 'asc' ? 'desc' : 'asc'))
                      }
                      style={[
                        styles.orderBtn,
                        { borderColor: display.chrome.hair },
                      ]}
                    >
                      <Icon
                        name="swap-vert"
                        size={14}
                        color={display.chrome.sheetInk}
                      />
                      <Text
                        style={{ color: display.chrome.sheetInk, fontSize: 12 }}
                      >
                        {drawerOrder === 'asc' ? '正序' : '倒序'}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              )}
            </View>
            {drawerTab === 'history' ? (
              <ReadingRecordsList
                records={displayReadingRecords(book, bookHistory, chapters)}
                chapters={chapters}
                ink={display.chrome.sheetInk}
                sub={display.chrome.sheetSub}
                accent={display.chrome.sheetInk}
                onSelect={record =>
                  jumpToBookmark(record.chapterId, record.position)
                }
              />
            ) : drawerTab === 'marks' ? (
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{
                  paddingHorizontal: 6,
                  paddingBottom: 20,
                }}
              >
                {plainBookmarks.length === 0 ? (
                  <View style={{ paddingVertical: 48, alignItems: 'center' }}>
                    <Icon
                      name="bookmark-border"
                      size={30}
                      color={display.chrome.sheetSub}
                    />
                    <Text
                      style={{
                        color: display.chrome.sheetSub,
                        fontSize: 12.5,
                        marginTop: 8,
                      }}
                    >
                      还没有书签，阅读时点底部「书签」添加
                    </Text>
                  </View>
                ) : (
                  plainBookmarks
                    .map(bm => ({
                      bm,
                      idx: chapters.findIndex(c => c.id === bm.chapterId),
                    }))
                    .sort(
                      (a, b) =>
                        (a.idx < 0 ? Infinity : a.idx) -
                        (b.idx < 0 ? Infinity : b.idx),
                    )
                    .map(({ bm, idx }) => (
                      <Pressable
                        key={bm.id}
                        accessibilityRole="button"
                        accessibilityLabel={
                          idx < 0
                            ? '原章节暂不可用的书签，长按可删除'
                            : `跳转到${
                                chapters[idx]?.title || `第 ${idx + 1} 章`
                              }的书签`
                        }
                        accessibilityHint="长按可删除书签"
                        onPress={() =>
                          idx >= 0 && jumpToBookmark(bm.chapterId, bm.position)
                        }
                        onLongPress={() => confirmRemoveBookmark(bm.id)}
                        delayLongPress={350}
                        style={styles.chapterRow}
                      >
                        <Icon
                          name="bookmark"
                          size={15}
                          color={NOVEL_ACCENT}
                          style={{ width: 34 }}
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontSize: 13.5,
                              lineHeight: 21,
                              color: display.chrome.sheetInk,
                            }}
                          >
                            {chapters[idx]?.title || '原章节暂不可用'}
                          </Text>
                          <Text
                            style={{
                              fontSize: 11,
                              color: display.chrome.sheetSub,
                              marginTop: 2,
                            }}
                          >
                            {idx < 0
                              ? '书签仍已保留 · 长按删除'
                              : `${isOnline ? '目录第' : '第'} ${idx + 1} ${
                                  isOnline ? '项' : '章'
                                } · 长按删除`}
                          </Text>
                        </View>
                      </Pressable>
                    ))
                )}
              </ScrollView>
            ) : drawerTab === 'notes' ? (
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{
                  paddingHorizontal: 8,
                  paddingBottom: 20,
                  flexGrow: 1,
                }}
              >
                {excerpts.length === 0 ? (
                  <View style={styles.textSearchEmpty}>
                    <Icon
                      name="format-quote"
                      size={30}
                      color={display.chrome.sheetSub}
                    />
                    <Text
                      style={{
                        color: display.chrome.sheetSub,
                        fontSize: 12.5,
                        lineHeight: 19,
                        textAlign: 'center',
                        marginTop: 9,
                      }}
                    >
                      长按正文段落，即可保存摘抄和笔记
                    </Text>
                  </View>
                ) : (
                  excerpts
                    .map(item => ({
                      item,
                      idx: chapters.findIndex(
                        chapterItem => chapterItem.id === item.chapterId,
                      ),
                    }))
                    // 目录暂时缺项不代表摘抄丢失；仍允许查看、编辑与删除原记录。
                    .sort(
                      (a, b) =>
                        (a.idx < 0 ? Infinity : a.idx) -
                          (b.idx < 0 ? Infinity : b.idx) ||
                        a.item.position - b.item.position,
                    )
                    .map(({ item, idx }) => (
                      <Pressable
                        key={item.id}
                        testID={`excerpt-item-${item.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`查看摘抄与笔记：${
                          idx >= 0
                            ? displayChapterTitle(chapters[idx], idx)
                            : '原章节暂不可用'
                        }`}
                        accessibilityHint="查看完整内容并编辑笔记，长按可删除摘抄"
                        onPress={() => {
                          setExcerptDraft({
                            chapterId: item.chapterId,
                            position: item.position,
                            excerpt: item.excerpt!,
                            note: item.note ?? '',
                            originalNote: item.note ?? '',
                            bookmarkId: item.id,
                            saved: true,
                            returnToList: true,
                          });
                          setDrawerOpen(false);
                          setToolbarVisible(false);
                        }}
                        onLongPress={() => confirmRemoveBookmark(item.id, true)}
                        delayLongPress={350}
                        style={[
                          styles.excerptListItem,
                          { borderColor: display.chrome.hair },
                        ]}
                      >
                        <View style={styles.excerptListHeader}>
                          <Text
                            style={{
                              color: display.chrome.sheetInk,
                              fontSize: 11,
                              lineHeight: 17,
                              fontWeight: '500',
                              flex: 1,
                            }}
                          >
                            {idx >= 0
                              ? displayChapterTitle(chapters[idx], idx)
                              : '原章节暂不可用 · 摘抄已保留'}
                          </Text>
                          <Text
                            style={{
                              color: display.chrome.sheetSub,
                              fontSize: 10,
                            }}
                          >
                            查看 · 长按删除
                          </Text>
                        </View>
                        <Text
                          numberOfLines={3}
                          style={{
                            color: display.chrome.sheetInk,
                            fontSize: 12.5,
                            lineHeight: 19,
                          }}
                        >
                          {item.excerpt}
                        </Text>
                        {item.note ? (
                          <View
                            style={[
                              styles.excerptListNote,
                              { backgroundColor: display.chrome.field },
                            ]}
                          >
                            <Text
                              numberOfLines={2}
                              style={{
                                color: display.chrome.sheetSub,
                                fontSize: 11.5,
                                lineHeight: 17,
                              }}
                            >
                              {item.note}
                            </Text>
                          </View>
                        ) : null}
                      </Pressable>
                    ))
                )}
              </ScrollView>
            ) : drawerTab === 'search' ? (
              <FlatList
                // 全文结果与目录虽然位于同一条件分支位置，但监听配置不同；必须使用独立 key，
                // 否则 RN 会复用 FlatList 并因 onViewableItemsChanged 可空性变化直接触发原生崩溃。
                key="drawer-text-search-results"
                style={{ flex: 1 }}
                data={textSearchPending ? [] : textSearchResults}
                keyExtractor={item => `${item.chapterId}-${item.position}`}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                  paddingHorizontal: 6,
                  paddingBottom: 20,
                  flexGrow: 1,
                }}
                renderItem={({ item }) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`跳转到${displayChapterTitle(
                      chapters[item.chapterIndex],
                      item.chapterIndex,
                    )}中的搜索结果`}
                    onPress={() =>
                      jumpToBookmark(item.chapterId, item.position)
                    }
                    style={styles.textSearchResult}
                  >
                    <Icon
                      name="find-in-page"
                      size={16}
                      color={NOVEL_ACCENT}
                      style={styles.textSearchResultIcon}
                    />
                    <View style={styles.textSearchResultBody}>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: display.chrome.sheetInk,
                          fontSize: 13.5,
                          fontWeight: '600',
                        }}
                      >
                        {displayChapterTitle(
                          chapters[item.chapterIndex],
                          item.chapterIndex,
                        )}
                      </Text>
                      <Text
                        numberOfLines={2}
                        style={{
                          color: display.chrome.sheetSub,
                          fontSize: 11.5,
                          lineHeight: 17,
                          marginTop: 4,
                        }}
                      >
                        {item.excerpt}
                      </Text>
                    </View>
                  </Pressable>
                )}
                ListEmptyComponent={
                  <View style={styles.textSearchEmpty}>
                    <Icon
                      name={textSearchPending ? 'hourglass-empty' : 'search'}
                      size={30}
                      color={display.chrome.sheetSub}
                    />
                    <Text
                      style={{
                        color: display.chrome.sheetSub,
                        fontSize: 12.5,
                        lineHeight: 19,
                        textAlign: 'center',
                        marginTop: 9,
                      }}
                    >
                      {textSearchPending
                        ? '正在搜索…'
                        : !textSearchQuery
                        ? '输入人物、地点或句子，查找正文内容'
                        : '当前可搜索正文中没有找到相关内容'}
                    </Text>
                    {isOnline && searchableChapterCount < total ? (
                      <Text
                        style={{
                          color: display.chrome.sheetSub,
                          opacity: 0.72,
                          fontSize: 11,
                          lineHeight: 17,
                          textAlign: 'center',
                          marginTop: 7,
                        }}
                      >
                        未缓存章节暂不搜索，可在书籍详情中缓存全本
                      </Text>
                    ) : null}
                  </View>
                }
                ListFooterComponent={
                  !textSearchPending &&
                  textSearchResults.length > 0 &&
                  isOnline &&
                  searchableChapterCount < total ? (
                    <Text
                      style={[
                        styles.textSearchCoverage,
                        { color: display.chrome.sheetSub },
                      ]}
                    >
                      已搜索缓存的 {searchableChapterCount} / {total}{' '}
                      章，缓存全本后可搜索完整正文
                    </Text>
                  ) : null
                }
              />
            ) : (
              <FlatList
                key="drawer-table-of-contents"
                testID="reader-toc-list"
                ref={drawerTocRef}
                style={{ flex: 1 }}
                data={drawerList}
                keyExtractor={({ c }) => c.id}
                initialNumToRender={18}
                maxToRenderPerBatch={16}
                windowSize={9}
                removeClippedSubviews={Platform.OS !== 'web'}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                  paddingHorizontal: 6,
                  paddingBottom: 20,
                }}
                getItemLayout={(_, index) => ({
                  length: DRAWER_CHAPTER_ROW_HEIGHT,
                  offset: DRAWER_CHAPTER_ROW_HEIGHT * index,
                  index,
                })}
                onScrollToIndexFailed={info => {
                  drawerTocRef.current?.scrollToOffset({
                    offset: info.averageItemLength * info.index,
                    animated: false,
                  });
                  setTimeout(() => scrollDrawerToIndex(info.index, true), 50);
                }}
                renderItem={renderTocItem}
                ListFooterComponent={
                  <View
                    style={[
                      styles.drawerFooterBtn,
                      { borderColor: display.chrome.hair },
                    ]}
                  >
                    <Text
                      style={{ color: display.chrome.sheetSub, fontSize: 13 }}
                    >
                      已显示全部章节
                    </Text>
                  </View>
                }
              />
            )}
          </Animated.View>
        </>
      )}
    </View>
  );
}

const ReaderAction = React.memo(function ReaderAction({
  icon,
  label,
  color,
  onPress,
}: {
  icon: string;
  label: string;
  color: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.actionItem}
    >
      <Icon name={icon} size={21} color={color} />
      <Text style={{ color, fontSize: 11, marginTop: 5 }}>{label}</Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  container: { flex: 1, overflow: 'hidden' },
  missingBook: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 36,
  },
  missingBookButton: {
    alignItems: 'center',
    borderRadius: 8,
    justifyContent: 'center',
    marginTop: 20,
    minHeight: 46,
    paddingHorizontal: 24,
  },
  missingBookButtonText: { color: '#fff', fontWeight: '600' },
  missingBookMessage: {
    fontSize: 13,
    lineHeight: 20,
    marginTop: 8,
    maxWidth: 300,
    textAlign: 'center',
  },
  missingBookTitle: { fontSize: 18, fontWeight: '600', marginTop: 14 },
  pagePanel: {
    paddingHorizontal: PAGE_HORIZONTAL_PADDING,
  },
  pagePressTarget: { flex: 1 },
  pageBody: { flexShrink: 0 },
  pageEndText: {
    marginTop: 18,
    fontSize: 12,
    textAlign: 'center',
  },
  chapterTitle: {
    fontFamily: SERIF_FONT,
    fontWeight: Platform.select({ ios: '700', android: 'bold' }),
    marginBottom: 8,
  },
  chapterMeta: { fontSize: 12, marginBottom: 24 },
  centerFill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  pagePreparingOverlay: {
    zIndex: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  endBlock: {
    marginTop: 38,
    paddingTop: 20,
    borderTopWidth: 1,
    alignItems: 'center',
  },
  nextBtn: {
    marginTop: 16,
    paddingVertical: 11,
    paddingHorizontal: 28,
    borderRadius: 8,
    borderWidth: 1,
  },
  retryBtn: {
    alignItems: 'center',
    borderRadius: 8,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 22,
  },
  progressHint: {
    position: 'absolute',
    bottom: 10,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 2,
  },
  // 原生分页列表可能拥有独立合成层；显式抬高透明装饰，才能稳定显示在正文页之上。
  readerStatus: {
    position: 'absolute',
    left: 0,
    right: 0,
    minHeight: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  readerStatusChapter: {
    flex: 1,
    minWidth: 0,
    fontSize: 11,
  },
  readerStatusTime: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingTop: 44,
    paddingBottom: 8,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    zIndex: 2,
  },
  barBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitleWrap: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  readerMenuDismiss: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 3,
  },
  readerMenu: {
    position: 'absolute',
    right: 10,
    minWidth: 156,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    zIndex: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 7,
  },
  readerMenuItem: {
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  readerMenuItemPressed: {
    opacity: 0.58,
  },
  readerMenuText: {
    fontSize: 14,
    fontWeight: '500',
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 22,
    borderTopWidth: 1,
    zIndex: 2,
  },
  chapterNav: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chapterNavButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 56,
  },
  sliderTrack: { flex: 1, height: 4, borderRadius: 2, position: 'relative' },
  sliderFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: NOVEL_ACCENT,
    borderRadius: 2,
  },
  sliderThumb: {
    position: 'absolute',
    top: '50%',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#fff',
    borderWidth: 2,
    borderColor: NOVEL_ACCENT,
    transform: [{ translateX: -7 }, { translateY: -7 }],
  },
  actionRow: { flexDirection: 'row', marginTop: 14 },
  actionItem: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,.35)',
    zIndex: 3,
  },
  drawerOverlay: {
    // 关闭手势只覆盖目录右侧正文，不能拦截目录内部的标签、搜索和章节点击。
    left: DRAWER_WIDTH,
    backgroundColor: 'transparent',
  },
  // 背景工作台本身就是实时预览，遮罩只做层级提示，不能像普通弹窗一样压暗正文。
  backgroundOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,.07)',
    zIndex: 3,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 20,
    paddingTop: 8,
    maxHeight: '86%',
    zIndex: 4,
  },
  sheetContent: { paddingTop: 4 },
  backgroundSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 24,
    zIndex: 4,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginVertical: 12,
  },
  brightnessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 20,
  },
  fontRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  optBtn: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 字体卡片：按标签宽度自适应（不 flex 拉伸），配合容器 flexWrap 自然换多行，
  // 让“霞鹜文楷 Lite”等长标签单行显示。
  fontBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 7,
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fontBtnDisabled: { opacity: 0.38 },
  quickThemeSection: {
    marginBottom: 18,
    gap: 9,
  },
  quickThemeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  quickThemeMore: {
    minHeight: 32,
    paddingLeft: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  quickThemeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickThemeItem: {
    flex: 1,
    minWidth: 0,
    height: 60,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  quickThemePreview: {
    width: 28,
    height: 28,
    overflow: 'hidden',
    borderRadius: 8,
  },
  quickThemeCheck: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: NOVEL_ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backgroundHeader: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backgroundTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  backgroundClose: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backgroundTabs: {
    flexDirection: 'row',
    marginTop: 4,
    marginBottom: 14,
  },
  backgroundTab: {
    minWidth: 72,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  backgroundTabIndicator: {
    position: 'absolute',
    bottom: 1,
    width: 24,
    height: 3,
    borderRadius: 2,
    backgroundColor: NOVEL_GOLD,
  },
  backgroundThemeList: {
    gap: 12,
    paddingRight: 8,
    paddingBottom: 16,
  },
  backgroundThemeItem: {
    width: 92,
    alignItems: 'center',
    gap: 7,
  },
  backgroundThemePreview: {
    width: 92,
    height: 86,
    borderRadius: 12,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backgroundThemeArtwork: {
    position: 'absolute',
    width: '100%',
    height: '100%',
  },
  backgroundCheck: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: NOVEL_ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backgroundIntensitySection: {
    gap: 8,
  },
  backgroundIntensityRow: {
    flexDirection: 'row',
    gap: 7,
    marginBottom: 0,
  },
  backgroundIntensityButton: {
    flex: 1,
    height: 34,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: DRAWER_WIDTH,
    // 明确压在关闭遮罩之上，避免不同原生平台的兄弟节点触摸层级差异。
    zIndex: 4,
  },
  drawerSearch: {
    flex: 1,
    height: 34,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  orderBtn: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chapterRow: {
    height: DRAWER_CHAPTER_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  chapterTitleGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chapterCacheBadge: {
    flexShrink: 0,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(46,107,94,.1)',
  },
  chapterCacheBadgeText: {
    color: NOVEL_ACCENT,
    fontSize: 9.5,
    lineHeight: 12,
  },
  textSearchResult: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 8,
  },
  textSearchResultIcon: {
    width: 28,
    marginTop: 1,
  },
  textSearchResultBody: {
    flex: 1,
    minWidth: 0,
  },
  textSearchEmpty: {
    flex: 1,
    minHeight: 230,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
  },
  textSearchCoverage: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    fontSize: 10.5,
    lineHeight: 16,
    textAlign: 'center',
  },
  excerptListItem: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 13,
  },
  excerptListHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 7,
  },
  excerptListNote: {
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 7,
    marginTop: 8,
  },
  drawerFooterBtn: {
    marginHorizontal: 6,
    marginTop: 10,
    paddingVertical: 11,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
  },
});
