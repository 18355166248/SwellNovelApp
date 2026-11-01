/**
 * 书库持久化：原生端写入应用 Documents 目录，避免重启后导入书籍丢失。
 *
 * 存储拆分为「元数据」+「按书分文件的章节正文」：
 * - meta（书籍/进度/书签/设置）：翻页时高频变更，体积小，单独落盘。
 * - 章节正文：按 `book-chapters/{bookId}.json` 分文件存储，导入后基本不变，
 *   启动时不再一次性读取整库正文，改为打开某本书时按需懒加载，避免 10MB 级
 *   JSON.parse / JSON.stringify 阻塞 JS 线程导致卡顿。
 */

import RNFS from 'react-native-fs';
import { throwIfAborted } from './abort';
import { readChapterFile } from './readChapterFile';
import { Book, Bookmark, Chapter, ReadingHistory } from '../store/types/book';
import { ReaderSettings } from '../store/types/reader';
import { ReadingStats, emptyReadingStats } from '../store/types/stats';
import type { BookJournal } from '../store/types/journal';
import {
  normalizeProfileAppearance,
  ProfileAppearance,
} from '../store/types/profile';

export interface LibrarySnapshot {
  version: 1;
  readerSettingsVersion?: 2;
  books: Book[];
  chapters: Record<string, Chapter[]>;
  readingHistory: Record<string, ReadingHistory>;
  bookmarks: Record<string, Bookmark[]>;
  readerSettings?: ReaderSettings;
  searchHistory?: string[];
  readingStats?: ReadingStats;
  profileAppearance?: ProfileAppearance;
  journals?: BookJournal[];
}

/** 轻量元数据：书籍、阅读进度、书签、阅读设置、阅读统计。 */
export interface LibraryMeta {
  version: 1;
  readerSettingsVersion?: 2;
  books: Book[];
  readingHistory: Record<string, ReadingHistory>;
  bookmarks: Record<string, Bookmark[]>;
  readerSettings?: ReaderSettings;
  searchHistory?: string[];
  readingStats?: ReadingStats;
  profileAppearance?: ProfileAppearance;
  journals?: BookJournal[];
}

// 存储位置不属于备份业务数据；恢复时写新副本，元数据提交后才切换引用。
type StoredLibraryMeta = LibraryMeta & {
  chapterStorageKeys?: Record<string, string>;
};
let chapterStorageKeys: Record<string, string> = {};
const chapterStorageKey = (bookId: string) =>
  chapterStorageKeys[bookId] ?? bookId;
let restoreInProgress = false;
let restoreCommitting = false;
let restoreSequence = 0;

const DOC = RNFS.DocumentDirectoryPath;
const LEGACY_STATE_PATH = `${DOC}/library-state-v1.json`;
const LEGACY_CHAPTERS_PATH = `${DOC}/library-chapters-v1.json`;
const META_PREVIOUS_PATH = `${DOC}/library-meta-before-restore.json`;
const META_STAGED_PATH = `${DOC}/library-meta-restore-pending.json`;
const META_PATH = `${DOC}/library-meta-v1.json`;
const BOOK_CHAPTERS_DIR = `${DOC}/book-chapters`;

const bookChaptersPath = (bookId: string) =>
  `${BOOK_CHAPTERS_DIR}/${encodeURIComponent(bookId)}.json`;

const pendingFileWrites = new Map<string, Promise<void>>();

function queueFileWrite(
  path: string,
  write: () => Promise<void>,
): Promise<void> {
  // 预取、目录更新和后台保存可同时写同一文件；串行提交，防止旧快照后完成覆盖新进度。
  // 不同书籍仍可并行，失败也不能阻塞后续重试。
  const previous = pendingFileWrites.get(path);
  const pending = previous ? previous.catch(() => {}).then(write) : write();
  pendingFileWrites.set(path, pending);
  const clear = () => {
    if (pendingFileWrites.get(path) === pending) pendingFileWrites.delete(path);
  };
  pending.then(clear, clear);
  return pending;
}

// v1 早期默认值是上下滚动。没有明确设置版本时迁移到新的默认左右翻页，之后用户选择会正常持久化。
const normalizeReaderSettings = (
  readerSettings: ReaderSettings | undefined,
  readerSettingsVersion: number | undefined,
): ReaderSettings | undefined =>
  readerSettings
    ? {
        ...readerSettings,
        pageMode:
          readerSettingsVersion === 2 ? readerSettings.pageMode : 'page',
      }
    : undefined;

