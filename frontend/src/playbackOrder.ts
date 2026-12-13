import { useLayoutEffect, useState } from 'react'

export const playbackModes = {
  order: '顺序播放',
  list: '歌单循环',
  one: '单曲循环',
  shuffle: '随机循环',
} as const
export type PlaybackMode = keyof typeof playbackModes

export function readPlaybackMode(value: unknown, legacyWrap: unknown): PlaybackMode {
  return typeof value === 'string' && Object.hasOwn(playbackModes, value)
    ? value as PlaybackMode : legacyWrap === true ? 'list' : 'order'
}

// Fisher–Yates on a copy. Don't repeat the last track at a round boundary.
function shuffled(keys: string[], avoidFirst?: string | null, previous?: string[]) {
  const result = keys.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  if (result.length > 1 && result[0] === avoidFirst) {
    const j = 1 + Math.floor(Math.random() * (result.length - 1))
    ;[result[0], result[j]] = [result[j], result[0]]
  }
  if (result.length > 2 && previous && result.every((key, i) => key === previous[i])) {
    const last = result.length - 1
    ;[result[last], result[last - 1]] = [result[last - 1], result[last]]
  }
  return result
}

interface Draw {
  current: string | null
  queue: string[]
  past: string[]
  remaining: string[]
}

function startDraw(queue: string[], current: string | null): Draw {
  const rest = queue.filter(key => key !== current)
  return { queue, current, past: [], remaining: shuffled(rest.length ? rest : queue) }
}

export function usePlaybackOrder(queue: string[], current: string | null, mode: PlaybackMode) {
  const [draw, setDraw] = useState<Draw>()
  const random = mode === 'shuffle'
  useLayoutEffect(() => {
    if (!random) {
      setDraw(undefined)
    } else if (!draw || draw.current !== current) {
      setDraw(startDraw(queue, current))
    } else if (draw.queue !== queue) {
      const keys = new Set(queue)
      const previous = new Set(draw.queue)
      const added = queue.filter(key => !previous.has(key) && key !== current)
      const remaining = draw.remaining.filter(key => keys.has(key))
      remaining.push(...shuffled(added))
      if (remaining.length > 1 && remaining[0] === current) remaining.push(remaining.shift()!)
      setDraw({ current, queue, past: draw.past.filter(key => keys.has(key)),
        remaining: remaining.length ? remaining : shuffled(queue, current) })
    }
  }, [queue, current, random, draw])

  function adjacent(direction: -1 | 1) {
    if (!queue.length) return
    if (random) return direction === 1 ? draw?.remaining[0] : draw?.past.at(-1)
    const index = current ? queue.indexOf(current) : -1
    if (index < 0) return queue[direction === 1 ? 0 : queue.length - 1]
    const next = index + direction
    if (mode === 'list') return queue[(next + queue.length) % queue.length]
    return queue[next]
  }

  function step(direction: -1 | 1) {
    const key = adjacent(direction)
    if (random && key && draw) {
      if (direction === -1) {
        setDraw({ queue, current: key, past: draw.past.slice(0, -1),
          remaining: current ? [current, ...draw.remaining] : draw.remaining })
      } else {
        const past = current && current !== key ? [...draw.past, current].slice(-Math.max(queue.length, 100)) : draw.past
        const rest = draw.remaining.slice(1)
        setDraw({ queue, current: key, past,
          remaining: rest.length ? rest : shuffled(queue, key, [...past, key].slice(-queue.length)) })
      }
    }
    return key
  }

  function startPlaylist(keys: string[], selected?: string) {
    const first = selected ?? (random ? shuffled(keys, current)[0] : keys[0])
    if (random && first) setDraw(startDraw(keys, first))
    return first
  }

  function insertNext(key: string) {
    if (!random || !draw) return
    setDraw({ ...draw, queue: [...draw.queue, key], remaining: [key, ...draw.remaining.filter(k => k !== key)] })
  }

  const next = adjacent(1)
  const afterEnd = mode === 'one' && current ? current : next
  return { previous: adjacent(-1), next, afterEnd, step, startPlaylist, insertNext }
}
