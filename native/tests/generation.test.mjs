import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import sharp from 'sharp'

test('generates and re-syncs both native projects without clobbering custom resources', async t => {
  const root = mkdtempSync(resolve('.verify-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, 'native')
  const dist = join(root, 'app/dist')
  mkdirSync(cwd)
  mkdirSync(dist, { recursive: true })
  for (const file of ['package.json', 'capacitor.config.json', 'PrivacyInfo.xcprivacy', 'sync.mjs', 'node_modules/@capacitor']) {
    cpSync(file, join(cwd, file), { recursive: true })
  }
  const read = file => readFileSync(join(cwd, file), 'utf8')
  const sync = () => execFileSync(process.execPath, ['sync.mjs'], { cwd, env: { ...process.env, HOME: root, CI: '1', PLANETOPART_ICON: join(dist, 'icon-512.png') } })
  // A tiny fixture keeps this test independent of the web app build.
  await sharp({ create: { width: 512, height: 512, channels: 3, background: '#2463ea' } })
    .png().toFile(join(dist, 'icon-512.png'))
  const html = '<html><head></head><body>test</body></html>'
  writeFileSync(join(dist, 'index.html'), html)
  sync()
  const pbx = 'ios/App/App.xcodeproj/project.pbxproj'
  const manifest = 'ios/App/App/PrivacyInfo.xcprivacy'
  const paths = 'android/app/src/main/res/xml/file_paths.xml'
  assert.match(read(pbx), /PrivacyInfo\.xcprivacy in Resources/)
  assert.match(read(manifest), /FileTimestamp/)
  if (process.platform === 'darwin') execFileSync('plutil', ['-lint', pbx, manifest], { cwd })
  assert.match(read(paths), /path="planetopart\/"/)
  assert.doesNotMatch(read(paths), /external-path/)
  for (const name of ['Filesystem', 'Share']) {
    assert.match(read('ios/App/App/capacitor.config.json'), new RegExp(name))
    assert.match(read('android/app/src/main/assets/capacitor.plugins.json'), new RegExp(name))
  }
  const iosIcon = join(cwd, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')
  assert.equal((await sharp(iosIcon).metadata()).hasAlpha, false)
  assert.ok(existsSync(join(cwd, 'android/app/src/main/res/mipmap-mdpi/ic_launcher.png')))
  writeFileSync(join(dist, 'index.html'), html.replace('test', 'updated'))
  writeFileSync(join(cwd, paths), read(paths) + '<!-- custom -->\n')
  sync()
  assert.match(read(paths), /custom/)
  assert.match(read('android/app/src/main/assets/public/index.html'), /updated/)
  assert.match(read('ios/App/App/public/index.html'), /updated/)
})
