import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const listing = JSON.parse(read('store/listing.json'))

test('the texts for the stores are as short as the stores demand', () => {
  const limits = { name: 30, subtitle: 30, short: 80, keywords: 100, description: 4000 }
  assert.deepEqual(Object.keys(limits).filter(field => !listing[field] || listing[field].length > limits[field]), [])
})

test('the game goes by one name wherever it shows it', () => {
  const page = read('index.html')
  const shown = {
    title: /<title>(.*?)<\/title>/.exec(page)?.[1],
    heading: /<h1 id="opening">(.*?)<\/h1>/.exec(page)?.[1],
    homeScreen: /name="apple-mobile-web-app-title" content="(.*?)"/.exec(page)?.[1],
    manifest: JSON.parse(read('manifest.webmanifest')).name,
    apps: JSON.parse(read('apps/capacitor.config.json')).appName,
    android: /name="app_name">(.*?)</.exec(read('apps/android/app/src/main/res/values/strings.xml'))?.[1],
    ios: /<key>CFBundleDisplayName<\/key>\s*<string>(.*?)</.exec(read('apps/ios/App/App/Info.plist'))?.[1],
  }
  assert.deepEqual(shown, Object.fromEntries(Object.keys(shown).map(place => [place, listing.name])))
})

test('both apps have one identity and one version', () => {
  const { appId } = JSON.parse(read('apps/capacitor.config.json'))
  const { version } = JSON.parse(read('apps/package.json'))
  const [gradle, xcode] = [read('apps/android/app/build.gradle'), read('apps/ios/App/App.xcodeproj/project.pbxproj')]
  const all = (text, pattern) => [...new Set([...text.matchAll(pattern)].map(([, value]) => value))]
  assert.deepEqual([all(gradle, /applicationId "(.+)"/g), all(xcode, /PRODUCT_BUNDLE_IDENTIFIER = (.+);/g)], [[appId], [appId]])
  assert.deepEqual([all(gradle, /versionName "(.+)"/g), all(xcode, /MARKETING_VERSION = (.+);/g)], [[version], [version]])
  assert.deepEqual(all(gradle, /versionCode (\d+)/g), all(xcode, /CURRENT_PROJECT_VERSION = (\d+);/g))
})
