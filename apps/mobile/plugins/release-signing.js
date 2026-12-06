// Signs release builds with the upload key from the environment, never the
// debug key the template uses. Without the four variables a release build
// fails instead of shipping a debug-signed APK.
//
//   TELLSLIP_KEYSTORE        path to the keystore file
//   TELLSLIP_KEYSTORE_PASSWORD, TELLSLIP_KEY_ALIAS, TELLSLIP_KEY_PASSWORD
const { withAppBuildGradle } = require('expo/config-plugins')

const RELEASE = `
        release {
            def env = System.getenv()
            if (env.TELLSLIP_KEYSTORE) {
                storeFile file(env.TELLSLIP_KEYSTORE)
                storePassword env.TELLSLIP_KEYSTORE_PASSWORD
                keyAlias env.TELLSLIP_KEY_ALIAS
                keyPassword env.TELLSLIP_KEY_PASSWORD
            }
        }`

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    let g = c.modResults.contents
    if (g.includes('TELLSLIP_KEYSTORE')) return c
    g = g.replace(/signingConfigs \{/, (m) => `${m}${RELEASE}`)
    g = g.replace(/(release \{[^}]*?)signingConfig signingConfigs\.debug/, '$1signingConfig signingConfigs.release')
    if (!g.includes('signingConfig signingConfigs.release')) throw new Error('release-signing: build.gradle layout changed')
    c.modResults.contents = g
    return c
  })
}
