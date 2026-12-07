# Design

The rules every screen, notification, README image and video frame follows.
Tellslip is read in a stressful moment, on a phone, often on the lock screen:
state first, one decision per screen, nothing decorative.

## Platform

- Native Android: the native stack navigator, system switches and bottom
  sheets, Material 3 as the skeleton with our own tokens on top. Nothing that
  looks like a web page in a phone frame.
- One main screen: the list of bags, each with its protection state and one
  switch. No tab bar of five, no floating action button, no greeting, no balance
  hero.
- "Revoke all" is visible on the main screen, on every receipt and in the
  notification of an armed guard.
- Icons: Material Symbols, one style, only where they mean an action or a state.
  No emoji anywhere in the interface.
- Haptics: confirm when a guard is armed, a distinct pattern when a receipt
  arrives, reject when a transaction is refused.

## Colour

Tokens are named after state, never `primary` or `accent`.

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#2A1F15` | App and splash background |
| `--brand` | `#FFB38A` | Icon tile, the one main button on a screen |
| `--ink-on-brand` | `#2B1D10` | Glyph and text on apricot |
| `--armed` | `#FFB020` | Only the "armed" state and warnings |
| `--safe` | `#2FD4A3` | Only "you are out" |
| `--tripped` | `#FF5C4D` | Only an insider move or an error |
| `--text` | `#F3EDE2` | Text on the dark background |
| `--text-2` | `#F2DDB4` | Secondary text |

- Flat colours. No gradients, glows, neon, glass panels, purple, or the Solana
  purple-green gradient.
- Colour marks a state. Categories are told apart by words or position.
- A headline is one colour; no single highlighted word.

## Type

| Face | Role |
|---|---|
| Archivo | Headlines and amounts, tabular figures and slashed zero (`tnum`, `zero`) |
| Atkinson Hyperlegible Next | All interface and body text |
| Atkinson Hyperlegible Mono | Only addresses, mints and transaction hashes |

- Sentence case. No tracked-out capitals above headings, no `01 ·` numbering
  except for real steps (install, guard, watch).
- Headlines in Archivo at most `-0.01em` tracking; body text untracked.
- No Inter, Geist, Space Grotesk or JetBrains Mono.

## Layout

- Group with space, type and alignment. A card only for an object you act on:
  a bag, a receipt.
- A decision screen has one number or state, one sentence of why, one button.
- A subtitle only when it says something the heading does not.
- No one-sided coloured border on a panel, no icon in a circle above a heading,
  no grid of identical cards, no pill above a title.

## Screens

| Screen | What it holds |
|---|---|
| Welcome | Shown once: the three real steps (arm, watch, out), the trust sentence, "Try a practice guard", "Connect wallet" |
| Your bags | The one main screen: the state line, armed guards, tokens with their switch, practice, receipts, "Revoke all" fixed at the bottom |
| Guard | One armed guard: amount, each rule of the trigger with a meter, the watched wallets, the limits, "Revoke this guard" |
| Practice | Four real steps with a progress bar: coin, sheet, consent, the dump and the sale |
| Receipt | "You are out", what it paid, what holding would give now, the time measured on chain |
| Settings, How it works | The wallet, the cluster, notifications, the program; the rules in plain words |

Sub-screens have a back button and a title in the bar, no tab bar. The
cluster shows as a badge while it is not mainnet.

## Motion

One planned moment: the sale, from the countdown to the receipt. Everything
else moves only in answer to a touch, and respects reduced motion.

## Brand files

`assets/brand/`: the mark, the apricot store icon (512, no alpha), adaptive
foreground and monochrome layers (432), the 24 dp notification glyph (white,
coloured in code with `0xFFFFB38A`), the wordmark in two versions and the 1200x600
banner with its bottom-left 300x300 corner left empty.

Splash: window background `#2A1F15`, icon background `#FFB38A`, the adaptive
foreground as the icon.

## Copy

Plain words, second person, short sentences. The trust sentence is used
word for word:

> Can sell only what you armed, only after the wallets you watch start dumping, paying only you.

- Say what something is. No "not X, but Y", no lists of three for rhythm, no
  em dashes in English text, no arrows or middle dots in prose.
- Facts from CoinGecko carry their time and source; Tellslip never says a token
  is safe, verified or recommended.
- No fixed number of seconds for a sale: the receipt shows the time measured
  on chain.
- English UI uses "arm" and "guard"; Polish uses "zabezpiecz" and "straż".
- `.github/scripts/copy-lint.mjs` checks the banned words and constructions.
