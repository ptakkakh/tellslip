# Design

The rules every screen, notification, README image and video frame follows.
Tellslip is read in a stressful moment, on a phone, often on the lock screen:
state first, one decision per screen, nothing decorative.

## Platform

- Native Android: the native stack navigator, system switches and bottom
  sheets, Material 3 as the skeleton with our own tokens on top. Nothing that
  looks like a web page in a phone frame.
- One main screen, on an espresso ground. At the top the mark on its apricot
  tile, the wordmark, the cluster while it is not mainnet and settings. Under
  it the one number that matters (what is guarded now) in Archivo, one
  sentence about the rule closest to setting it off, and a thick time bar for
  the guard's 30 days with its state on the left and the days left on the
  right. The bar turns red while a guard sells. Then the main actions as four
  tiles (market, wallet, slips, "Revoke all"), the tokens and the slips. No
  tab bar, no floating action button, no greeting, no portfolio value.
- With nothing armed the number gives way to "Nothing armed", one line on
  what to do and the apricot "Open the market" button.
- Inner screens open on a bar with back (or close) on the left and what the
  screen is about, in small type, on the right, then a big Archivo title.
- "Revoke all" is visible on the main screen (a red tile), on every slip and
  in the notification of an armed guard.
- Errors and confirmations are notices that drop in at the top of the screen,
  clear of the buttons, and leave by themselves: an icon in the state's colour,
  a short title, one sentence the reader can act on. Never the system alert
  box, a stack trace or "something went wrong".
