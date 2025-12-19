import { If } from 'refui'
import {
  query,
  sortMode,
  recursive,
  recursiveLabel,
  supportsDirPicker,
  loadBusy,
  chooseFolder,
  onFolderInputChange,
  clearLibrary
} from '../store'

export default function TopBar() {
  return (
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
  )
}
