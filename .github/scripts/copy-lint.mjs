// Words and constructions that public text must not use (docs/design.md, Copy).
// Checks Markdown files, the site's pages and the app's copy
// (`apps/mobile/src/copy/`), with code blocks and inline code left out. A line
// ending in `<!-- copy-lint-ignore -->` is skipped: quoting a banned phrase to
// explain it is fine.
//
//   node .github/scripts/copy-lint.mjs            # every tracked file it covers
//   node .github/scripts/copy-lint.mjs a.md b.md  # just these (the pre-commit hook)

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const COVERED = (f) =>
  !f.startsWith(".github/scripts/") &&
  !f.startsWith("data/") &&
  // agent skills vendored from the Solana Mobile template
  !/(^|\/)\.(agents|claude)\//.test(f) &&
  (f.endsWith(".md") || /^site\/.+\.html$/.test(f) || /^apps\/mobile\/src\/copy\/.+\.(ts|json)$/.test(f));

const WORDS = [
  // empty intensifiers and launch words
  "seamless", "seamlessly", "unlock", "unleash", "empower", "elevate", "supercharge", "game-changer",
  "game changer", "revolutionary", "democratize", "cutting-edge", "innovative", "blazing-fast", "DeFAI",
  // the generated-text vocabulary
  "delve", "crucial", "pivotal", "underscore", "showcase", "tapestry", "robust", "leverage", "foster",
  "meticulous", "vibrant", "align with",
  // promises nobody can keep
  "never get rugged", "100% safe", "rug-proof", "guaranteed",
  // false suspense and filler
  "let's dive in", "here's the thing", "the result?", "the truth?", "imagine a world", "it's worth noting",
  "it's important to note",
  // CoinGecko neutrality (docs/coingecko.md)
  "CoinGecko says", "CoinGecko warns", "CoinGecko sold", "verified by CoinGecko",
];

const CHECKS = [
  { name: "banned word", test: (l) => WORDS.find((w) => new RegExp(`(^|[^a-z])${escape(w)}([^a-z]|$)`, "i").test(l)) },
  { name: "em dash", test: (l) => l.includes("—") && "—" },
  { name: "arrow in prose", test: (l) => /→/.test(l) && "→" },
  { name: "emoji", test: (l) => (/\p{Extended_Pictographic}/u.exec(l) ?? [])[0] },
  { name: "placeholder", test: (l) => (/\b(TODO|TBD|XX+|lorem ipsum)\b|\bX SOL\b/i.exec(l) ?? [])[0] },
  { name: "not X, but Y", test: (l) => (/\b(it's|it is|this is) not\b[^.]*,\s*(it's|but)\b/i.exec(l) ?? [])[0] },
];

function escape(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function files() {
  const given = process.argv.slice(2);
  if (given.length) return given.map((f) => f.replace(/\\/g, "/")).filter((f) => COVERED(f) && existsSync(f));
  try {
    return execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(COVERED);
  } catch {
    return [];
  }
}

let problems = 0;
for (const file of files()) {
  let fenced = false;
  readFileSync(file, "utf8")
    .split(/\r?\n/)
    .forEach((raw, i) => {
      if (/^\s*(```|~~~)/.test(raw)) {
        fenced = !fenced;
        return;
      }
      if (fenced || raw.trimEnd().endsWith("<!-- copy-lint-ignore -->")) return;
      const line = raw.replace(/`[^`]*`/g, "").replace(/\]\([^)]*\)/g, "]");
      for (const check of CHECKS) {
        const hit = check.test(line);
        if (!hit) continue;
        problems++;
        const text = `${file}:${i + 1}: ${check.name} "${hit}"`;
        console.error(process.env.GITHUB_ACTIONS ? `::error file=${file},line=${i + 1}::${text}` : text);
      }
    });
}
if (problems) console.error(`${problems} problem(s). The rules: docs/design.md › Copy.`);
process.exit(problems ? 1 : 0);
