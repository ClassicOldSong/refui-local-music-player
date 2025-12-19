import { signal, type Signal } from 'refui/signal'

export type TrackSource =
  | { kind: 'handle'; handle: FileSystemFileHandle }
  | { kind: 'file'; file: File }

export type Track = {
  id: string
  title: string
  artist: string | null
  path: string
  ext: string
  size: number
  lastModified: number
  source: TrackSource
  duration?: number
  sampleRate: Signal<number | undefined>
  bitDepth: Signal<number | undefined>
  channels: Signal<number | undefined>
}

const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'm4a',
  'aac',
  'wav',
  'flac',
  'ogg',
  'opus',
  'weba',
  'webm',
])

function getExt(name: string): string {
  const idx = name.lastIndexOf('.')
  if (idx <= 0) return ''
  return name.slice(idx + 1).toLowerCase()
}

function isProbablyAudioFile(file: File): boolean {
  if (file.type?.startsWith('audio/')) return true
  return AUDIO_EXTENSIONS.has(getExt(file.name))
}

function stripExt(name: string): string {
  const idx = name.lastIndexOf('.')
  return idx > 0 ? name.slice(0, idx) : name
}

function parseArtistTitle(baseName: string): { artist: string | null; title: string } {
  const cleaned = baseName.replace(/\s+/g, ' ').trim()
  const parts = cleaned.split(' - ').map((p) => p.trim()).filter(Boolean)
  if (parts.length >= 2) return { artist: parts[0] || null, title: parts.slice(1).join(' - ') || cleaned }
  return { artist: null, title: cleaned }
}

function makeTrackId(path: string, size: number, lastModified: number): string {
  return `${path}::${size}::${lastModified}`
}

async function collectFromDirectory(
  dir: FileSystemDirectoryHandle,
  prefix: string,
  recursive: boolean,
  out: Track[],
): Promise<void> {
  for await (const [name, entry] of dir.entries()) {
    const path = prefix ? `${prefix}/${name}` : name
    if (entry.kind === 'directory') {
      if (recursive) await collectFromDirectory(entry as FileSystemDirectoryHandle, path, recursive, out)
      continue
    }

    const handle = entry as FileSystemFileHandle
    const file = await handle.getFile()
    if (!isProbablyAudioFile(file)) continue

    const ext = getExt(file.name)
    const { artist, title } = parseArtistTitle(stripExt(file.name))
    out.push({
      id: makeTrackId(path, file.size, file.lastModified),
      title,
      artist,
      path,
      ext,
      size: file.size,
      lastModified: file.lastModified,
      source: { kind: 'handle', handle },
      sampleRate: signal(undefined),
      bitDepth: signal(undefined),
      channels: signal(undefined),
    })
  }
}

export async function tracksFromDirectoryHandle(
  dir: FileSystemDirectoryHandle,
  opts?: { recursive?: boolean },
): Promise<Track[]> {
  const recursive = opts?.recursive ?? true
  const tracks: Track[] = []
  await collectFromDirectory(dir, '', recursive, tracks)
  tracks.sort((a, b) => a.path.localeCompare(b.path))
  return tracks
}

export async function tracksFromFileList(fileList: FileList): Promise<Track[]> {
  const files = Array.from(fileList)
  const tracks: Track[] = []
  for (const file of files) {
    if (!isProbablyAudioFile(file)) continue
    const path = (file as any).webkitRelativePath || file.name
    const { artist, title } = parseArtistTitle(stripExt(file.name))
    tracks.push({
      id: makeTrackId(path, file.size, file.lastModified),
      title,
      artist,
      path,
      ext: getExt(file.name),
      size: file.size,
      lastModified: file.lastModified,
      source: { kind: 'file', file },
      sampleRate: signal(undefined),
      bitDepth: signal(undefined),
      channels: signal(undefined),
    })
  }
  tracks.sort((a, b) => a.path.localeCompare(b.path))
  return tracks
}

export async function fileFromTrack(track: Track): Promise<File> {
  if (track.source.kind === 'file') return track.source.file
  return track.source.handle.getFile()
}