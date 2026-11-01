/// <reference lib="dom" />
/**
 * 书库持久化：Web 端 meta 存 localStorage，章节正文存 IndexedDB。
 *
 * 为什么章节不放 localStorage：localStorage 每域仅约 5MB 且写入同步阻塞主线程，
 * 一本 10MB 的书会直接触发 QuotaExceededError（导入后刷新即丢失）。IndexedDB
 * 容量大、异步、structured clone 直接存对象免 JSON 序列化，适合大正文。
 * 无 IndexedDB 的环境（隐私模式 / SSR / 测试）回退到 localStorage 按书分键。
 */

import { throwIfAborted } from './abort';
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
let restoreSequence = 0;

const LEGACY_STATE_KEY = 'swell-novel-library-state-v1';
const LEGACY_CHAPTERS_KEY = 'swell-novel-library-chapters-v1';
const META_KEY = 'swell-novel-library-meta-v1';
const bookChaptersKey = (bookId: string) =>
  `swell-novel-book-chapters-${bookId}`;

// ---- IndexedDB 章节存储（不可用时回退 localStorage） ----

const DB_NAME = 'swell-novel';
const DB_VERSION = 1;
const CHAPTERS_STORE = 'book-chapters';

const hasIDB = () => typeof indexedDB !== 'undefined';

let dbPromise: Promise<IDBDatabase> | null = null;
const openDB = (): Promise<IDBDatabase> => {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CHAPTERS_STORE)) {
          db.createObjectStore(CHAPTERS_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
};

const idbGet = (bookId: string): Promise<Chapter[] | null> =>
  openDB().then(
    db =>
      new Promise<Chapter[] | null>((resolve, reject) => {
        const req = db
          .transaction(CHAPTERS_STORE, 'readonly')
          .objectStore(CHAPTERS_STORE)
          .get(bookId);
        req.onsuccess = () => resolve((req.result as Chapter[]) ?? null);
        req.onerror = () => reject(req.error);
      }),
  );

const idbPut = (bookId: string, chapters: Chapter[]): Promise<void> =>
  openDB().then(
    db =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(CHAPTERS_STORE, 'readwrite');
        tx.objectStore(CHAPTERS_STORE).put(chapters, bookId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('章节存储事务已取消'));
      }),
  );

const idbDelete = (bookId: string): Promise<void> =>
  openDB().then(
    db =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(CHAPTERS_STORE, 'readwrite');
        tx.objectStore(CHAPTERS_STORE).delete(bookId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('章节存储事务已取消'));
      }),
  );

// ---- 通用 ----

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

// 把整库章节 Map 拆存为按书条目（用于迁移旧的单文件正文）。
const migrateChaptersMap = async (map: Record<string, Chapter[]>) => {
  await Promise.all(
    Object.entries(map).map(([bookId, chapters]) =>
      saveBookChapters(bookId, chapters),
    ),
  );
};

export const loadLibrarySnapshot =
  async (): Promise<LibrarySnapshot | null> => {
    const metaRaw = window.localStorage.getItem(META_KEY);
    if (metaRaw) {
      const meta = JSON.parse(metaRaw) as Partial<StoredLibraryMeta>;
      chapterStorageKeys = meta.chapterStorageKeys ?? {};
      if (meta.version !== 1) {
        return null;
      }

      // 迁移 Phase 1 遗留的单文件正文（若存在）为按书条目。
      const monoRaw = window.localStorage.getItem(LEGACY_CHAPTERS_KEY);
      if (monoRaw) {
        const mono = JSON.parse(monoRaw) as {
          chapters?: Record<string, Chapter[]>;
        };
        await migrateChaptersMap(mono.chapters ?? {});
        window.localStorage.removeItem(LEGACY_CHAPTERS_KEY);
      }

      return metaToSnapshot(meta);
    }

    chapterStorageKeys = {};
    // 迁移更早的单文件快照（books + chapters 混在一起）。
    const raw = window.localStorage.getItem(LEGACY_STATE_KEY);
    if (!raw) {
      return null;
    }
    const legacy = JSON.parse(raw) as Partial<LibrarySnapshot>;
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
    window.localStorage.removeItem(LEGACY_STATE_KEY);
    return metaToSnapshot(meta);
  };

export const saveLibraryMeta = async (meta: LibraryMeta) => {
  window.localStorage.setItem(
    META_KEY,
    JSON.stringify({ ...meta, chapterStorageKeys }),
  );
};

/** 懒加载单本书的章节；无正文时返回 null。 */
export const loadBookChapters = async (
  bookId: string,
  signal?: AbortSignal,
): Promise<Chapter[] | null> => {
  throwIfAborted(signal);
  if (hasIDB()) {
    const chapters = await idbGet(chapterStorageKey(bookId));
    throwIfAborted(signal);
    return chapters;
  }
  const raw = window.localStorage.getItem(
    bookChaptersKey(chapterStorageKey(bookId)),
  );
  return raw ? (JSON.parse(raw) as Chapter[]) : null;
};

export const saveBookChapters = async (bookId: string, chapters: Chapter[]) =>
  writeChapters(chapterStorageKey(bookId), chapters);

const writeChapters = async (bookId: string, chapters: Chapter[]) => {
  if (hasIDB()) {
    await idbPut(bookId, chapters);
    return;
  }
  window.localStorage.setItem(
    bookChaptersKey(bookId),
    JSON.stringify(chapters),
  );
};

export const deleteBookChapters = async (bookId: string) =>
  deleteChapters(chapterStorageKey(bookId));

const deleteChapters = async (bookId: string) => {
  if (hasIDB()) {
    await idbDelete(bookId);
    return;
  }
  window.localStorage.removeItem(bookChaptersKey(bookId));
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
    // localStorage 单键 setItem 成功才提交；超额等异常不会改变旧元数据。
    window.localStorage.setItem(META_KEY, JSON.stringify(stored));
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
    throw error;
  } finally {
    restoreInProgress = false;
  }
};
