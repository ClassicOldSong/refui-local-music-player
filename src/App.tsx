import { For, If } from 'refui'
import { computed, createDefer, onCondition, onDispose, signal, useEffect, watch } from 'refui/signal'
import { clamp, formatTime } from './lib/format'
import { fileFromTrack, tracksFromDirectoryHandle, tracksFromFileList, type Track } from './lib/files'

type RepeatMode = 'off' | 'one' | 'all'

export default function App() {
  const audioEl = signal<HTMLAudioElement | null>(null)
  const listEl = signal<HTMLDivElement | null>(null)
  const currentUrl = signal<string | null>(null)

  const tracks = signal<Track[]>([])
  const currentId = signal<string | null>(null)
  const isPlaying = signal(false)
  const shuffle = signal(false)
  const repeat = signal<RepeatMode>('all')
  const recursive = signal(true)

  const query = signal('')
  const sortMode = signal<'path' | 'title'>('path')

  const loadBusy = signal(false)
  const error = signal<string | null>(null)

  const currentTime = signal(0)
  const duration = signal(0)
  const volume = signal(1)
  const volume01 = computed(() => clamp(volume.value, 0, 1))

  const scrubbing = signal(false)
  const scrubTime = signal(0)
  const progressTime = computed(() => (scrubbing.value ? scrubTime.value : currentTime.value))

  const seekTarget = signal<number | null>(null)
  const deferSeek = createDefer<number>((cb) => {
    const id = window.setTimeout(cb, 90)
    return () => window.clearTimeout(id)
  })
  const debouncedSeek = deferSeek((commit) => {
    const t = seekTarget.value
    if (t === null) return
    commit(t)
  })

  const isCurrentTrack = onCondition(currentId)
  const currentStateKey = computed(() => {
    const id = currentId.value
    const playing = isPlaying.value
    if (!id) return null
    return `${id}:${playing ? 'play' : 'pause'}`
  })
  const isCurrentState = onCondition(currentStateKey)

  const supportsDirPicker = computed(() => typeof window.showDirectoryPicker === 'function')
  const trackCountLabel = computed(() => `${tracks.value.length} tracks`)
  const recursiveLabel = computed(() => (recursive.value ? 'RECURSIVE' : 'FLAT'))

  const sortedTracks = computed(() => {
    const list = tracks.value.slice()
    if (sortMode.value === 'title') list.sort((a, b) => a.title.localeCompare(b.title))
    else list.sort((a, b) => a.path.localeCompare(b.path))
    return list
  })

  const filteredTracks = computed(() => {
    const q = query.value.trim().toLowerCase()
    if (!q) return sortedTracks.value
    return sortedTracks.value.filter((t) => {
      const hay = `${t.title} ${t.artist ?? ''} ${t.path}`.toLowerCase()
      return hay.includes(q)
    })
  })

  const currentTrack = computed(() => {
    const id = currentId.value
    if (!id) return null
    return tracks.value.find((t) => t.id === id) ?? null
  })

  const currentIndex = computed(() => {
    const id = currentId.value
    if (!id) return -1
    return tracks.value.findIndex((t) => t.id === id)
  })

  const repeatLabel = computed(() => {
    switch (repeat.value) {
      case 'off':
        return 'REP:OFF'
      case 'one':
        return 'REP:ONE'
      case 'all':
        return 'REP:ALL'
    }
  })

  function revokeCurrentUrl() {
    const url = currentUrl.value
    if (url) URL.revokeObjectURL(url)
    currentUrl.value = null
  }

  // Cleanup object URL on unmount.
  onDispose(() => revokeCurrentUrl())

  async function setSourceToTrack(track: Track) {
    const el = audioEl.value
    if (!el) return
    error.value = null

    try {
      revokeCurrentUrl()
      const file = await fileFromTrack(track)
      const url = URL.createObjectURL(file)
      currentUrl.value = url
      el.src = url
      el.currentTime = 0
      currentTime.value = 0
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    }
  }

  async function playById(id: string) {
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

  async function togglePlay() {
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

  async function next() {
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

  async function prev() {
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

  function cycleRepeat() {
    repeat.value = repeat.value === 'off' ? 'all' : repeat.value === 'all' ? 'one' : 'off'
  }

  function clearLibrary() {
    const el = audioEl.value
    if (el) {
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
    revokeCurrentUrl()
    tracks.value = []
    currentId.value = null
    isPlaying.value = false
    currentTime.value = 0
    duration.value = 0
    query.value = ''
    error.value = null
  }

  function scrollCurrentIntoView() {
    const id = currentId.value
    const container = listEl.value
    if (!id || !container) return

    const nodes = container.querySelectorAll<HTMLElement>('[data-track-id]')
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i]
      if (el.dataset.trackId === id) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        return
      }
    }
  }

  function stopPlayback() {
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

  async function chooseFolder() {
    error.value = null
    if (!window.showDirectoryPicker) {
      error.value = 'Your browser does not support folder picking here. Use the fallback folder input.'
      return
    }
    loadBusy.value = true
    try {
      const dir = await window.showDirectoryPicker({ mode: 'read' })
      const list = await tracksFromDirectoryHandle(dir, { recursive: recursive.value })
      stopPlayback()
      tracks.value = list
      currentId.value = null
      isPlaying.value = false
      currentTime.value = 0
      duration.value = 0
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      loadBusy.value = false
    }
  }

  async function onFolderInputChange(ev: Event) {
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
      isPlaying.value = false
      currentTime.value = 0
      duration.value = 0
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    } finally {
      loadBusy.value = false
      if (input) input.value = ''
    }
  }

  function seekTo(value: number) {
    const el = audioEl.value
    if (!el) return
    el.currentTime = value
    currentTime.value = value
  }

  // Wire up audio events and cleanup.
  useEffect(() => {
    const el = audioEl.value
    if (!el) return

    const onTime = () => {
      if (!scrubbing.value) currentTime.value = el.currentTime || 0
      duration.value = Number.isFinite(el.duration) ? el.duration : 0
    }
    const onPlay = () => { isPlaying.value = true }
    const onPause = () => { isPlaying.value = false }
    const onLoaded = () => {
      duration.value = Number.isFinite(el.duration) ? el.duration : 0
    }
    const onEnded = async () => {
      if (repeat.value === 'one') {
        el.currentTime = 0
        try { await el.play() } catch {}
        return
      }
      if (repeat.value === 'all') {
        await next()
        return
      }
      // Repeat off: do not auto-advance.
      isPlaying.value = false
    }

    el.addEventListener('timeupdate', onTime)
    el.addEventListener('loadedmetadata', onLoaded)
    el.addEventListener('play', onPlay)
    el.addEventListener('pause', onPause)
    el.addEventListener('ended', onEnded)

    return () => {
      el.removeEventListener('timeupdate', onTime)
      el.removeEventListener('loadedmetadata', onLoaded)
      el.removeEventListener('play', onPlay)
      el.removeEventListener('pause', onPause)
      el.removeEventListener('ended', onEnded)
    }
  })

  // Debounced seeks from the progress bar.
  watch(() => {
    const el = audioEl.value
    const t = debouncedSeek.value
    if (!el || t === undefined) return
    seekTo(t)
  })

  // Keyboard shortcuts (space, arrows, S, R).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const isTyping =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || (target as any)?.isContentEditable
      if (isTyping) return

      if (e.code === 'Space') {
        e.preventDefault()
        void togglePlay()
        return
      }
      if (e.key === 'ArrowRight') return void next()
      if (e.key === 'ArrowLeft') return void prev()
      if (e.key.toLowerCase() === 's') shuffle.value = !shuffle.value
      if (e.key.toLowerCase() === 'r') cycleRepeat()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  return (
    <div class="app">
      <div class="topbar">
        <div class="brand">
          <div class="logo" />
          <div>
            <div class="title">Local Music Player</div>
            <div class="subtitle">rEFui + Files API</div>
          </div>
        </div>

        <div class="toolbar">
          <input
            class="input"
            placeholder="Search title, artist, path…"
            value={query}
            on:input={(e: Event) => { query.value = (e.target as HTMLInputElement).value }}
          />

          <select
            class="select"
            value={sortMode}
            on:change={(e: Event) => { sortMode.value = (e.target as HTMLSelectElement).value as any }}
          >
            <option value="path">Sort: Path</option>
            <option value="title">Sort: Title</option>
          </select>

          <button class="btn ghost small" on:click={() => { recursive.value = !recursive.value }}>
            {recursiveLabel}
          </button>

          <If condition={supportsDirPicker}>
            {() => (
              <button class="btn primary" disabled={loadBusy} on:click={chooseFolder}>
                <span style="opacity: 0.9;">Choose Folder</span>
              </button>
            )}
            {() => (
              <span class="pill">No folder picker in this browser</span>
            )}
          </If>

          <label class="btn" style="position: relative; overflow: hidden;">
            <span style="opacity: 0.9;">Folder Input</span>
            <input
              type="file"
              multiple
              webkitdirectory="true"
              style="position: absolute; inset: 0; opacity: 0; cursor: pointer;"
              on:change={onFolderInputChange}
            />
          </label>

          <button class="btn" disabled={loadBusy} on:click={clearLibrary}>
            Clear
          </button>
        </div>
      </div>

      <div class="content">
        <div class="panel library">
          <div class="libraryHeader">
            <h2>Library</h2>
            <div style="display: flex; gap: 10px; align-items: center;">
              <span class="pill">{trackCountLabel}</span>
              <If condition={loadBusy}>
                {() => <span class="pill">Scanning…</span>}
              </If>
              <button
                class="btn ghost small"
                disabled={computed(() => !currentId.value)}
                on:click={scrollCurrentIntoView}
                title="Scroll the current playing track into view"
              >
                To Playing
              </button>
            </div>
          </div>

          <div class="list" $ref={listEl}>
            <If condition={computed(() => !tracks.value.length)}>
              {() => (
                <div style="padding: 10px;">
                  <div class="notice">
                    Pick a folder to load songs. Keyboard shortcuts: <span style="font-family: var(--mono);">Space</span> play/pause,
                    <span style="font-family: var(--mono);"> ←/→ </span> prev/next, <span style="font-family: var(--mono);">S</span> shuffle,
                    <span style="font-family: var(--mono);">R</span> repeat.
                  </div>
                  <If condition={computed(() => !supportsDirPicker.value)}>
                    {() => (
                      <div class="notice" style="margin-top: 10px;">
                        Your browser doesn’t support `showDirectoryPicker` here. Use <b>Folder Input</b> to load a directory.
                      </div>
                    )}
                  </If>
                </div>
              )}
            </If>

            <If condition={computed(() => !!error.value)}>
              {() => (
                <div style="padding: 10px;">
                  <div class="notice error">{error}</div>
                </div>
              )}
            </If>

            <For entries={filteredTracks} track="id" indexed>
              {({ item, index }: { item: Track; index: any }) => {
                const active = isCurrentTrack(item.id)
                const playing = isCurrentState(`${item.id}:play`)
                const paused = isCurrentState(`${item.id}:pause`)

                const idxText = computed(() => {
                  const isPlay = playing.value
                  const isPause = paused.value
                  const idx = index.value
                  if (isPlay) return '▶'
                  if (isPause) return 'Ⅱ'
                  return String(idx + 1)
                })
                const idxPlayingClass = computed(() => {
                  const isPlay = playing.value
                  paused.value // track paused too (avoid branch dependency holes)
                  return isPlay
                })

                return (
                <div
                  class="row"
                  class:active={active}
                  data-track-id={item.id}
                  on:click={() => { void playById(item.id) }}
                  title={item.path}
                >
                  <div class="idx" class:playing={idxPlayingClass}>
                    {idxText}
                  </div>
                  <div class="meta">
                    <div class="name">{item.title}</div>
                    <div class="artist">{computed(() => item.artist ?? 'Unknown Artist')}</div>
                  </div>
                  <div class="path">{item.path}</div>
                </div>
                )
              }}
            </For>
          </div>
        </div>

        <div class="panel now">
          <div class="nowHeader">
            <h2>Now Playing</h2>
            <span class="pill">{repeatLabel}</span>
          </div>

          <div class="nowBody">
            <div class={computed(() => `art${isPlaying.value ? '' : ' paused'}`)} />

            <div>
              <div class="nowTitle">{computed(() => currentTrack.value?.title ?? 'Pick a track')}</div>
              <div class="nowArtist">{computed(() => currentTrack.value?.artist ?? '—')}</div>
              <div class="muted" style="font-family: var(--mono); font-size: 11px; margin-top: 6px;">
                {computed(() => currentTrack.value?.path ?? '')}
              </div>
            </div>

            <div class="progress">
              <input
                class="range"
                type="range"
                min="0"
                max={computed(() => String(Math.max(0, duration.value || 0)))}
                step="0.01"
                value={computed(() => String(progressTime.value))}
                on:pointerdown={() => {
                  scrubbing.value = true
                  scrubTime.value = currentTime.value
                }}
                on:pointerup={() => { scrubbing.value = false }}
                on:change={() => { scrubbing.value = false }}
                on:input={(e: Event) => {
                  const v = (e.target as HTMLInputElement).valueAsNumber
                  const next = Number.isFinite(v) ? v : 0
                  scrubTime.value = next
                  seekTarget.value = next
                }}
              />
              <div class="timeRow">
                <span>{computed(() => formatTime(progressTime.value))}</span>
                <span>{computed(() => formatTime(duration.value))}</span>
              </div>
            </div>

            <div class="controls">
              <button class="iconBtn" on:click={() => { void prev() }} disabled={computed(() => !tracks.value.length)}>
                <span style="font-family: var(--mono); font-size: 12px; opacity: 0.92;">PREV</span>
              </button>
              <button
                class={computed(() => `iconBtn${shuffle.value ? ' active' : ''}`)}
                on:click={() => { shuffle.value = !shuffle.value }}
                disabled={computed(() => !tracks.value.length)}
              >
                <span style="font-family: var(--mono); font-size: 12px; opacity: 0.92;">SHUF</span>
              </button>
              <button class="iconBtn primary" on:click={() => { void togglePlay() }} disabled={computed(() => !tracks.value.length)}>
                <span style="font-family: var(--mono); font-size: 13px;">
                  {computed(() => (isPlaying.value ? 'PAUSE' : 'PLAY'))}
                </span>
              </button>
              <button
                class={computed(() => `iconBtn${repeat.value !== 'off' ? ' active' : ''}`)}
                on:click={cycleRepeat}
                disabled={computed(() => !tracks.value.length)}
              >
                <span style="font-family: var(--mono); font-size: 12px; opacity: 0.92;">REPT</span>
              </button>
              <button class="iconBtn" on:click={() => { void next() }} disabled={computed(() => !tracks.value.length)}>
                <span style="font-family: var(--mono); font-size: 12px; opacity: 0.92;">NEXT</span>
              </button>
            </div>

            <div class="volume">
              <div class="volLabel">VOL</div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={volume}
                on:input={(e: Event) => {
                  const next = Number.parseFloat((e.target as HTMLInputElement).value)
                  volume.value = Number.isFinite(next) ? next : 0
                }}
              />
              <span class="pill">{computed(() => `${Math.round(volume01.value * 100)}%`)}</span>
            </div>

            <audio $ref={audioEl} preload="metadata" volume={volume01} />
          </div>
        </div>
      </div>
    </div>
  )
}
