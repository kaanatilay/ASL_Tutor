import { openDraft } from './recordingDraft.js'

// Reuse the existing local read endpoints. They validate the source video,
// annotation and landmarks and tie the video response to the same revision.
async function request(query, signal) {
  const response = await fetch('/__asl/demonstrations?' + new URLSearchParams(query),
    { signal, headers: { 'X-ASL-Local': '1' } })
  if (!response.ok) throw new Error((await response.json()).error || 'Cannot read the local library.')
  return response
}

export async function recordingIds(letter, signal) {
  const { takes } = await (await request({ letter }, signal)).json()
  return takes.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

export async function readReference(letter, id, signal) {
  const { result, revision, filename } = await (await request({ letter, id }, signal)).json()
  const video = await (await request({ letter, id, revision, video: '1' }, signal)).blob()
  return { recordingId: id, result, file: new File([video], filename, { type: video.type }) }
}

// A directory input works in embedded browsers without persistent filesystem
// handles. Only read files directly inside the selected recording folder.
export function readSelectedFolder(files) {
  const name = files[0]?.webkitRelativePath?.split('/')[0]
  if (!/^rec-[\da-f-]+$/.test(name)) throw new Error('Choose a single recording folder such as rec-00041 inside the letter folder.')
  return openDraft({ name, async getFileHandle(key) {
    const file = files.find(item => item.webkitRelativePath === name + '/' + key)
    if (!file) throw new DOMException('Missing file', 'NotFoundError')
    return { getFile: async () => file }
  } })
}
