// Before a release is built: the tag's version is the one in every manifest.
// A release that fails this would ship an APK whose version the app, the
// dApp Store and the program client cannot tell apart.
// Usage: node .github/scripts/release-check.mjs v0.1.0

import { existsSync, readFileSync } from "node:fs";

const tag = process.argv[2] ?? "";
const version = tag.replace(/^v/, "");
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(version)) {
  fail(`"${tag}" is not a version tag like v0.1.0`);
}

const path = (p) => new URL(`../../${p}`, import.meta.url);
const read = (p) => readFileSync(path(p), "utf8");

const found = {};
if (existsSync(path("apps/mobile/package.json"))) {
  found["apps/mobile/package.json"] = JSON.parse(read("apps/mobile/package.json")).version;
}
if (existsSync(path("apps/mobile/app.json"))) {
  found["apps/mobile/app.json (expo.version)"] = JSON.parse(read("apps/mobile/app.json")).expo?.version;
}
if (existsSync(path("Cargo.toml"))) {
  found["Cargo.toml (workspace)"] = /\[workspace\.package\][^[]*?version\s*=\s*"([^"]+)"/s.exec(read("Cargo.toml"))?.[1];
}
if (!Object.keys(found).length) fail("no manifest found to compare the tag with");

const wrong = Object.entries(found).filter(([, v]) => v !== version);
if (wrong.length) {
  fail(`tag ${tag}, but ${wrong.map(([f, v]) => `${f} says ${v ?? "nothing"}`).join(", ")}`);
}

console.log(`Releasing ${version}: manifests agree.`);

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}
