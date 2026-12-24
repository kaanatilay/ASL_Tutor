// Narrow, read-only demuxer for the camera's single-track AVC layout.
// Fail explicitly rather than guess timestamps for other MP4 variants.
function requireLayout(ok, detail) {
  if (!ok) throw new Error('Unsupported or malformed source MP4: ' + detail)
}

// Each box is a bounded view of its payload, excluding the size and type.
function boxes(bytes, start = 0) {
  const result = []
  for (let offset = start; offset < bytes.length;) {
    const size = word(bytes, offset)
    requireLayout(size >= 8 && size <= bytes.length - offset, 'box length')
    const name = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
    result.push({ name, data: bytes.subarray(offset + 8, offset + size) })
    offset += size
  }
  return result
}

function word(bytes, offset) {
  requireLayout(offset + 4 <= bytes.length, 'truncated table')
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0)
}

function one(list, name) {
  const found = list.filter(box => box.name === name)
  requireLayout(found.length === 1, name)
  return found[0].data
}

// Table counts are checked against the box before expanding any rows.
function table(list, name, columns, header = 8) {
  const data = one(list, name)
  const count = word(data, header - 4)
  requireLayout(count <= 100000 && header + count * columns * 4 === data.length, name)
  return Array.from({ length: count }, (_, row) =>
    Array.from({ length: columns }, (_, col) => word(data, header + 4 * (row * columns + col))))
}

export function parseSourceMp4(buffer) {
  const root = boxes(new Uint8Array(buffer))
  const movie = boxes(one(root, 'moov'))
  const tracks = movie.filter(box => box.name === 'trak').map(box => boxes(box.data))
  const videos = tracks.filter(track => word(one(boxes(one(track, 'mdia')), 'hdlr'), 8) === 0x76696465)
  requireLayout(videos.length === 1, 'expected one video track')
  const track = videos[0]
  const media = boxes(one(track, 'mdia'))
  const header = one(media, 'mdhd')
  const scale = word(header, 12)
  const tables = boxes(one(boxes(one(media, 'minf')), 'stbl'))
  requireLayout(header[0] === 0 && scale && !movie.some(b => b.name === 'mvex') &&
    !track.some(b => b.name === 'edts') && !tables.some(b => b.name === 'ctts'), 'complex timeline')

  // The visual sample entry has a 78-byte header before codec configuration.
  const descriptions = one(tables, 'stsd')
  requireLayout(word(descriptions, 4) === 1, 'multiple sample descriptions')
  const avc = one(boxes(descriptions, 8), 'avc1')
  const description = one(boxes(avc, 78), 'avcC')
  requireLayout(description.length >= 7 && description[0] === 1, 'AVC configuration')
  const codec = 'avc1.' + Array.from(description.slice(1, 4), n => n.toString(16).padStart(2, '0')).join('')

  // Keep integer media ticks until converting to WebCodecs microseconds.
  const sizes = table(tables, 'stsz', 1, 12)
  const samples = []
  let ticks = 0
  for (const [count, delta] of table(tables, 'stts', 2)) {
    requireLayout(count && delta && samples.length + count <= sizes.length, 'timing run')
    for (let i = 0; i < count; i++) {
      const timestamp = Math.round(ticks * 1e6 / scale)
      requireLayout(Number.isSafeInteger(timestamp) && (!samples.length || timestamp > samples.at(-1).timestamp), 'time order')
      samples.push({ timestamp, type: 'delta' })
      ticks += delta
    }
  }
  requireLayout(samples.length && samples.length === sizes.length, 'frame count')
  for (const [number] of table(tables, 'stss', 1)) {
    requireLayout(number && number <= samples.length, 'keyframe number')
    samples[number - 1].type = 'key'
  }
  requireLayout(samples[0].type === 'key', 'initial keyframe')

  // Chunk offsets are absolute. Samples share the original bytes, without
  // copying frame data or decoding audio.
  const payload = one(root, 'mdat')
  const runs = table(tables, 'stsc', 3)
  const offsets = table(tables, 'stco', 1)
  let index = 0, run = 0
  requireLayout(runs[0]?.[0] === 1, 'chunk map')
  for (const [chunk, [offset]] of offsets.entries()) {
    if (runs[run + 1]?.[0] === chunk + 1) run++
    const [, count, entry] = runs[run]
    requireLayout(entry === 1 && count && index + count <= samples.length, 'chunk count')
    let pos = offset - payload.byteOffset
    for (let i = 0; i < count; i++, index++) {
      const [size] = sizes[index]
      requireLayout(size && pos >= 0 && pos + size <= payload.length, 'sample bounds')
      samples[index].data = payload.subarray(pos, pos + size)
      pos += size
    }
  }
  requireLayout(index === samples.length && run === runs.length - 1, 'incomplete chunk map')
  return { config: { codec, description }, samples, durationMs: ticks * 1000 / scale }
}

// Include the image visible at Start, but retain its true source timestamp.
// Decode from a preceding keyframe because delta frames depend on earlier ones.
export function sourceRange({ samples, durationMs }, startMs, endMs) {
  if (![startMs, endMs].every(Number.isFinite) || startMs < 0 || startMs >= endMs || startMs >= durationMs) {
    throw new Error('Invalid source interval.')
  }
  const first = samples.findLastIndex(s => s.timestamp <= startMs * 1000)
  const from = samples.findLastIndex((s, i) => i <= first && s.type === 'key')
  const until = samples.findLastIndex(s => s.timestamp < endMs * 1000) + 1
  return { first, from, until }
}
