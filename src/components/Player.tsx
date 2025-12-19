import { If } from 'refui'
import { computed, derivedExtract, useEffect } from 'refui/signal'
import { formatTime } from '../lib/format'
import {
  audioEl,
  canvasEl,
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  progressTime,
  volume,
  scrubTime,
  scrubbing,
  seekTarget,
  togglePlay,
  next,
  prev,
  shuffle,
  repeat,
  cycleRepeat,
  tracks,
  volume01,
  safeCurrentTrack
} from '../store'
import ControlBtn from './ControlBtn'

export default function Player() {
  const {
    ext,
    size,
    sampleRate,
    bitDepth,
    channels
  } = derivedExtract(safeCurrentTrack, 'ext', 'size', 'sampleRate', 'bitDepth', 'channels')

  const fileInfo = computed(() => {
    const e = ext.value
    const s = size.value
    const sr = sampleRate.value
    const bd = bitDepth.value
    const ch = channels.value

    if (!e || s === undefined) return 'READY'
    
    const parts = [
      e.toUpperCase(),
      `${(s / 1024 / 1024).toFixed(2)} MB`
    ]
    if (sr) parts.push(`${sr / 1000}kHz`)
    if (bd) parts.push(`${bd}bit`)
    if (ch) parts.push(ch === 1 ? 'Mono' : 'Stereo')
    return parts.join(' • ')
  })

  // Visualizer logic needs to run here where the canvas is mounted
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

      // Slice to 0-8kHz range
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
    }
  })

  return (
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
          <ControlBtn onClick={() => { void prev() }} title="Previous">
            <svg attr:width="20" attr:height="20" attr:viewBox="0 0 24 24" attr:fill="none" attr:stroke="currentColor" attr:stroke-width="2">
              <path attr:d="M19 20L9 12l10-8v16zM5 19V5h2v14H5z" attr:fill="currentColor" attr:stroke="none"/>
            </svg>
          </ControlBtn>
          
          <ControlBtn
            onClick={() => { shuffle.value = !shuffle.value }}
            active={shuffle}
            title="Shuffle"
          >
            <svg attr:width="20" attr:height="20" attr:viewBox="0 0 24 24" attr:fill="none" attr:stroke="currentColor" attr:stroke-width="2" attr:stroke-linecap="round" attr:stroke-linejoin="round">
              <polyline attr:points="16 3 21 3 21 8"></polyline>
              <line attr:x1="4" attr:y1="20" attr:x2="21" attr:y2="3"></line>
              <polyline attr:points="21 16 21 21 16 21"></polyline>
              <line attr:x1="15" attr:y1="15" attr:x2="21" attr:y2="21"></line>
              <line attr:x1="4" attr:y1="4" attr:x2="9" attr:y2="9"></line>
            </svg>
          </ControlBtn>
          
          <ControlBtn primary onClick={() => { void togglePlay() }}>
             <If condition={isPlaying}>
               {() => (
                 <svg attr:width="28" attr:height="28" attr:viewBox="0 0 24 24" attr:fill="currentColor"><path attr:d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/></svg>
               )}
               {() => (
                 <svg attr:width="28" attr:height="28" attr:viewBox="0 0 24 24" attr:fill="currentColor"><path attr:d="M8 5v14l11-7z"/></svg>
               )}
             </If>
          </ControlBtn>
          
          <ControlBtn
            onClick={cycleRepeat}
            active={computed(() => repeat.value !== 'off')}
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
          </ControlBtn>
          
          <ControlBtn onClick={() => { void next() }} title="Next">
            <svg attr:width="20" attr:height="20" attr:viewBox="0 0 24 24" attr:fill="none" attr:stroke="currentColor" attr:stroke-width="2">
              <path attr:d="M5 4l10 8-10 8V4zM19 5v14h-2V5h2z" attr:fill="currentColor" attr:stroke="none"/>
            </svg>
          </ControlBtn>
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
  )
}