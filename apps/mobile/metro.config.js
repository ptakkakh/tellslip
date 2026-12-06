const { getDefaultConfig } = require('expo/metro-config')
const { withUniwindConfig } = require('uniwind/metro') // make sure this import exists
const path = require('path')

const sdk = path.resolve(__dirname, '../../packages/sdk')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// @tellslip/sdk is TypeScript source in packages/sdk. Watch it, and resolve its
// imports (@solana/kit) from this app, so there is one copy of each package.
config.watchFolders = [...(config.watchFolders ?? []), sdk]
const appEntry = path.join(__dirname, 'index.js')
const resolveRequest = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const from = context.originModulePath.split(path.sep).join('/')
  const fromSdk = from.includes('/packages/sdk/') && !moduleName.startsWith('.')
  const ctx = fromSdk ? { ...context, originModulePath: appEntry } : context
  return (resolveRequest ?? ctx.resolveRequest)(ctx, moduleName, platform)
}

// Apply uniwind modifications before exporting
const uniwindConfig = withUniwindConfig(config, {
  // relative path to your global.css file
  cssEntryFile: './src/global.css',
  // optional: path to typings
  dtsFile: './src/uniwind-types.d.ts',
})

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
uniwindConfig.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

module.exports = uniwindConfig
