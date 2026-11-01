import type { LibraryMeta } from '../src/utils/libraryStorage';

const metaKey = 'swell-novel-library-meta-v1';
const contents = (id: string, prefix: string) => [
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
  bookmarks: {},
});

afterEach(() => {
  delete (globalThis as any).indexedDB;
  delete (globalThis as any).window;
});

describe.each(['localStorage', 'IndexedDB'])(
  '%s restore transaction',
  backend => {
    it.each(['chapter', 'metadata'])(
      'preserves the old library on %s failure and supports retry',
      async failure => {
        jest.resetModules();
        const disk = new Map<string, string>();
        const idb = new Map<string, unknown>();
        let injecting = false;
        (globalThis as any).window = {
          localStorage: {
            getItem: (key: string) => disk.get(key) ?? null,
            setItem: (key: string, value: string) => {
              if (
                injecting &&
                ((failure === 'metadata' && key === metaKey) ||
                  (failure === 'chapter' &&
                    key.startsWith('swell-novel-book-chapters-restore-') &&
                    key.endsWith('/b')))
              ) {
                throw new Error('injected');
              }
              disk.set(key, value);
            },
            removeItem: (key: string) => disk.delete(key),
          },
        };
        if (backend === 'IndexedDB') {
          // 模拟事务完成/中止事件；失败写入不提交，用于验证恢复必须等待事务而非请求成功。
          (globalThis as any).indexedDB = {
            open: () => {
              const request: any = {};
              request.result = {
                transaction: () => {
                  const tx: any = {};
                  tx.objectStore = () => ({
                    get: (key: string) => {
                      const read: any = {};
                      Promise.resolve().then(() => {
                        read.result = idb.get(key);
                        read.onsuccess();
                      });
                      return read;
                    },
                    put: (value: unknown, key: string) => {
                      Promise.resolve().then(() => {
                        if (
                          injecting &&
                          failure === 'chapter' &&
                          key.startsWith('restore-') &&
                          key.endsWith('/b')
                        ) {
                          tx.error = new Error('injected');
                          tx.onabort();
                        } else {
                          idb.set(key, value);
                          tx.oncomplete();
                        }
                      });
                    },
                    delete: (key: string) => {
                      Promise.resolve().then(() => {
                        idb.delete(key);
                        tx.oncomplete();
                      });
                    },
                  });
                  return tx;
                },
              };
              Promise.resolve().then(() => request.onsuccess());
              return request;
            },
          };
        }
        let storage = require('../src/utils/libraryStorage.web');
        await storage.saveLibraryMeta(meta('old-'));
        for (const id of ['a', 'b'])
          await storage.saveBookChapters(id, contents(id, 'old-'));
        injecting = true;
        await expect(
          storage.replaceLibraryFromBackup(meta('new-'), {
            a: contents('a', 'new-'),
            b: contents('b', 'new-'),
          }),
        ).rejects.toThrow('injected');

        jest.resetModules();
        storage = require('../src/utils/libraryStorage.web');
        expect((await storage.loadLibrarySnapshot()).books).toEqual(
          meta('old-').books,
        );
        expect((await storage.loadLibrarySnapshot()).readingHistory).toEqual(
          meta('old-').readingHistory,
        );
        for (const id of ['a', 'b'])
          expect(await storage.loadBookChapters(id)).toEqual(
            contents(id, 'old-'),
          );

        injecting = false;
        await storage.replaceLibraryFromBackup(meta('new-'), {
          a: contents('a', 'new-'),
          b: contents('b', 'new-'),
        });
        await storage.saveLibraryMeta(meta('new-'));
        jest.resetModules();
        storage = require('../src/utils/libraryStorage.web');
        expect((await storage.loadLibrarySnapshot()).books).toEqual(
          meta('new-').books,
        );
        for (const id of ['a', 'b'])
          expect(await storage.loadBookChapters(id)).toEqual(
            contents(id, 'new-'),
          );
        await storage.saveBookChapters('a', contents('a', 'edited-'));
        expect(await storage.loadBookChapters('a')).toEqual(
          contents('a', 'edited-'),
        );
        await storage.deleteBookChapters('b');
        expect(await storage.loadBookChapters('b')).toBeNull();
      },
    );
  },
);