const metaToSnapshot = (meta: Partial<LibraryMeta>): LibrarySnapshot => ({
  version: 1,
  books: meta.books ?? [],
  // 章节改为懒加载，启动快照不再携带正文。
  chapters: {},
  readingHistory: meta.readingHistory ?? {},
  bookmarks: meta.bookmarks ?? {},
  readerSettings: normalizeReaderSettings(
    meta.readerSettings,
    meta.readerSettingsVersion,
  ),
  searchHistory: meta.searchHistory ?? [],
  readingStats: meta.readingStats ?? emptyReadingStats,
  profileAppearance: normalizeProfileAppearance(meta.profileAppearance),
  journals: Array.isArray(meta.journals) ? meta.journals : [],
});

// 把整库章节 Map 拆写成按书分文件（用于迁移旧的单文件正文）。
const migrateChaptersMap = async (map: Record<string, Chapter[]>) => {
  await Promise.all(
    Object.entries(map).map(([bookId, chapters]) =>
      saveBookChapters(bookId, chapters),
    ),
  );
};

export const loadLibrarySnapshot =
  async (): Promise<LibrarySnapshot | null> => {
    // 切换前旧文件先移到保留位置；若进程恰在两次移动之间退出，启动仍可恢复旧书库。
    const metaPath = (await RNFS.exists(META_PATH))
      ? META_PATH
      : META_PREVIOUS_PATH;
    if (await RNFS.exists(metaPath)) {
      const meta = JSON.parse(
        await RNFS.readFile(metaPath, 'utf8'),
      ) as Partial<StoredLibraryMeta>;
      chapterStorageKeys = meta.chapterStorageKeys ?? {};
      if (meta.version !== 1) {
        return null;
      }

      // 迁移 Phase 1 遗留的单文件正文（若存在）为按书分文件。
      if (await RNFS.exists(LEGACY_CHAPTERS_PATH)) {
        const mono = JSON.parse(
          await RNFS.readFile(LEGACY_CHAPTERS_PATH, 'utf8'),
        ) as { chapters?: Record<string, Chapter[]> };
        await migrateChaptersMap(mono.chapters ?? {});
        await RNFS.unlink(LEGACY_CHAPTERS_PATH).catch(() => {});
      }

      return metaToSnapshot(meta);
    }

    chapterStorageKeys = {};
    // 迁移更早的单文件快照（books + chapters 混在一起）。
    if (await RNFS.exists(LEGACY_STATE_PATH)) {
      const legacy = JSON.parse(
        await RNFS.readFile(LEGACY_STATE_PATH, 'utf8'),
      ) as Partial<LibrarySnapshot>;
      if (legacy.version !== 1) {
        return null;
      }

      await migrateChaptersMap(legacy.chapters ?? {});
      const meta: LibraryMeta = {
        version: 1,
        readerSettingsVersion: 2,
        books: legacy.books ?? [],
        readingHistory: legacy.readingHistory ?? {},
        bookmarks: legacy.bookmarks ?? {},
        readerSettings: normalizeReaderSettings(
          legacy.readerSettings,
          legacy.readerSettingsVersion,
        ),
        searchHistory: legacy.searchHistory ?? [],
        readingStats: legacy.readingStats,
        profileAppearance: normalizeProfileAppearance(legacy.profileAppearance),
        journals: legacy.journals ?? [],
      };
      await saveLibraryMeta(meta);
      await RNFS.unlink(LEGACY_STATE_PATH).catch(() => {});
      return metaToSnapshot(meta);
    }

    return null;
  };

export const saveLibraryMeta = async (meta: LibraryMeta) => {
  // 提交窗口内内存仍是旧书库，后台自动保存不能排到提交之后覆盖新引用。
  if (restoreCommitting) throw new Error('备份正在提交，暂缓保存旧书库');
  const serialized = JSON.stringify({ ...meta, chapterStorageKeys });
  await queueFileWrite(META_PATH, () =>
    RNFS.writeFile(META_PATH, serialized, 'utf8'),
  );
};

