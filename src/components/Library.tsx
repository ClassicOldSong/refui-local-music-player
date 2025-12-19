import { For, If } from 'refui'
import { computed, signal } from 'refui/signal'
import {
  tracks,
  loadBusy,
  currentId,
  error,
  filteredTracks,
  playById,
  trackCountLabel,
  isCurrentTrack,
  isCurrentState
} from '../store'
import LibraryItem from './LibraryItem'

export default function Library() {
  const listEl = signal<HTMLDivElement | null>(null)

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

  return (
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
          {LibraryItem}
        </For>
      </div>
    </div>
  )
}