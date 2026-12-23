import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

/** Keys are always made by the server, never taken from an uploaded file name. */
export interface FileStorage {
  save(key: string, content: Buffer): Promise<void>;
  /** Returns null when there is no such file. */
  read(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
}

export const FILE_STORAGE = Symbol('FILE_STORAGE');

/** Keeps files in a folder. Online object storage can replace this without other changes. */
export function createLocalStorage(folder: string): FileStorage {
  const root = resolve(folder);
  return {
    async save(key, content) {
      await mkdir(root, { recursive: true });
      await writeFile(join(root, key), content, { flag: 'wx' });
    },
    async read(key) {
      try {
        return await readFile(join(root, key));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
    },
    async remove(key) {
      await rm(join(root, key), { force: true });
    },
  };
}
