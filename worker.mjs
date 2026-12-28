import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ensureGigaam } from './gigaam.mjs'

const PLUGIN_KEY = 'vmihda.gigaam-keeper'
const MAX_TOOLTIP_LENGTH = 256
// Keeps the result readable in the status bar before the process stops.
const RESULT_DISPLAY_MS = 3000
const INSTALLED_TOOLTIP = 'GigaAM is installed. Click to check again.'
const applicationSupport = join(homedir(), 'Library/Application Support')
const paths = {
  asarPath: '/Applications/Orca.app/Contents/Resources/app.asar',
  modelsDir: join(process.env.ORCA_USER_DATA_PATH || join(applicationSupport, 'orca'), 'speech-models'),
  backupPath: join(applicationSupport, 'orca-gigaam/GigaAM-Dev-Q8_0.gguf')
}

export default function activate(orca) {
  // A failed notification or status update must not fail the check itself.
  const callHost = (method, params) =>
    orca.host.call(method, params).catch((error) => orca.log(`${method}: ${error.message}`))
  const setStatus = (text, tooltip, tone = 'neutral') =>
    callHost('statusBar.update', { id: 'gigaam', text, tone, tooltip: tooltip.slice(0, MAX_TOOLTIP_LENGTH) })
  const notify = (body) => callHost('notifications.show', { title: 'GigaAM', body })

  let hasFailed = false
  const check = async () => {
    await setStatus('GigaAM: checking', 'Checking the speech model')
    try {
      const result = await ensureGigaam({
        ...paths,
        onDownload: () => void setStatus('GigaAM: downloading', 'Downloading GigaAM (255 MB)')
      })
      orca.log(`check: ${result}`)
      await setStatus('GigaAM: OK', INSTALLED_TOOLTIP)
      hasFailed = false
      if (result === 'ok') {
        return 'GigaAM is installed.'
      }
      const message = 'GigaAM was missing and is now installed. In Settings > Chat & voice, select Whisper Large v3 Turbo to use it.'
      await notify(message)
      return message
    } catch (error) {
      orca.log(`check failed: ${error.stack}`)
      hasFailed = true
      const message = `GigaAM is not installed: ${error.message}`
      await setStatus('GigaAM: error', message, 'danger')
      await notify(message)
      return message
    }
  }

  // Orca keeps a plugin with a status bar item running, and treats an exit as a crash.
  // Its own restart command only stops the process; the next click or Orca start runs it again.
  const stopWorker = async () => {
    if (!hasFailed) {
      await setStatus('GigaAM', INSTALLED_TOOLTIP)
    }
    const cli = process.env.ORCA_CLI_COMMAND || 'orca'
    const args = ['plugin', 'restart', PLUGIN_KEY, '--environment', 'local']
    execFile(cli, args, (error) => error && orca.log(`stop failed: ${error.message}`))
  }

  // Startup and a click can overlap: both wait for the same check.
  let runningCheck
  let stopTimer
  const checkOnce = () => {
    clearTimeout(stopTimer)
    runningCheck ??= check().finally(() => {
      runningCheck = undefined
      stopTimer = setTimeout(stopWorker, RESULT_DISPLAY_MS)
    })
    return runningCheck
  }
  orca.commands.register('gigaam.check', checkOnce)
  void checkOnce()
}
