#!/usr/bin/env node
// Promotes a TestFlight build to the stable channel on the iPhone: the App Store. Run by .github/workflows/promote.yml
// (to stable) for the newest build whose tag ios-b<build> is on or before the released commit.
// While the app has never been on the App Store (no version was ever released there), it says so and skips: the first
// App Store release (screenshots, review notes, pricing) is made by hand in App Store Connect. After that, each
// stable release: the App Store version of the build's version (CFBundleShortVersionString: package.json's version
// when the build was made, testflight.yml) is made or reused, gets the build and "What's New" and is submitted to
// Apple's review. Apple needs the App Store version string to be the build's own version, so the App Store version is
// named after package.json's version through the build: with RELEASE_VERSION (the stable release's X.Y.Z) a build
// of another version is refused before anything changes (docs/RELEASING.md, "Version names").
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE (the .p8), ASC_BUNDLE_ID, BUILD (or the first argument),
//      WHATS_NEW (the release notes; default: a short line), RELEASE_VERSION (optional).
import { createPrivateKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE } = process.env
const BUNDLE = process.env.ASC_BUNDLE_ID
const BUILD = process.argv[2] || process.env.BUILD
const WHATS_NEW = (process.env.WHATS_NEW || 'Fixes and improvements.').slice(0, 4000)
if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_FILE || !BUNDLE || !BUILD) { console.error('ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE, ASC_BUNDLE_ID and BUILD are needed.'); process.exit(1) }

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url')
function token() {
  const now = Math.floor(Date.now() / 1000)
  const head = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`
  const sig = sign('sha256', Buffer.from(head), { key: createPrivateKey(readFileSync(ASC_KEY_FILE)), dsaEncoding: 'ieee-p1363' })
  return `${head}.${sig.toString('base64url')}`
}
async function api(method, path, body) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method, headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  if (!r.ok) { const e = new Error(`${method} ${path}: ${r.status} ${text.slice(0, 400)}`); e.status = r.status; throw e }
  return text ? JSON.parse(text) : null
}

// States of a version that was released at some time, and of one that can still be changed.
const RELEASED = ['READY_FOR_SALE', 'READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_VERSION', 'REMOVED_FROM_SALE', 'DEVELOPER_REMOVED_FROM_SALE', 'PROCESSING_FOR_DISTRIBUTION', 'PENDING_APPLE_RELEASE', 'PENDING_DEVELOPER_RELEASE']
const EDITABLE = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY']
const stateOf = (v) => v.attributes.appVersionState || v.attributes.appStoreState

const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0]
if (!app) throw new Error(`No app with bundle id ${BUNDLE} in App Store Connect.`)
const versions = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=50`)).data
if (!versions.some((v) => RELEASED.includes(stateOf(v)))) {
  console.log(`iPhone: not on the App Store yet (no App Store version was ever released), skipped. Build ${BUILD} stays on TestFlight; the first App Store release is made by hand in App Store Connect.`)
  process.exit(0)
}

const found = await api('GET', `/v1/builds?filter[app]=${app.id}&filter[version]=${encodeURIComponent(BUILD)}&include=preReleaseVersion&limit=1`)
const build = found.data[0]
if (build?.attributes.processingState !== 'VALID') throw new Error(`Build ${BUILD} is not a processed build in App Store Connect.`)
const versionString = found.included?.find((i) => i.type === 'preReleaseVersions')?.attributes.version
if (!versionString) throw new Error(`Build ${BUILD} has no version.`)
const RELEASE_VERSION = process.env.RELEASE_VERSION
if (RELEASE_VERSION && versionString !== RELEASE_VERSION) {
  throw new Error(`Build ${BUILD} is version ${versionString}, the release is ${RELEASE_VERSION}: every platform shows the same version, so the App Store gets a build of ${RELEASE_VERSION}. Promote a beta whose commit has an iPhone build of ${RELEASE_VERSION} (a change of package.json's version starts one: it touches ios/project.yml), or run testflight.yml on master while package.json is ${RELEASE_VERSION} and make a beta of that commit.`)
}
if (versions.some((v) => v.attributes.versionString === versionString && RELEASED.includes(stateOf(v)))) {
  throw new Error(`Version ${versionString} is already on the App Store: the build was made before package.json got the next version. Let a build of the new version reach TestFlight and promote again.`)
}
if (versions.some((v) => ['WAITING_FOR_REVIEW', 'IN_REVIEW', 'READY_FOR_REVIEW', 'WAITING_FOR_EXPORT_COMPLIANCE'].includes(stateOf(v)))) {
  throw new Error('Another App Store version is in review: wait for it (or withdraw it in App Store Connect) and promote again.')
}

let version = versions.find((v) => EDITABLE.includes(stateOf(v)))
if (version && version.attributes.versionString !== versionString) {
  version = (await api('PATCH', `/v1/appStoreVersions/${version.id}`, { data: { type: 'appStoreVersions', id: version.id, attributes: { versionString } } })).data
} else if (!version) {
  version = (await api('POST', '/v1/appStoreVersions', { data: { type: 'appStoreVersions', attributes: { platform: 'IOS', versionString }, relationships: { app: { data: { type: 'apps', id: app.id } } } } })).data
}
await api('PATCH', `/v1/appStoreVersions/${version.id}/relationships/build`, { data: { type: 'builds', id: build.id } })
for (const loc of (await api('GET', `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`)).data) {
  await api('PATCH', `/v1/appStoreVersionLocalizations/${loc.id}`, { data: { type: 'appStoreVersionLocalizations', id: loc.id, attributes: { whatsNew: WHATS_NEW } } })
}

const submission = (await api('POST', '/v1/reviewSubmissions', { data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: app.id } } } } })).data
await api('POST', '/v1/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: { reviewSubmission: { data: { type: 'reviewSubmissions', id: submission.id } }, appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } } } })
await api('PATCH', `/v1/reviewSubmissions/${submission.id}`, { data: { type: 'reviewSubmissions', id: submission.id, attributes: { submitted: true } } })
console.log(`iPhone: build ${BUILD} is App Store version ${versionString} and submitted to Apple's review.`)
