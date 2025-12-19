import { onDispose, useEffect } from 'refui/signal'
import {
  audioEl,
  currentTime,
  duration,
  isPlaying,
  next,
  repeat,
  scrubbing,
  shuffle,
  togglePlay,
  prev,
  cycleRepeat,
  stopPlayback
} from './store'
import TopBar from './components/TopBar'
import Library from './components/Library'
import Player from './components/Player'

export default function App() {
  onDispose(() => {
    stopPlayback()
  })

  // Global Audio Event Listeners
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
      <TopBar />
      <div class="content">
        <Library />
        <Player />
      </div>
    </div>
  )
}