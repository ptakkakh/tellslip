# Design

The rules every screen, notification, README image and video frame follows.
Tellslip is read in a stressful moment, on a phone, often on the lock screen:
state first, one decision per screen, nothing decorative.

## Platform

- Native Android: the native stack navigator, system switches and bottom
  sheets, Material 3 as the skeleton with our own tokens on top. Nothing that
  looks like a web page in a phone frame.
- One main screen. At the top an orange block holds the island, the one
  number that matters (what is guarded now) and a line of
  plain facts under it: wallets watched, when the first guard ends. The block
  turns red while a guard sells. A dark sheet slides over the block with the
  joined action bar (market, wallet, receipts, "Revoke all"), the tokens and
  the receipts. No tab bar, no floating action button, no greeting, no
  portfolio value.
- The island is the bar on the orange block: a dark capsule across the top,
  the way a phone's camera cut-out holds live state. The orange mark (or a
  back arrow on a guard) and the name sit on the left; the cluster in orange
  after a hairline while it is not mainnet, and at most one action
  (settings), sit on the right. It fades in once when the screen opens. Nothing else on the
  block is outlined or boxed.
- The welcome and each guard open on the same orange block: the welcome with
  the promise in big ink type, a guard with its amount and facts (red while it
  sells). Other screens are dark with a back button and a title.
- "Revoke all" is visible on the main screen (in the action bar, in red), on
  every receipt and in the notification of an armed guard.
- Errors and confirmations are notices that drop in at the top of the screen,
  clear of the buttons, and leave by themselves: an icon in the state's colour,
  a short title, one sentence the reader can act on. Never the system alert
  box, a stack trace or "something went wrong".
- Tokens show their own icon: the logo when there is one, SOL's mark for
  practice SOL, a mark of its own for each devnet market coin (a fern, a kiln,
  a moth, each on its own colour), else a disc coloured by the mint. Never
  letters on a grey tile. A row names the token and its symbol; the mint stays
  on the guard screen, except to tell apart two coins of one name.
- The sheet's order: the action bar, then the tokens (with "Connect wallet" in
  their heading while none is connected), the devnet market hint while nothing is
  armed, the receipts, and "How Tellslip works" under About. Icons and text in
  every list sit in the same two columns.
- Icons: Material Symbols, one style, only where they mean an action or a state.
  No emoji anywhere in the interface.
- Haptics: confirm when a guard is armed, a distinct pattern when a receipt
  arrives, reject when a transaction is refused.

## Colour

Tokens are named after state, never `primary` or `accent`.

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#0B0D10` | App and splash background, the sheet |
| `--surface` | `#14171C` | Cards, the action bar, the receipt slip |
| `--raised` | `#1C2128` | Pressed cards, tiles, quiet buttons, skeletons |
| `--line` | `#262C35` | Hairlines, leaders, empty meters |
| `--brand` | `#FF8A4C` | The header block, the icon tile, the one main button on a screen |
| `--brand-deep` | `#E8733A` | A pressed main button |
| `--ink-on-brand` | `#1A0D05` | Glyph and text on orange |
| `--armed` | `#FFC53D` | Only the "armed" state and warnings |
| `--safe` | `#2EE6A8` | Only "you are out" |
| `--tripped` | `#FF4D5E` | Only an insider move, "selling" or an error |
| `--text` | `#F2F4F7` | Text on the dark background |
| `--text-2` | `#A6AEBB` | Secondary text |
| `--muted` | `#6B7480` | Labels, captions, mints |

- Flat colours. No gradients, glows, neon, glass panels, purple, or the Solana
  purple-green gradient.
- Colour marks a state. Categories are told apart by words or position.
- A headline is one colour; no single highlighted word.

## Type

| Face | Role |
|---|---|
| Inter | Headlines, amounts (700, tabular figures) and all interface text (400, 500, 600) |
| Inter 500 | Addresses, mints and transaction hashes, shortened to `35X9...qFNJ` |

- One face. A second, monospaced face for addresses read as a terminal; a
  shortened address in Inter reads as a wallet does.
- Sentence case. No tracked-out capitals above headings. Real steps (arm,
  watch, out; arming a guard) are numbered `01`, `02`, `03` in orange beside
  each step, with a hairline between them; no filled number squares.
- Large amounts tighten to about `-0.03em`; body text untracked.
- No slashed zeros in amounts: they read as a terminal, not a wallet.

## Layout

- Group with space, type and alignment. A card only for an object you act on:
  a bag, a receipt.
- A decision screen has one number or state, one sentence of why, one button.
- A subtitle only when it says something the heading does not.
- No one-sided coloured border on a panel, no icon in a circle above a heading,
  no grid of identical cards, no pill above a title, no pill-shaped buttons
  (the island is the one capsule, and it is a bar, not a button),
  no pulsing dots: a state is a word in its colour.
- Buttons are rectangles with a 10 dp corner. One main (orange) button per
  screen. "Revoke all" and "Revoke this guard" are red words in the content,
  under the last thing they act on, never a box pinned to the bottom.
- The receipt motif (a printed slip with torn edges and dotted leaders) is
  only for receipts of a sale, never for other cards.
- No status sentence in a tinted box ("1 guard armed, watching 6 wallets" on
  a darker shade of the same colour). It is the stock banner of generated
  interfaces: a container that adds no order, a count spelled out in a
  template sentence, and the meta pushed to the right edge. State goes in the
  label above the number and in the colour of the block; the numbers stand
  as separate facts, the way a wallet shows a balance and its change.
- No full-width outlined button pinned under the list. Actions live in the
  action bar; a screen has at most one big button, and it means "go on".

## Screens

| Screen | What it holds |
|---|---|
| Welcome | Shown once: the promise on the orange block, the three real steps (arm, watch, out) on the sheet, the trust sentence, "Try it on devnet", "Connect wallet" |
| Your bags | The one main screen: the orange block with what is guarded and its facts, the action bar (market, wallet, receipts, "Revoke all"), the tokens with their state (a tap on one not guarded opens its sheet), the last receipts |
| Guard | One armed guard: the amount and its facts on the block, each rule of the trigger with a meter, the watched wallets, the limits, "Revoke this guard" |
| Market | Devnet only: test funds from the faucet, then each coin with its price, its pool and "Buy with 1" or "Buy with 2"; one plain line saying Tellslip runs these coins' insiders |
| Arm | Three steps with a progress bar: who we would watch (read from the pool's history, each wallet with where it came from), what the wallet will show, the notification primer. A token the program would refuse says why |
| Receipt | A printed slip: "You are out", what it paid, what holding would give now, the time from the trigger to the sale, counted in slots |
| Receipts | Every receipt this phone has shown, newest first |
| Settings, How it works | The wallet, the cluster, notifications, the program; the rules in plain words |

Sub-screens have a back button and a title in the bar, no tab bar. The
cluster shows as a badge while it is not mainnet.

## Motion

One planned moment: the sale, from the countdown to the receipt, where the
amount counts up and the check springs in. Everything else moves only in
answer to a touch or to data arriving: a pressed control gives to 97%, list
rows come in from just below one after another, loading rows breathe as grey
skeletons and meters slide to their value. All of it respects reduced motion
(react-native-reanimated).

## Brand files

`assets/brand/`: the mark, the apricot store icon (512, no alpha), adaptive
foreground and monochrome layers (432), the 24 dp notification glyph (white,
coloured in code with `0xFFFF8A4C`), the wordmark in two versions and the 1200x600
banner with its bottom-left 300x300 corner left empty.

Splash: window background `#0B0D10`, icon background `#FF8A4C`, the adaptive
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
