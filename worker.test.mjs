import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { test } from 'node:test'

const flush = () => new Promise((resolve) => setImmediate(resolve))

async function start(t, ensure) {
  const execFile = t.mock.method(childProcess, 'execFile', () => {})
  syncBuiltinESMExports()
  t.after(() => {
    execFile.mock.restore()
    syncBuiltinESMExports()
  })
  t.mock.timers.enable({ apis: ['setTimeout'] })

  const { startKeeper } = await import('./worker.mjs')
  const statuses = []
  const commands = new Map()
  const ensureMock = t.mock.fn(ensure)
  startKeeper(
    {
      log: () => {},
      commands: { register: (id, run) => commands.set(id, run) },
      host: {
        call: async (method, params) => {
          if (method === 'statusBar.update') statuses.push(params.text)
        }
      }
    },
    ensureMock
  )
  await flush()
  return { execFile, statuses, ensureMock, click: commands.get('gigaam.check') }
}

test('checks once at startup, then waits without restarting the plugin', async (t) => {
  const { execFile, statuses, ensureMock } = await start(t, async () => 'ok')
  assert.deepEqual(statuses, ['GigaAM: checking', 'GigaAM: OK'])

  t.mock.timers.tick(60_000)
  await flush()

  assert.equal(execFile.mock.callCount(), 0)
  assert.equal(ensureMock.mock.callCount(), 1)
  assert.deepEqual(statuses, ['GigaAM: checking', 'GigaAM: OK', 'GigaAM'])
})

test('a click runs exactly one more check', async (t) => {
  const { statuses, ensureMock, click } = await start(t, async () => 'ok')
  t.mock.timers.tick(60_000)
  await flush()

  await click()
  t.mock.timers.tick(60_000)
  await flush()

  assert.equal(ensureMock.mock.callCount(), 2)
  assert.deepEqual(statuses.slice(3), ['GigaAM: checking', 'GigaAM: OK', 'GigaAM'])
})

test('an error stays in the status bar', async (t) => {
  const { statuses } = await start(t, async () => {
    throw new Error('no model')
  })
  t.mock.timers.tick(60_000)
  await flush()

  assert.equal(statuses.at(-1), 'GigaAM: error')
})
