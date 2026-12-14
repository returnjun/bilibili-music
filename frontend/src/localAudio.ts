import type { LyricLine } from './library'

export interface StoredLocalAudio {
  key: string
  title: string
  artist: string
  file: Blob
  durationSeconds?: number
  lyrics: LyricLine[]
}

// Some WebKit stores accept binary buffers but reject Blob and File values.
// Keep the existing Blob representation for other stores and old libraries.
type BinaryAudio = Omit<StoredLocalAudio, 'file'> & { bytes: ArrayBuffer; mime: string }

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

      try {
        const request = operation(transaction.objectStore(storeName))
        transaction.oncomplete = () => resolve(request.result)
      } catch (error) {
        // A synchronous clone error on a later file must roll back earlier writes.
        transaction.abort()
        reject(error)
      }
    })
  } finally {
    database.close()
  }
}

export async function listLocalAudio(): Promise<StoredLocalAudio[]> {
  const entries = await transact<(StoredLocalAudio | BinaryAudio)[]>('readonly', store => store.getAll())
  return entries.map(entry => {
    if ('file' in entry) return entry
    const { bytes, mime, ...metadata } = entry
    return { ...metadata, file: new Blob([bytes], { type: mime }) }
  })
}

// All selected bindings commit together. Only an explicit single-file
// replacement may overwrite an existing key, including from another tab.
export async function saveLocalAudio(entries: StoredLocalAudio[], replace = false): Promise<void> {
  if (!entries.length) return
  function write(batch: (StoredLocalAudio | BinaryAudio)[]) {
    return transact('readwrite', store => {
      const requests = batch.map(entry => replace ? store.put(entry) : store.add(entry))
      return requests[requests.length - 1]
    })
  }
  try {
    await write(entries)
  } catch (error) {
    if (!(error instanceof DOMException) || !['UnknownError', 'DataCloneError'].includes(error.name)) throw error
    const binary: BinaryAudio[] = []
    for (const { file, ...metadata } of entries) {
      binary.push({ ...metadata, bytes: await file.arrayBuffer(), mime: file.type })
    }
    await write(binary)
  }
}

export async function removeLocalAudio(key: string): Promise<void> {
  await transact('readwrite', store => store.delete(key))
}
