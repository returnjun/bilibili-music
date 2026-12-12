import type { LyricLine } from './library'

export interface StoredLocalAudio {
  key: string
  title: string
  artist: string
  file: Blob
  lyrics: LyricLine[]
}

const databaseName = 'music-player-local-audio'
const storeName = 'recordings'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    let blocked = false

    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: 'key' })
    }
    request.onerror = () => reject(request.error ?? new Error('无法打开此浏览器的音频库。'))
    request.onblocked = () => {
      blocked = true
      reject(new Error('请关闭其他音乐播放器标签页后重试。'))
    }
    request.onsuccess = () => {
      const database = request.result
      if (blocked) {
        database.close()
        return
      }
      database.onversionchange = () => database.close()
      resolve(database)
    }
  })
}

async function transact<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode)
      transaction.onabort = () => reject(transaction.error ?? new Error('无法完成此浏览器的音频存储操作。'))

      const request = operation(transaction.objectStore(storeName))
      transaction.oncomplete = () => resolve(request.result)
    })
  } finally {
    database.close()
  }
}

export function listLocalAudio(): Promise<StoredLocalAudio[]> {
  return transact<StoredLocalAudio[]>('readonly', store => store.getAll())
}

export async function saveLocalAudio(entry: StoredLocalAudio): Promise<void> {
  await transact('readwrite', store => store.put(entry))
}

export async function removeLocalAudio(key: string): Promise<void> {
  await transact('readwrite', store => store.delete(key))
}
