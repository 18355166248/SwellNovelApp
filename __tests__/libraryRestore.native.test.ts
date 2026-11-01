import RNFS from 'react-native-fs';
import type { LibraryMeta } from '../src/utils/libraryStorage';

jest.mock('../src/utils/readChapterFile', () => ({
  readChapterFile: async (path: string) =>
    JSON.parse(await require('react-native-fs').readFile(path, 'utf8')),
}));

const metaPath = '/mock-documents/library-meta-v1.json';
const previousPath = '/mock-documents/library-meta-before-restore.json';
const pathFor = (id: string) =>
  '/mock-documents/book-chapters/' + encodeURIComponent(id) + '.json';
const chapters = (id: string, prefix: string) => [
  {
    id: prefix + id,
    bookId: id,
    title: prefix,
    content: prefix,
    order: 0,
  },
];
const meta = (prefix: string): LibraryMeta => ({
  version: 1,
  books: ['a', 'b'].map(id => ({
    id,
    title: id,
    author: '',
    addedAt: 1,
    updatedAt: 1,
    progress: 20,
    currentChapterId: prefix + id,
  })),
  readingHistory: {
    a: { bookId: 'a', chapterId: prefix + 'a', position: 2, updatedAt: 1 },
  },
  bookmarks: {
    a: [
      {
        id: 'mark',
        bookId: 'a',
        chapterId: prefix + 'a',
        position: 2,
        createdAt: 1,
      },
    ],
  },
});
let disk: Map<string, string>;
let storage: typeof import('../src/utils/libraryStorage');
beforeEach(() => {
  jest.resetModules();
  // resetModules 后使用同一份新加载的原生 mock。
  const native = require('react-native-fs') as typeof RNFS;
  disk = new Map([
    [metaPath, JSON.stringify(meta('old-'))],
    [pathFor('a'), JSON.stringify(chapters('a', 'old-'))],
    [pathFor('b'), JSON.stringify(chapters('b', 'old-'))],
  ]);
  native.exists = jest.fn(async path => disk.has(path));
  native.mkdir = jest.fn(async () => undefined);
  native.readFile = jest.fn(async path => disk.get(path)!);
  native.writeFile = jest.fn(async (path, value) => {
    disk.set(path, value);
  });
  native.unlink = jest.fn(async path => {
    disk.delete(path);
  });
  native.moveFile = jest.fn(async (from, to) => {
    if (!disk.has(from) || disk.has(to)) throw new Error('move failed');
    disk.set(to, disk.get(from)!);
    disk.delete(from);
  });
  storage = require('../src/utils/libraryStorage');
});

async function assertOriginal() {
  // 重新加载模块模拟重启，验证引用不能只在内存中正确。
  jest.resetModules();
  // 保留模拟磁盘的原生实现。
  jest.doMock('react-native-fs', () => nativeForRestart);
  storage = require('../src/utils/libraryStorage');
  const snapshot = await storage.loadLibrarySnapshot();
  expect(snapshot?.books).toEqual(meta('old-').books);
  expect(snapshot?.readingHistory).toEqual(meta('old-').readingHistory);
  expect(snapshot?.bookmarks).toEqual(meta('old-').bookmarks);
  expect(await storage.loadBookChapters('a')).toEqual(chapters('a', 'old-'));
  expect(await storage.loadBookChapters('b')).toEqual(chapters('b', 'old-'));
}
let nativeForRestart: typeof RNFS;

it.each(['chapter', 'metadata', 'commit', 'rollback'])(
  'preserves the original library after %s failure, including restart and retry',
  async failure => {
    const native = require('react-native-fs') as typeof RNFS;
    nativeForRestart = native;
    const write = native.writeFile;
    const move = native.moveFile;
    native.writeFile = jest.fn(async (path, value, encoding) => {
      if (
        failure === 'chapter' &&
        decodeURIComponent(path).includes('/b.json') &&
        path !== pathFor('b')
      )
        throw new Error('injected');
      if (failure === 'metadata' && path.endsWith('pending.json')) {
        disk.set(path, '{"partial":');
        throw new Error('injected');
      }
      return write(path, value, encoding);
    });
    native.moveFile = jest.fn(async (from, to, options) => {
      if (
        (failure === 'commit' || failure === 'rollback') &&
        from.endsWith('pending.json')
      )
        throw new Error('injected');
      if (failure === 'rollback' && from === previousPath)
        throw new Error('injected');
      return move(from, to, options);
    });
    await expect(
      storage.replaceLibraryFromBackup(meta('new-'), {
        a: chapters('a', 'new-'),
        b: chapters('b', 'new-'),
      }),
    ).rejects.toThrow('injected');
    await assertOriginal();
    native.writeFile = write;
    native.moveFile = move;
    await storage.replaceLibraryFromBackup(meta('new-'), {
      a: chapters('a', 'new-'),
      b: chapters('b', 'new-'),
    });
    expect((await storage.loadLibrarySnapshot())?.books).toEqual(
      meta('new-').books,
    );
    expect(await storage.loadBookChapters('a')).toEqual(chapters('a', 'new-'));
    await storage.saveLibraryMeta(meta('new-'));
    jest.resetModules();
    storage = require('../src/utils/libraryStorage');
    expect((await storage.loadLibrarySnapshot())?.books).toEqual(
      meta('new-').books,
    );
    expect(await storage.loadBookChapters('b')).toEqual(chapters('b', 'new-'));
    await storage.saveBookChapters('a', chapters('a', 'edited-'));
    expect(await storage.loadBookChapters('a')).toEqual(
      chapters('a', 'edited-'),
    );
    await storage.deleteBookChapters('b');
    expect(await storage.loadBookChapters('b')).toBeNull();
  },
);

it('blocks old metadata saves during commit and keeps restore successful when old-file cleanup fails', async () => {
  const native = require('react-native-fs') as typeof RNFS;
  const move = native.moveFile;
  let release!: () => void;
  let reached!: () => void;
  const committing = new Promise<void>(resolve => {
    reached = resolve;
  });
  native.moveFile = jest.fn(async (from, to, options) => {
    if (from.endsWith('pending.json')) {
      reached();
      await new Promise<void>(resolve => {
        release = resolve;
      });
    }
    return move(from, to, options);
  });
  native.unlink = jest.fn(async () => {
    throw new Error('cleanup failed');
  });
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const restore = storage.replaceLibraryFromBackup(meta('new-'), {
      a: chapters('a', 'new-'),
      b: chapters('b', 'new-'),
    });
    await committing;
    await expect(storage.saveLibraryMeta(meta('old-'))).rejects.toThrow(
      '备份正在提交',
    );
    release();
    await restore;
    expect((await storage.loadLibrarySnapshot())?.books).toEqual(
      meta('new-').books,
    );
    expect(await storage.loadBookChapters('a')).toEqual(chapters('a', 'new-'));
    expect(await storage.loadBookChapters('b')).toEqual(chapters('b', 'new-'));
  } finally {
    warn.mockRestore();
  }
});

it('can reopen the original library after interruption between metadata moves', async () => {
  const native = require('react-native-fs') as typeof RNFS;
  await native.moveFile(metaPath, previousPath);
  nativeForRestart = native;
  await assertOriginal();
});
