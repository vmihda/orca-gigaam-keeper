import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { ensureGigaam } from './gigaam.mjs'

const bytes = Buffer.from('GGUF-gigaam-model')
const model = { url: 'test:model', size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
let root, options, target, downloads

const writeCatalog = (name, size) =>
  writeFile(options.asarPath, `x"whisper-large-v3-turbo":[\`repo/w\`,\`${'a'.repeat(40)}\`,\`${name}\`,${size},\`b\`]`)
const put = async (path, data) => {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, data)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'gigaam-'))
  downloads = 0
  options = {
    asarPath: join(root, 'app.asar'),
    modelsDir: join(root, 'models'),
    backupPath: join(root, 'backup/giga.gguf'),
    model,
    download: async (_url, path) => {
      downloads += 1
      await writeFile(path, bytes)
    }
  }
  target = join(options.modelsDir, 'whisper-large-v3-turbo/w.gguf')
  await writeCatalog('w.gguf', 40)
})
afterEach(() => rm(root, { recursive: true }))

const assertInstalled = async (path, size) => {
  const data = await readFile(path)
  assert.equal(data.length, size)
  assert.deepEqual(data.subarray(0, bytes.length), bytes)
}

test('downloads and installs the model when nothing is there', async () => {
  assert.equal(await ensureGigaam(options), 'installed')
  await assertInstalled(target, 40)
  assert.equal(downloads, 1)
})

test('leaves an installed model alone and backs it up without a download', async () => {
  await put(target, Buffer.concat([bytes, Buffer.alloc(40 - bytes.length)]))
  assert.equal(await ensureGigaam(options), 'ok')
  await assertInstalled(options.backupPath, bytes.length)
  assert.equal(downloads, 0)
})

test('replaces a real Whisper file from the backup without a download', async () => {
  await put(options.backupPath, bytes)
  await put(target, Buffer.alloc(40, 1))
  assert.equal(await ensureGigaam(options), 'installed')
  await assertInstalled(target, 40)
  assert.equal(downloads, 0)
})

test('follows a renamed and resized slot, removing only its own old file', async () => {
  await ensureGigaam(options)
  await put(join(dirname(target), 'foreign.gguf'), Buffer.alloc(50, 2))
  await writeCatalog('w2.gguf', '0x32')
  assert.equal(await ensureGigaam(options), 'installed')
  await assertInstalled(join(dirname(target), 'w2.gguf'), 50)
  assert.deepEqual((await readdir(dirname(target))).sort(), ['foreign.gguf', 'w2.gguf'])
})

test('installs nothing when the download is corrupted', async () => {
  options.download = (_url, path) => writeFile(path, Buffer.alloc(bytes.length))
  await assert.rejects(ensureGigaam(options), /corrupted/)
  await assert.rejects(readFile(target), { code: 'ENOENT' })
  assert.deepEqual(await readdir(dirname(options.backupPath)), [])
})

test('reports an Orca whose model list has no such slot', async () => {
  await writeFile(options.asarPath, 'nothing here')
  await assert.rejects(ensureGigaam(options), /does not list/)
})

test('refuses a slot smaller than the model', async () => {
  await writeCatalog('w.gguf', 5)
  await assert.rejects(ensureGigaam(options), /smaller/)
})

test('finds the slot entry when it is split between read chunks', async () => {
  const entry = await readFile(options.asarPath)
  await writeFile(options.asarPath, Buffer.concat([Buffer.alloc(256 * 1024 - 60, 'x'), entry]))
  assert.equal(await ensureGigaam(options), 'installed')
  await assertInstalled(target, 40)
})