- Tokens show their own icon: the logo when there is one, three sand bars on a
  brown disc for practice SOL (never SOL's own colours: it is not SOL), a mark
  of its own for each devnet market coin (a fern, a kiln, a moth), else a disc
  coloured by the mint. Never letters on a grey tile. A row names the token
  and its symbol; the mint stays on the guard screen, except to tell apart two
  coins of one name.
- Icons: Material Symbols, one style, only where they mean an action or a state.
  No emoji anywhere in the interface.

## Colour

Tokens are named after state, never `primary` or `accent`. The ground is
darker than its tiles, so layers part without borders.

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#1B130C` | App and splash background |
| `--surface` | `#2A1F15` | Tiles, cards, the time bar's track, skeletons |
| `--raised` | `#35281C` | Quiet buttons, the hold button before it fills, pressed cards |
| `--line` | `#352D26` | Hairlines between rows |
| `--brand` | `#FFB38A` | Apricot: the mark's tile and the one main button on a screen. Never a state |
| `--brand-deep` | `#F29C6E` | A pressed main button |
| `--ink-on-brand` | `#2B1D10` | Glyph and text on apricot or amber |
| `--armed` | `#FFB020` | Only "guarded", a rule nearing, the hold filling |
| `--safe` | `#2FD4A3` | Only "you are out" |
| `--tripped` | `#FF5C4D` | Only an insider move, "selling", "Revoke all" or an error |
| `--text` | `#FBF7F0` | Text |
| `--text-2` | `#E3D3B5` | Secondary text, links |
| `--muted` | `#A8936F` | Labels, captions |
| `--paper` | `#F3EDE2` | The slip, the one thing made to look like paper |
| `--ink`, `--ink-2` | `#2B1D10`, `#6A5844` | Text on the slip |
| `--stamp` | `#0E7A5C` | The stamp and "kept" on the slip |

- Flat colours. No gradients, glows, neon, glass panels, purple, or the Solana
  purple-green gradient.
- Colour marks a state. Categories are told apart by words or position.
- A headline is one colour; no single highlighted word.

## Type

| Face | Role |
|---|---|
| Archivo Expanded 780 | Titles and amounts: display 29 to 32, heading 25, title 19, the home amount 46 with its unit at 18 |
| Atkinson Hyperlegible Next 400 to 700 | Everything you read: body 15.5 on 22, labels 13.5 |
| Atkinson Hyperlegible Mono 500 | Addresses and hashes only, shortened to `35X9...qFNJ` |

- The faces are cut from the OFL variable fonts at fixed widths and weights
  (`apps/mobile/assets/fonts`, licences beside them).
- Amounts use tabular figures. Atkinson's slashed zero stays: it is there so
  0 and O are never confused.
- Sentence case. No tracked-out capitals above headings; the one set of
  capitals is the stamp on a slip. Real steps (arm, watch, out) are numbered
  `01`, `02`, `03` beside each step, with a hairline between them.

## Layout

- Group with space, type and alignment. A card only for an object you act on
  or a set of limits read together.
- A decision screen has one number or state, one sentence of why, one button.
- A subtitle only when it says something the heading does not.
- No one-sided coloured border on a panel, no icon in a circle above a heading,
  no grid of identical cards, no pill above a title, no pill-shaped buttons,
  no pulsing dots: a state is a word in its colour.
- Radii: 8 for the mark's tile, 14 for buttons and tiles, 20 for cards, 26
  for sheets. Only the slip and notices cast a shadow.
- One main (apricot) button per screen. "Revoke this guard" is red words under
  the last thing it acts on, never a box pinned to the bottom.
- The step that hands over a token is held, not tapped: "Hold to arm" fills
  amber over 1.2 s and letting go early empties it. A screen reader's
  activate arms at once.
- The slip (paper, torn edges, dotted leaders, a stamp) is only for the sale,
  never for other cards.
- No status sentence in a tinted box. State is a word in its colour under the
  time bar; the numbers stand as separate facts.

## Screens

| Screen | What it holds |
|---|---|
| Welcome | Shown once, three pages you swipe: a guard with its bar filling, who holds a coin, an example slip that prints. Then the trust sentence, "Try it on devnet", "Connect wallet", "Look around first" |
| Home | The header, the number, its sentence and the time bar (or "Nothing armed"), the four action tiles, the tokens with their state (a tap on one not guarded opens its first look), the last slips |
| Arm | Three steps: the first look (a bar of who holds the coin, insiders, early buyers, the pool and everyone else, with one sentence, then who we would watch, each wallet with where it came from), what the wallet will show with "Hold to arm", the notification primer. A token the program would refuse says why |
| Guard | The amount, its sentence and time bar, each rule of the trigger with a meter, who it watches, the limits, "Revoke this guard" |
| Market | Devnet only: test funds from the faucet, then each coin with its price, its pool and "Buy with 1" or "Buy with 2"; one plain line saying Tellslip runs these coins' insiders |
| Slip | "You are out", then the slip prints: what it paid, what holding would give now, what leaving kept, the time from the trigger to the sale, the stamp |
| Slips | Every slip this phone has shown, as a pile of paper, newest first |
| Settings, How it works | The wallet, the cluster, notifications, the program; the rules in plain words |

## Motion

| Name | Time | For |
|---|---|---|
| quick | 120 ms | A press gives to 97%, no spring |
| base | 220 ms | A state changes, a stamp lands |
| bar | 420 ms | A bar or meter slides to its value |
| print | 1.7 s | The slip feeds out in nine steps |

Two planned moments: the hold that arms a guard and the slip printing after a
sale. Everything else moves only in answer to a touch or to data arriving:
rows come in from just below one after another, loading shapes breathe as
skeletons the size of what they stand for. All of it respects reduced motion
(react-native-reanimated): the slip is simply there, the hold still needs a
hold.

## Haptics

| Moment | Feel |
|---|---|
| Holding to arm | A selection tick every 150 ms, then success when armed |
| A rule nears its threshold | One warning |
| The guard trips | Error, then a heavy tap |
| The slip prints | A light tap per step, a medium one for the stamp |
| A receipt arrives | Two heavy taps |
| A transaction is refused | Error |

## Brand files

`assets/brand/`: the mark, the apricot store icon (512, no alpha), adaptive
foreground and monochrome layers (432), the 24 dp notification glyph (white,
coloured in code with `#FFB38A`), the wordmark in two versions and the 1200x600
banner with its bottom-left 300x300 corner left empty.

Splash: window background `#1B130C`, icon background `#FFB38A`, the adaptive
foreground as the icon. Both need a native rebuild to change.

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
