const { execFileSync, spawn } = require('node:child_process')
const { createHash } = require('node:crypto')
const { constants, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')

function macElectronPath() {
  const desktopDir = resolve(__dirname, '..')
  const originalBundle = resolve(require('electron'), '../../..')
  const icon = join(desktopDir, 'build', 'icon.icns')
  const electronVersion = require('electron/package.json').version
  const appVersion = require('../package.json').version
  const hash = createHash('sha256')
    .update(readFileSync(__filename))
    .update(readFileSync(icon))
    .update(appVersion)
    .digest('hex')
    .slice(0, 12)
  const cache = join(desktopDir, 'node_modules', '.cache', 'topia-electron', `${electronVersion}-${process.arch}-${hash}`)
  const bundle = join(cache, 'Topia.app')
  const executable = join(bundle, 'Contents', 'MacOS', 'Topia')
  if (existsSync(executable)) return executable

  // macOS takes the application menu name and About icon from the app bundle.
  // Stage a branded copy while leaving the Electron runtime used by npm intact.
  mkdirSync(cache, { recursive: true })
  const stagingDir = mkdtempSync(join(cache, 'staging-'))
  const stagedBundle = join(stagingDir, 'Topia.app')
  try {
    cpSync(originalBundle, stagedBundle, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE })
    const contents = join(stagedBundle, 'Contents')
    const plist = join(contents, 'Info.plist')
    for (const [key, value] of Object.entries({
      CFBundleDisplayName: 'Topia',
      CFBundleName: 'Topia',
      CFBundleExecutable: 'Topia',
      CFBundleIdentifier: 'com.topia.desktop.dev',
      CFBundleIconFile: 'Topia.icns',
      CFBundleShortVersionString: appVersion,
      CFBundleVersion: appVersion
    })) {
      execFileSync('/usr/bin/plutil', ['-replace', key, '-string', value, plist])
    }
    copyFileSync(icon, join(contents, 'Resources', 'Topia.icns'))
    renameSync(join(contents, 'MacOS', 'Electron'), join(contents, 'MacOS', 'Topia'))
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', stagedBundle])
    try {
      renameSync(stagedBundle, bundle)
    } catch (error) {
      if (!existsSync(executable)) throw error
    }
    return executable
  } finally {
    rmSync(stagingDir, { recursive: true, force: true })
  }
}

if (require.main === module) {
  const definition = require.resolve('electron-vite/package.json')
  const cli = join(dirname(definition), require(definition).bin['electron-vite'])
  const env = { ...process.env }
  if (process.platform === 'darwin' && !env.ELECTRON_EXEC_PATH) env.ELECTRON_EXEC_PATH = macElectronPath()
  const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], { env, stdio: 'inherit' })
  for (const signal of process.platform === 'win32' ? ['SIGINT', 'SIGTERM'] : ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => child.kill(signal))
  }
  child.on('error', error => {
    console.error(error.message)
    process.exitCode = 1
  })
  child.on('exit', code => { process.exitCode = code ?? 1 })
}

module.exports = { macElectronPath }
