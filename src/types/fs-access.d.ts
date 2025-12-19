// Minimal File System Access API types for TS, to avoid extra deps.
// Ref: https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API

type FileSystemHandleKind = 'file' | 'directory'

interface FileSystemHandle {
  readonly kind: FileSystemHandleKind
  readonly name: string
}

interface FileSystemFileHandle extends FileSystemHandle {
  readonly kind: 'file'
  getFile(): Promise<File>
}

interface FileSystemDirectoryHandle extends FileSystemHandle {
  readonly kind: 'directory'
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>
  values(): AsyncIterableIterator<FileSystemHandle>
}

interface Window {
  showDirectoryPicker?: (options?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>
}

