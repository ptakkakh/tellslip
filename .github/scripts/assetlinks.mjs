// Writes site/.well-known/assetlinks.json for the release key, so the app's
// identity URI is verified (Mobile Wallet Adapter, dApp Store).
//
//   keytool -list -v -keystore tellslip-upload.keystore -alias tellslip   # SHA256 line
//   node .github/scripts/assetlinks.mjs AB:CD:...

import { mkdirSync, writeFileSync } from "node:fs";

const fp = (process.argv[2] ?? "").toUpperCase();
if (!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(fp)) {
  console.error("usage: assetlinks.mjs <SHA-256 fingerprint, AA:BB:...>");
  process.exit(2);
}
const links = [
  {
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: "app.tellslip", sha256_cert_fingerprints: [fp] },
  },
];
mkdirSync("site/.well-known", { recursive: true });
writeFileSync("site/.well-known/assetlinks.json", JSON.stringify(links, null, 2) + "\n");
console.log("site/.well-known/assetlinks.json");
