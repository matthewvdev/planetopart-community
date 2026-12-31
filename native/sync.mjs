// Run from native/. The first launch creates the project. Later launches keep
// custom icons, signing settings, privacy declarations and other native edits.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

const config = JSON.parse(readFileSync('capacitor.config.json', 'utf8'))
const icon = process.env.PLANETOPART_ICON
const targets = process.argv.slice(2)
if (!targets.length) targets.push('android', 'ios')
if (targets.some(p => !['android', 'ios'].includes(p))) throw Error('Choose ios or android.')
if (icon && !existsSync(icon)) throw Error('PLANETOPART_ICON must point to an image you can use.')
if (!existsSync(join(config.webDir, 'index.html'))) {
  throw Error('Build PlaneToPart first. Run npm run build in ../app and check dist/index.html.')
}

for (const target of targets) {
  const first = !existsSync(target)
  execFileSync(process.execPath, [
    'node_modules/@capacitor/cli/bin/capacitor', first ? 'add' : 'sync', target
  ], { stdio: 'inherit', env: { ...process.env, CAP_TELEMETRY_DISABLED: '1' } })
  if (first) {
    if (target === 'ios') setupIOS()
    else setupAndroid()
  }
  if (icon && (first || process.env.PLANETOPART_REFRESH_ICONS === '1')) await generateIcons(target)
}

function setupAndroid() {
  // Restrict the generated FileProvider to model exports.
  writeFileSync('android/app/src/main/res/xml/file_paths.xml', `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
  <cache-path name="exports" path="planetopart/" />
</paths>
`)
}

function setupIOS() {
  // Link the app's privacy manifest in the Capacitor 9 SwiftPM template.
  const path = 'ios/App/App.xcodeproj/project.pbxproj'
  let project = readFileSync(path, 'utf8')
  const file = '91C13AAF38895125DD000456 /* PrivacyInfo.xcprivacy */'
  const build = '91C13AAF38895125DD000457 /* PrivacyInfo.xcprivacy in Resources */'
  const insert = (before, value) => {
    if (!project.includes(before)) throw Error('Unexpected Xcode template. Add PrivacyInfo.xcprivacy to the App target in Xcode.')
    project = project.replace(before, value + '\n' + before)
  }
  insert('/* End PBXBuildFile section */', '\t\t' + build + ' = {isa = PBXBuildFile; fileRef = ' + file + '; };')
  insert('/* End PBXFileReference section */', '\t\t' + file + ' = {isa = PBXFileReference; lastKnownFileType = text.xml; path = PrivacyInfo.xcprivacy; sourceTree = "<group>"; };')
  insert('\t\t\t\t504EC3131FED79650016851F /* Info.plist */,', '\t\t\t\t' + file + ',')
  insert('\t\t\t\t504EC30F1FED79650016851F /* Assets.xcassets in Resources */,', '\t\t\t\t' + build + ',')
  copyFileSync('PrivacyInfo.xcprivacy', 'ios/App/App/PrivacyInfo.xcprivacy')
  writeFileSync(path, project)
}

async function generateIcons(platform) {
  const apple = platform === 'ios'
  const base = apple ? 'ios/App/App/Assets.xcassets' : 'android/app/src/main/res'
  const sources = readdirSync(base, { recursive: true }).filter(path =>
    /^(AppIcon-512@2x|ic_launcher(_round|_foreground)?|splash[-\d+x]*)\.png$/.test(path.split(/[\\/]/).pop())
  )
  for (const relative of sources) {
    const path = join(base, relative)
    const { width, height } = await sharp(path).metadata()
    const splash = relative.includes('splash')
    const ratio = splash ? 0.19 : relative.includes('_foreground') ? 0.62 : 1
    const size = Math.round(Math.min(width, height) * ratio)
    const mark = await sharp(icon).resize(size, size).png().toBuffer()
    const background = splash ? config.backgroundColor : '#ffffff'
    await sharp({ create: { width, height, channels: 3, background } })
      .composite([{ input: mark, gravity: 'center' }]).removeAlpha().png().toFile(path)
  }
}
