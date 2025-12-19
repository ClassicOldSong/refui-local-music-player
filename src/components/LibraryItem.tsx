import { computed } from 'refui/signal'
import { isCurrentTrack, isCurrentState, playById } from '../store'
import type { Track } from '../lib/files'

export default function LibraryItem({ item, index }: { item: Track; index: any }) {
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
}