/** 懒加载单本书的章节；无正文文件时返回 null。 */
export const loadBookChapters = async (
  bookId: string,
  signal?: AbortSignal,
): Promise<Chapter[] | null> => {
  throwIfAborted(signal);
  const path = bookChaptersPath(chapterStorageKey(bookId));
  if (!(await RNFS.exists(path))) {
    return null;
  }
  throwIfAborted(signal);
  // 旧文件保持兼容；读取与解码均分块，离开时不会再被 RNFS 内部的整本解码阻塞。
  return readChapterFile(path, signal);
};

export const saveBookChapters = async (bookId: string, chapters: Chapter[]) =>
  writeChapters(chapterStorageKey(bookId), chapters);

const writeChapters = async (bookId: string, chapters: Chapter[]) => {
  const path = bookChaptersPath(bookId);
  const serialized = JSON.stringify(chapters);
  await queueFileWrite(path, async () => {
    await RNFS.mkdir(BOOK_CHAPTERS_DIR);
    await RNFS.writeFile(path, serialized, 'utf8');
  });
};

export const deleteBookChapters = async (bookId: string) =>
  deleteChapters(chapterStorageKey(bookId));

const deleteChapters = async (bookId: string) => {
  const path = bookChaptersPath(bookId);
  await queueFileWrite(path, async () => {
    if (await RNFS.exists(path)) await RNFS.unlink(path);
  });
};

/**
 * 正文先写独立副本，元数据是唯一提交点；任何写入失败都不能覆盖正在使用的原正文。
 */
export const replaceLibraryFromBackup = async (
  meta: LibraryMeta,
  chapters: Record<string, Chapter[]>,
) => {
  if (restoreInProgress) throw new Error('备份正在恢复，请稍候');
  restoreInProgress = true;
  const stagedKeys: Record<string, string> = {};
  try {
    const previous = await loadLibrarySnapshot();
    const oldKeys = { ...chapterStorageKeys };
    const generation = `restore-${Date.now()}-${++restoreSequence}-${Math.random()
      .toString(36)
      .slice(2)}`;
    // 串行暂存也避免失败返回后仍有其它写任务运行，清理不会与迟到写入竞争。
    for (const book of meta.books) {
      const key = `${generation}/${book.id}`;
      stagedKeys[book.id] = key;
      await writeChapters(key, chapters[book.id] ?? []);
    }
    const stored: StoredLibraryMeta = {
      ...meta,
      chapterStorageKeys: stagedKeys,
    };
    restoreCommitting = true;
    await queueFileWrite(META_PATH, async () => {
      await RNFS.writeFile(META_STAGED_PATH, JSON.stringify(stored), 'utf8');
      if (await RNFS.exists(META_PATH)) {
        if (await RNFS.exists(META_PREVIOUS_PATH))
          await RNFS.unlink(META_PREVIOUS_PATH);
        await RNFS.moveFile(META_PATH, META_PREVIOUS_PATH);
      }
      try {
        await RNFS.moveFile(META_STAGED_PATH, META_PATH);
      } catch (error) {
        // 回退移动也失败时保留旧文件，loadLibrarySnapshot 会从保留位置读取。
        if (await RNFS.exists(META_PREVIOUS_PATH)) {
          await RNFS.moveFile(META_PREVIOUS_PATH, META_PATH).catch(() => {});
        }
        throw error;
      }
    });
    chapterStorageKeys = stagedKeys;
    // 提交后清理旧副本不阻塞调用方发布新书库；清理失败也不能把已成功恢复误报为失败。
    void Promise.all(
      (previous?.books ?? []).map(book =>
        deleteChapters(oldKeys[book.id] ?? book.id).catch(error =>
          console.warn('[LibraryStorage] stale chapter cleanup failed', error),
        ),
      ),
    );
  } catch (error) {
    await Promise.all(
      Object.values(stagedKeys).map(key => deleteChapters(key).catch(() => {})),
    );
    // 临时元数据从未成为入口，清理失败也不影响旧书库的可读性。
    if (await RNFS.exists(META_STAGED_PATH).catch(() => false))
      await RNFS.unlink(META_STAGED_PATH).catch(() => {});
    throw error;
  } finally {
    restoreCommitting = false;
    restoreInProgress = false;
  }
};
