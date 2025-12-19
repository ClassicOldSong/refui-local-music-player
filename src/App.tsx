import { For, If } from 'refui'
import { computed, createDefer, derivedExtract, onCondition, onDispose, signal, useEffect, watch } from 'refui/signal'
import { clamp, formatTime } from './lib/format'
import { fileFromTrack, tracksFromDirectoryHandle, tracksFromFileList, type Track } from './lib/files'
import { extractMetadata } from './lib/metadata'

type RepeatMode = 'off' | 'one' | 'all'

export default function App() {
  const audioEl = signal<HTMLAudioElement | null>(null)
  const canvasEl = signal<HTMLCanvasElement | null>(null)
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
    // Access tracks unconditionally to ensure tracking
    const list = tracks.value
    if (!id) return null
    return list.find((t) => t.id === id) ?? null
  })

  const currentIndex = computed(() => {
    const id = currentId.value
    if (!id) return -1
    return tracks.value.findIndex((t) => t.id === id)
  })

  const repeatLabel = computed(() => {
    switch (repeat.value) {
      case 'off': return 'OFF'
      case 'one': return 'ONE'
      case 'all': return 'ALL'
    }
  })

  const {
    ext,
    size,
    sampleRate,
    bitDepth,
    channels
  } = derivedExtract(currentTrack, 'ext', 'size', 'sampleRate', 'bitDepth', 'channels')

  const fileInfo = computed(() => {
    // If we don't have a real track, these will be undefined
    const e = ext.value
    const s = size.value
    
    // Check metadata signals
    const sr = sampleRate.value
    const bd = bitDepth.value
    const ch = channels.value

    if (!e || s === undefined) return 'READY'
    
    const parts = [
      e.toUpperCase(),
      `${(s / 1024 / 1024).toFixed(2)} MB`
    ]
    
    if (sr) {
      parts.push(`${sr / 1000}kHz`)
    }
    if (bd) {
      parts.push(`${bd}bit`)
    }
    if (ch) {
      parts.push(ch === 1 ? 'Mono' : 'Stereo')
    }
    return parts.join(' • ')
  })

  function revokeCurrentUrl() {
    const url = currentUrl.value
    if (url) URL.revokeObjectURL(url)
    currentUrl.value = null
  }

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

      // Extract metadata if not already present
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

  // Audio setup
  useEffect(() => {
    const el = audioEl.value
    if (!el) return

    const onTime = () => {
      if (!scrubbing.value) currentTime.value = el.currentTime || 0
      duration.value = Number.isFinite(el.duration) ? el.duration : 0
    }
    const onPlay = () => { isPlaying.value = true }
    const onPause = () => { isPlaying.value = false }
    const onLoaded = () => { duration.value = Number.isFinite(el.duration) ? el.duration : 0 }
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

  // Visualizer Logic
  useEffect(() => {
    const audio = audioEl.value
    const canvas = canvasEl.value
    if (!audio || !canvas) return

    let ctx: AudioContext | null = null
    let analyser: AnalyserNode | null = null
    let source: MediaElementAudioSourceNode | null = null
    let animationId: number
    let isActive = true

    const initAudio = () => {
      if (ctx) return
      try {
        const CtxClass = window.AudioContext || (window as any).webkitAudioContext
        ctx = new CtxClass()
        analyser = ctx.createAnalyser()
        analyser.fftSize = 1024
        analyser.smoothingTimeConstant = 0.8
        
        source = ctx.createMediaElementSource(audio)
        source.connect(analyser)
        analyser.connect(ctx.destination)
      } catch (e) {
        console.warn('AudioContext init failed', e)
      }
    }

    const renderFrame = () => {
      if (!isActive) return
      animationId = requestAnimationFrame(renderFrame)
      
      const width = canvas.width
      const height = canvas.height
      const canvasCtx = canvas.getContext('2d')
      
      if (!canvasCtx) return
      
      canvasCtx.clearRect(0, 0, width, height)

      if (!analyser || !isPlaying.value) return

      const bufferLength = analyser.frequencyBinCount
      const dataArray = new Uint8Array(bufferLength)
      analyser.getByteFrequencyData(dataArray)

      // Draw bars - slice even further to focus on 0-8kHz range
      const slice = Math.floor(bufferLength * 0.35)

      // Gradient
      const gradient = canvasCtx.createLinearGradient(0, height, 0, 0)
      gradient.addColorStop(0, '#22d3ee') // Cyan
      gradient.addColorStop(1, '#a3e635') // Lime
      
      canvasCtx.fillStyle = gradient

      for (let i = 0; i < slice; i++) {
        const v = dataArray[i]
        const p = v / 255
        const barHeight = p * height * 0.9

        const rX = (i * (width / slice)) 
        const rW = (width / slice) - 1

        if (barHeight > 0) {
          canvasCtx.fillRect(rX, height - barHeight, Math.max(1, rW), barHeight)
        }
      }
    }

    const onPlay = () => {
      if (!ctx) initAudio()
      if (ctx?.state === 'suspended') ctx.resume()
    }

    audio.addEventListener('play', onPlay)
    renderFrame()

    return () => {
      isActive = false
      audio.removeEventListener('play', onPlay)
      cancelAnimationFrame(animationId)
      // We generally don't close the context here to avoid breaking the audio element source connection state
      // if the component remounts rapidly.
    }
  })

  watch(() => {
    const el = audioEl.value
    const t = debouncedSeek.value
    if (!el || t === undefined) return
    seekTo(t)
  })

  // Keyboard Shortcuts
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
            <div class="title">NEON PLAYER</div>
            <div class="subtitle">local // files // audio</div>
          </div>
        </div>

        <div class="toolbar">
          <input
            class="input"
            placeholder="Search library..."
            value={query}
            on:input={(e: Event) => { query.value = (e.target as HTMLInputElement).value }}
          />

          <select
            class="select"
            value={sortMode}
            on:change={(e: Event) => { sortMode.value = (e.target as HTMLSelectElement).value as any }}
          >
            <option value="path">Sort by Path</option>
            <option value="title">Sort by Title</option>
          </select>

          <button class="btn ghost small" on:click={() => { recursive.value = !recursive.value }}>
            {recursiveLabel}
          </button>

          <If condition={supportsDirPicker}>
            {() => (
              <button class="btn primary" disabled={loadBusy} on:click={chooseFolder}>
                Load Folder
              </button>
            )}
            {() => (
              <span class="pill">No FS Access</span>
            )}
          </If>

          <label class="btn" style="position: relative; overflow: hidden;">
            <span>File Input</span>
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
            <h2>Track List</h2>
            <div style="display: flex; gap: 10px; align-items: center;">
              <span class="pill">{trackCountLabel}</span>
              <If condition={loadBusy}>
                {() => <span class="pill" style="color: var(--accent);">Scanning...</span>}
              </If>
              <button
                class="btn ghost small"
                disabled={computed(() => !currentId.value)}
                on:click={scrollCurrentIntoView}
              >
                Locate Playing
              </button>
            </div>
          </div>

          <div class="list" $ref={listEl}>
            <If condition={computed(() => !tracks.value.length)}>
              {() => (
                <div style="padding: 20px;">
                  <div class="notice">
                    <strong style="display: block; margin-bottom: 8px;">Welcome to Neon Player</strong>
                    Load a folder to begin. <br/>
                    Shortcuts: Space (Play/Pause), Arrows (Prev/Next)
                  </div>
                </div>
              )}
            </If>

            <If condition={computed(() => !!error.value)}>
              {() => (
                <div style="padding: 20px;">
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
                  if (playing.value) return '▶'
                  if (paused.value) return '⏸'
                  return String(index.value + 1).padStart(2, '0')
                })
                
                const idxClass = computed(() => playing.value ? 'idx playing' : 'idx')

                return (
                <div
                  class="row"
                  class:active={active}
                  data-track-id={item.id}
                  on:click={() => { void playById(item.id) }}
                >
                  <div class={idxClass}>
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
          </div>

          <div class="nowBody">
            <div class="visualizer-container">
               <canvas $ref={canvasEl} class="visualizer" width="800" height="800" />
            </div>

            <div class="nowInfo">
              <div class="nowTitle">{computed(() => currentTrack.value?.title ?? 'No Track Selected')}</div>
              <div class="nowArtist">{computed(() => currentTrack.value?.artist ?? 'Select a track to play')}</div>
              <div class="file-info">{fileInfo}</div>
            </div>

            <div class="progress">
              <div class="timeRow">
                <span>{computed(() => formatTime(progressTime.value))}</span>
                <span>{computed(() => formatTime(duration.value))}</span>
              </div>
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
            </div>

            <div class="controls">
              <button class="iconBtn" on:click={() => { void prev() }} title="Previous">
                <svg attr:width="20" attr:height="20" attr:viewBox="0 0 24 24" attr:fill="none" attr:stroke="currentColor" attr:stroke-width="2">
                  <path attr:d="M19 20L9 12l10-8v16zM5 19V5h2v14H5z" attr:fill="currentColor" attr:stroke="none"/>
                </svg>
              </button>
              
              <button
                class={computed(() => `iconBtn${shuffle.value ? ' active' : ''}`)}
                on:click={() => { shuffle.value = !shuffle.value }}
                title="Shuffle"
              >
                <svg attr:width="20" attr:height="20" attr:viewBox="0 0 24 24" attr:fill="none" attr:stroke="currentColor" attr:stroke-width="2" attr:stroke-linecap="round" attr:stroke-linejoin="round">
                  <polyline attr:points="16 3 21 3 21 8"></polyline>
                  <line attr:x1="4" attr:y1="20" attr:x2="21" attr:y2="3"></line>
                  <polyline attr:points="21 16 21 21 16 21"></polyline>
                  <line attr:x1="15" attr:y1="15" attr:x2="21" attr:y2="21"></line>
                  <line attr:x1="4" attr:y1="4" attr:x2="9" attr:y2="9"></line>
                </svg>
              </button>
              
              <button class="iconBtn primary" on:click={() => { void togglePlay() }}>
                 <If condition={isPlaying}>
                   {() => (
                     <svg attr:width="28" attr:height="28" attr:viewBox="0 0 24 24" attr:fill="currentColor"><path attr:d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/></svg>
                   )}
                   {() => (
                     <svg attr:width="28" attr:height="28" attr:viewBox="0 0 24 24" attr:fill="currentColor"><path attr:d="M8 5v14l11-7z"/></svg>
                   )}
                 </If>
              </button>
              
              <button
                class={computed(() => `iconBtn${repeat.value !== 'off' ? ' active' : ''}`)}
                on:click={cycleRepeat}
                title="Repeat"
              >
                 <svg attr:width="20" attr:height="20" attr:viewBox="0 0 24 24" attr:fill="none" attr:stroke="currentColor" attr:stroke-width="2" attr:stroke-linecap="round" attr:stroke-linejoin="round">
                    <path attr:d="M17 1l4 4-4 4"></path>
                    <path attr:d="M3 11V9a4 4 0 0 1 4-4h14"></path>
                    <path attr:d="M7 23l-4-4 4-4"></path>
                    <path attr:d="M21 13v2a4 4 0 0 1-4 4H3"></path>
                 </svg>
                 <If condition={computed(() => repeat.value !== 'off')}>
                   {() => <div class="badge">{computed(() => repeat.value === 'one' ? '1' : 'ALL')}</div>}
                 </If>
              </button>
              
              <button class="iconBtn" on:click={() => { void next() }} title="Next">
                <svg attr:width="20" attr:height="20" attr:viewBox="0 0 24 24" attr:fill="none" attr:stroke="currentColor" attr:stroke-width="2">
                  <path attr:d="M5 4l10 8-10 8V4zM19 5v14h-2V5h2z" attr:fill="currentColor" attr:stroke="none"/>
                </svg>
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
            </div>

            <audio $ref={audioEl} preload="metadata" volume={volume01} crossorigin="anonymous" />
          </div>
        </div>
      </div>
    </div>
  )
}
