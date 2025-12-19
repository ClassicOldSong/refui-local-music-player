import { computed, createDefer, onCondition, signal, watch, type Signal } from 'refui/signal'
import { clamp } from './lib/format'
import { fileFromTrack, tracksFromDirectoryHandle, tracksFromFileList, type Track } from './lib/files'
import { extractMetadata } from './lib/metadata'

export type RepeatMode = 'off' | 'one' | 'all'

// --- State ---

export const audioEl = signal<HTMLAudioElement | null>(null)
export const canvasEl = signal<HTMLCanvasElement | null>(null)

export const tracks = signal<Track[]>([])
export const currentId = signal<string | null>(null)
export const isPlaying = signal(false)
export const shuffle = signal(false)
export const repeat = signal<RepeatMode>('all')
export const recursive = signal(true)

export const query = signal('')
export const sortMode = signal<'path' | 'title'>('path')

export const loadBusy = signal(false)
export const error = signal<string | null>(null)

export const currentTime = signal(0)
export const duration = signal(0)
export const volume = signal(1)
export const volume01 = computed(() => clamp(volume.value, 0, 1))

export const scrubbing = signal(false)
export const scrubTime = signal(0)
export const progressTime = computed(() => (scrubbing.value ? scrubTime.value : currentTime.value))

export const seekTarget = signal<number | null>(null)

// --- Computed ---

export const trackCountLabel = computed(() => `${tracks.value.length} tracks`)
export const recursiveLabel = computed(() => (recursive.value ? 'RECURSIVE' : 'FLAT'))

export const sortedTracks = computed(() => {
  const list = tracks.value.slice()
  if (sortMode.value === 'title') list.sort((a, b) => a.title.localeCompare(b.title))
  else list.sort((a, b) => a.path.localeCompare(b.path))
  return list
})

export const filteredTracks = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return sortedTracks.value
  return sortedTracks.value.filter((t) => {
    const hay = `${t.title} ${t.artist ?? ''} ${t.path}`.toLowerCase()
    return hay.includes(q)
  })
})

export const currentTrack = computed(() => {
  const id = currentId.value
  const list = tracks.value
  if (!id) return null
  return list.find((t) => t.id === id) ?? null
})

// Safe track for derived extraction
export const safeCurrentTrack = computed(() => currentTrack.value ?? ({} as any))

export const currentIndex = computed(() => {
  const id = currentId.value
  if (!id) return -1
  return tracks.value.findIndex((t) => t.id === id)
})

export const supportsDirPicker = computed(() => typeof window.showDirectoryPicker === 'function')

export const isCurrentTrack = onCondition(currentId)
export const currentStateKey = computed(() => {
  const id = currentId.value
  const playing = isPlaying.value
  if (!id) return null
  return `${id}:${playing ? 'play' : 'pause'}`
})
export const isCurrentState = onCondition(currentStateKey)

// --- Logic / Actions ---

const deferSeek = createDefer<number>((cb) => {
  const id = window.setTimeout(cb, 90)
  return () => window.clearTimeout(id)
})
export const debouncedSeek = deferSeek((commit) => {
  const t = seekTarget.value
  if (t === null) return
  commit(t)
})

let currentUrl: string | null = null

function revokeCurrentUrl() {
  if (currentUrl) URL.revokeObjectURL(currentUrl)
  currentUrl = null
}

export async function setSourceToTrack(track: Track) {
  const el = audioEl.value
  if (!el) return
  error.value = null

  try {
    revokeCurrentUrl()
    const file = await fileFromTrack(track)
    const url = URL.createObjectURL(file)
    currentUrl = url
    el.src = url
    el.currentTime = 0
    currentTime.value = 0

    if (track.sampleRate.value === undefined) {
      const meta = await extractMetadata(file)
      if (meta.sampleRate) {
        track.sampleRate.value = meta.sampleRate
        track.bitDepth.value = meta.bitDepth
        track.channels.value = meta.channels
      }
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

export async function playById(id: string) {
  const el = audioEl.value
  const t = tracks.value.find((x) => x.id === id)
  if (!el || !t) return
  currentId.value = id
  await setSourceToTrack(t)
  try {
    await el.play()
    isPlaying.value = true
  } catch (e) {
    isPlaying.value = false
    error.value = e instanceof Error ? e.message : String(e)
  }
}

export async function togglePlay() {
  const el = audioEl.value
  if (!el) return
  if (!currentId.value) {
    const first = tracks.value[0]
    if (first) await playById(first.id)
    return
  }
  if (el.paused) {
    try {
      await el.play()
      isPlaying.value = true
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    }
  } else {
    el.pause()
    isPlaying.value = false
  }
}

function pickNextIndex(direction: 1 | -1): number {
  const list = tracks.value
  if (!list.length) return -1
  const idx = currentIndex.value
  if (shuffle.value) {
    if (list.length === 1) return 0
    let next = idx
    for (let attempts = 0; attempts < 10 && next === idx; attempts++) {
      next = Math.floor(Math.random() * list.length)
    }
    return next === -1 ? 0 : next
  }
  if (idx === -1) return 0
  return idx + direction
}

export async function next() {
  const list = tracks.value
  if (!list.length) return
  let idx = pickNextIndex(1)
  if (idx >= list.length) {
    if (repeat.value === 'all') idx = 0
    else return
  }
  const t = list[idx]
  if (t) await playById(t.id)
}

export async function prev() {
  const list = tracks.value
  if (!list.length) return
  let idx = pickNextIndex(-1)
  if (idx < 0) {
    if (repeat.value === 'all') idx = list.length - 1
    else idx = 0
  }
  const t = list[idx]
  if (t) await playById(t.id)
}

export function cycleRepeat() {
  repeat.value = repeat.value === 'off' ? 'all' : repeat.value === 'all' ? 'one' : 'off'
}

export function stopPlayback() {
  const el = audioEl.value
  if (el) {
    el.pause()
    el.removeAttribute('src')
    el.load()
  }
  revokeCurrentUrl()
  isPlaying.value = false
  currentTime.value = 0
  duration.value = 0
}

export function clearLibrary() {
  stopPlayback()
  tracks.value = []
  currentId.value = null
  query.value = ''
  error.value = null
}

export async function chooseFolder() {
  error.value = null
  if (!window.showDirectoryPicker) {
    error.value = 'Browser does not support folder picking. Use the fallback.'
    return
  }
  loadBusy.value = true
  try {
    const dir = await window.showDirectoryPicker({ mode: 'read' })
    const list = await tracksFromDirectoryHandle(dir, { recursive: recursive.value })
    stopPlayback()
    tracks.value = list
    currentId.value = null
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loadBusy.value = false
  }
}

export async function onFolderInputChange(ev: Event) {
  const input = ev.target as HTMLInputElement | null
  const list = input?.files
  if (!list) return
  loadBusy.value = true
  error.value = null
  try {
    const library = await tracksFromFileList(list)
    stopPlayback()
    tracks.value = library
    currentId.value = null
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loadBusy.value = false
    if (input) input.value = ''
  }
}

export function seekTo(value: number) {
  const el = audioEl.value
  if (!el) return
  el.currentTime = value
  currentTime.value = value
}

// Watcher for debounced seeking
watch(() => {
  const t = debouncedSeek.value
  if (t !== undefined) seekTo(t)
})
