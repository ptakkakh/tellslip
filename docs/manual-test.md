# Manual test

The checks a machine cannot make: what the wallet shows, what the lock screen
shows, and how it feels to use under pressure. Run it on both emulators from
[development.md](development.md) before each release. Beta testers with a
Seeker run the last section and send a screen recording.

Write down the build, the emulator or device, the wallet and the result of each
step in the release pull request, or in `data/beta/` for testers.

## Install from zero

1. Wipe the emulator (`emulator -avd tellslip-34-aosp -wipe-data`).
2. Install Fake Wallet, then the release APK from GitHub Releases.
3. Open Tellslip. Expected: the bag list screen with one button to connect, no
   sign-up, no tour.

## Connect

1. Tap connect and approve in the wallet.
2. Expected: your address in mono, the tokens of the wallet, the "Devnet"
   badge in the island.

## The devnet market

1. On a fresh install the welcome shows the three steps and the trust sentence.
   Tap "Try it on devnet", then "Get test funds". Expected: "Test funds sent"
   and the practice SOL under "Test funds".
2. Tap "Buy with 1" on a coin. Expected: the wallet's signing screen when one
   is connected, then "Bought" and the coin in the tokens as "Not guarded".
3. Tap the coin. Expected: "Who we would watch", read in a few seconds: the
   insiders and early buyers, each wallet with where it came from (created the
   coin, got coins before trading opened, large holder who bought early). Tap
   "Next".
4. Tap "Arm". Expected: the "What you will see in your wallet" screen, then the
   wallet's own approval screen with the exact amount. Note any warning the
   wallet shows, word for word.
5. After the first arm only: "See the receipt on your lock screen". Tap "Allow
   notifications" and allow in the system dialog. Expected: a "Guard armed"
   notification with "Revoke all".
6. Touch nothing. Expected, one to five minutes later: "Selling now" on the
   guard and in the notification, then the "you are out" receipt opens by
   itself, with the price kept and the seconds from the trigger, and the
   receipt as a notification.
7. A token the program would refuse (one whose mint authority is still set, or
   with no pool we can guard): tap it. Expected: "This token cannot be
   guarded" and the reason.

## The guard screen

1. Buy and arm a coin on the devnet market, go back and tap its guard on the
   bags list.
2. Expected: the armed amount, "What sets it off" with each rule and how close
   it is, every watched wallet with its class and its balance against the
   baseline, the floor, where it pays and the days left.
3. Tap "Revoke this guard" and approve. Expected: back on the list with
   "Nothing armed".

## Lock screen

1. Buy and arm a coin again and lock the emulator (power button in the side
   bar, then set a PIN in Settings if none is set).
2. Expected: the receipt appears on the lock screen with the amount, the
   CoinGecko fact with its time, and no address.

## Revoke all

1. Buy and arm two coins.
2. Tap "Revoke all" on the main screen and approve in the wallet. Also try it
   from the guard's notification: it opens the app and asks the wallet.
3. Expected: both guards gone in the app, and no approval left for the guard's
   delegate on the token accounts (check on Solscan, devnet).

## Words

Read every screen you saw aloud. Note anything that sounds like a verdict
("safe", "verified"), a promise of speed, or a word a trader would not use.

## On a Seeker (beta testers)

These only exist on a real Seeker. Record the screen for each.

1. Connect with Seeker Connect. Expected: the Seed Vault Wallet sheet, no
   wallet picker.
2. Arm a guard on mainnet for a small amount. Expected: Seed Vault's approval
   screen, confirmed with a double press of the side button. Note its wording.
3. Expected: the app knows the device holds a Seeker Genesis Token (the guard
   count on the beta page goes up by one Seeker).
4. Arm a coin on the devnet market and leave the app in the background until
   its insiders sell. Expected: the countdown and the receipt arrive.
