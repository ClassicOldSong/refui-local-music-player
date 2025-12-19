# rEFui Local Music Player

A beautifully designed local-directory music player built with **rEFui** and the browser **Files API**.

## Requirements

- Node.js 20+ (tested with Node 24)
- A modern browser
  - **Best**: Chromium-based (supports `showDirectoryPicker`)
  - **Fallback**: Safari/Firefox via folder file input (`webkitdirectory`)

## Run

```bash
npm install
npm run dev
```

Then open the dev server URL, click **Choose Folder**, and pick a directory containing audio files.

## Notes

- The app uses the File System Access API when available, and falls back to a folder file input when not.
- Playback uses an `<audio>` element with object URLs; URLs are revoked when switching tracks.

