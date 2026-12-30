import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const listing = JSON.parse(read('store/listing.json'))

test('the texts for the stores are as short as the stores demand', () => {
  const limits = { name: 30, subtitle: 30, short: 80, keywords: 100, description: 4000 }
  assert.deepEqual(Object.keys(limits).filter(field => !listing[field] || listing[field].length > limits[field]), [])
})

test('both apps have one identity and one version', () => {
  const { appId, appName } = JSON.parse(read('apps/capacitor.config.json'))
  const { version } = JSON.parse(read('apps/package.json'))
  const [gradle, xcode] = [read('apps/android/app/build.gradle'), read('apps/ios/App/App.xcodeproj/project.pbxproj')]
  const all = (text, pattern) => [...new Set([...text.matchAll(pattern)].map(([, value]) => value))]
  assert.equal(appName, listing.name)
  assert.deepEqual([all(gradle, /applicationId "(.+)"/g), all(xcode, /PRODUCT_BUNDLE_IDENTIFIER = (.+);/g)], [[appId], [appId]])
  assert.deepEqual([all(gradle, /versionName "(.+)"/g), all(xcode, /MARKETING_VERSION = (.+);/g)], [[version], [version]])
  assert.deepEqual(all(gradle, /versionCode (\d+)/g), all(xcode, /CURRENT_PROJECT_VERSION = (\d+);/g))
})
