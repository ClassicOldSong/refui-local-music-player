export interface AudioMetadata {
  sampleRate?: number
  bitDepth?: number
  channels?: number
}

export async function extractMetadata(file: File): Promise<AudioMetadata> {
  const initialChunkSize = 64 * 1024 // 64KB initial read
  const buffer = await file.slice(0, initialChunkSize).arrayBuffer()
  const view = new DataView(buffer)
  const ext = file.name.split('.').pop()?.toLowerCase()

  if (ext === 'wav') {
    return parseWav(view)
  } else if (ext === 'flac') {
    return parseFlac(view)
  } else if (ext === 'mp3') {
    return parseMp3(view, file)
  }

  return {}
}

function parseWav(view: DataView): AudioMetadata {
  try {
    if (view.byteLength < 12) return {}
    
    // RIFF header
    const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))
    if (riff !== 'RIFF') return {}

    // WAVE format
    const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11))
    if (wave !== 'WAVE') return {}

    // Find 'fmt ' chunk
    let offset = 12
    while (offset < view.byteLength - 8) {
      const chunkId = String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3))
      const chunkSize = view.getUint32(offset + 4, true)
      if (chunkId === 'fmt ') {
        if (offset + 24 > view.byteLength) return {}
        const channels = view.getUint16(offset + 10, true)
        const sampleRate = view.getUint32(offset + 12, true)
        const bitDepth = view.getUint16(offset + 22, true)
        return { sampleRate, bitDepth, channels }
      }
      offset += 8 + chunkSize
    }
  } catch (e) {}
  return {}
}

function parseFlac(view: DataView): AudioMetadata {
  try {
    if (view.byteLength < 4) return {}
    // fLaC marker
    const marker = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))
    if (marker !== 'fLaC') return {}

    // STREAMINFO block is mandatory as the first block
    // Header: 1 byte type (should be 0) | 3 bytes length
    if (view.byteLength < 42) return {} // Minimal size for header + STREAMINFO
    
    const blockHeader = view.getUint32(4)
    const type = (blockHeader >> 24) & 0x7F
    
    if (type !== 0) return {} 

    // Offset 4 + 4 = 8 is start of STREAMINFO data
    // Sample rate starts at bit offset 80 (byte offset 10 from start of data, so 18 absolute)
    
    const sr1 = view.getUint16(18)
    const sr2 = view.getUint8(20)
    const sampleRate = (sr1 << 4) | (sr2 >> 4)
    const channels = ((sr2 >> 1) & 0x07) + 1
    const bitDepth = (((sr2 & 0x01) << 4) | (view.getUint8(21) >> 4)) + 1

    return { sampleRate, bitDepth, channels }
  } catch (e) {}
  return {}
}

async function parseMp3(initialView: DataView, file: File): Promise<AudioMetadata> {
  try {
    let offset = 0
    let view = initialView

    if (view.byteLength < 10) return {}

    // Check for ID3v2 tag
    if (String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2)) === 'ID3') {
      // ID3v2 footer is bit 4 of byte 5 (flags)
      const flags = view.getUint8(5)
      const footerPresent = (flags & 0x10) !== 0
      
      // Size is 4 bytes (6-9), synchsafe
      const s1 = view.getUint8(6)
      const s2 = view.getUint8(7)
      const s3 = view.getUint8(8)
      const s4 = view.getUint8(9)
      const size = (s1 << 21) | (s2 << 14) | (s3 << 7) | s4
      
      // Calculate start of audio data
      offset = 10 + size
      if (footerPresent) offset += 10

      // If the audio start is beyond our initial buffer, we need to read a new chunk
      if (offset >= view.byteLength) {
        // Read 16KB from the calculated offset
        const buffer = await file.slice(offset, offset + 16 * 1024).arrayBuffer()
        view = new DataView(buffer)
        // Reset offset to 0 because our new view starts exactly at the audio data
        offset = 0 
      }
    }

    // Scan for frame sync (FFF)
    // Limit scan to avoid hanging
    const limit = Math.min(view.byteLength - 4, offset + 4096)
    
    for (let i = offset; i < limit; i++) {
      if (view.getUint8(i) === 0xFF && (view.getUint8(i + 1) & 0xE0) === 0xE0) {
        const header = view.getUint32(i)
        
        // Version
        const verId = (header >> 19) & 0x03
        if (verId === 1) continue // reserved

        // Layer
        const layId = (header >> 17) & 0x03
        if (layId === 0) continue // reserved

        // Bitrate (skip check, but 1111 is bad)
        const bitrateIdx = (header >> 12) & 0x0F
        if (bitrateIdx === 0xF) continue

        // Sample Rate
        const srateIdx = (header >> 10) & 0x03
        if (srateIdx === 0x3) continue

        // Valid frame found?
        const rates = [
          [11025, 12000, 8000], // 2.5
          null,                 // reserved
          [22050, 24000, 16000], // 2
          [44100, 48000, 32000]  // 1
        ]
        
        const sampleRate = rates[verId]?.[srateIdx]
        if (!sampleRate) continue

        const channelMode = (header >> 6) & 0x03
        const channels = channelMode === 3 ? 1 : 2

        return { sampleRate, channels } 
      }
    }
  } catch (e) {
    console.warn('MP3 parse failed', e)
  }
  return {}
}
