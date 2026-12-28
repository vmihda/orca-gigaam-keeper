import { createHash } from 'node:crypto'
import { constants, createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, readdir, rename, rm, stat, truncate } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const SLOT = 'whisper-large-v3-turbo'
const SLOT_ENTRY =
  /"whisper-large-v3-turbo":\[`[^`]+`,`[0-9a-f]{40}`,`([^`/\\]+\.gguf)`,([0-9a-fx.]+),/
const MAX_ENTRY_LENGTH = 1024
const READ_CHUNK_BYTES = 256 * 1024
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000

export const GIGAAM_DEV = {
  url: 'https://huggingface.co/alesha-pro/GigaAM-Dev-GGUF/resolve/102584fc3d286fb9bbfdffdec223141fe8000a2f/GigaAM-Dev-Q8_0.gguf',
  size: 255_076_352,
  sha256: '058bf20a7e3ad2184b25178aa4ec00fcaf6f7622d4563641521d0e98f6b7448b'
}

/** The file name and size this Orca expects in the slot, read from its bundled model list. */
async function readSlotFile(asarPath) {
  // Matching chunk by chunk keeps the whole app bundle out of memory; the tail covers an entry split between chunks.
  let text = ''
  for await (const chunk of createReadStream(asarPath, { encoding: 'latin1', highWaterMark: READ_CHUNK_BYTES })) {
    text = text.slice(-MAX_ENTRY_LENGTH) + chunk
    const entry = text.match(SLOT_ENTRY)
    const size = Number(entry?.[2])
    if (entry && Number.isSafeInteger(size)) {
      return { name: entry[1], size }
    }
  }
  throw new Error('this Orca version does not list Whisper Large v3 Turbo')
}

const getFileSize = async (path) => (await stat(path).catch(() => undefined))?.size ?? 0

/** Whether the file starts with the exact model; the zero padding after it is ignored. */
async function hasModel(path, model) {
  if ((await getFileSize(path)) < model.size) {
    return false
  }
  const hash = createHash('sha256')
  await pipeline(createReadStream(path, { end: model.size - 1 }), hash)
  return hash.digest('hex') === model.sha256
}

/** Copies `source` to `target`, cut or zero-padded to `size`. On APFS the copy shares its disk blocks. */
async function copyResized(source, target, size) {
  const partial = `${target}.partial`
  await mkdir(dirname(target), { recursive: true })
  try {
    await copyFile(source, partial, constants.COPYFILE_FICLONE)
    await truncate(partial, size)
    await rename(partial, target)
  } finally {
    await rm(partial, { force: true })
  }
}

async function downloadFile(url, path) {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
  if (!response.ok) {
    throw new Error(`the GigaAM download failed with HTTP ${response.status}`)
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(path))
}

async function downloadBackup(backupPath, model, download) {
  const partial = `${backupPath}.download`
  await mkdir(dirname(backupPath), { recursive: true })
  try {
    await download(model.url, partial)
    if (!(await hasModel(partial, model))) {
      throw new Error('the downloaded GigaAM file is corrupted')
    }
    await rename(partial, backupPath)
  } finally {
    await rm(partial, { force: true })
  }
}

/** An Orca update can rename the slot's file. Removes our copy under the old name, never another model. */
async function removeOldCopies(slotDir, currentName, model) {
  for (const name of await readdir(slotDir)) {
    const path = join(slotDir, name)
    if (name !== currentName && name.endsWith('.gguf') && (await hasModel(path, model))) {
      await rm(path)
    }
  }
}

/** Makes sure GigaAM is in Orca's slot. Returns 'ok' when it already was, 'installed' when it had to be put there. */
export async function ensureGigaam({
  asarPath,
  modelsDir,
  backupPath,
  model = GIGAAM_DEV,
  download = downloadFile,
  onDownload = () => {}
}) {
  const slot = await readSlotFile(asarPath)
  if (slot.size < model.size) {
    throw new Error('this Orca version expects a file smaller than GigaAM')
  }
  const slotDir = join(modelsDir, SLOT)
  const target = join(slotDir, slot.name)
  const isInstalled = await hasModel(target, model)

  if (!(await hasModel(backupPath, model))) {
    if (isInstalled) {
      await copyResized(target, backupPath, model.size)
    } else {
      onDownload()
      await downloadBackup(backupPath, model, download)
    }
  }
  if (isInstalled && (await getFileSize(target)) === slot.size) {
    return 'ok'
  }

  await copyResized(backupPath, target, slot.size)
  await removeOldCopies(slotDir, slot.name, model)
  return 'installed'
}
