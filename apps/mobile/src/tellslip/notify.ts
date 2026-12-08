// Local notifications and haptics. Nothing here uses a push service, so it
// works on phones without Google Play. A guard has one notification that
// changes as it moves (armed, the hold, selling); the receipt replaces it and
// shows in full on the lock screen. None of them names an address.
import * as Haptics from 'expo-haptics'
import * as Notifications from 'expo-notifications'
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications'

import { storage } from './storage'

export const CHANNEL = 'guards'
export const GUARD_ID = 'guard'
export const ARMED_CATEGORY = 'armed'
export const REVOKE_ACTION = 'revoke'

/** The channel, the "Revoke all" action, and no banner while the app is open: the screen already shows it. */
export async function setUpNotifications(): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  })
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Guards and receipts',
    importance: AndroidImportance.HIGH,
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    vibrationPattern: [0, 120, 80, 120],
    lightColor: '#FFB38A',
  })
  await Notifications.setNotificationCategoryAsync(ARMED_CATEGORY, [
    { identifier: REVOKE_ACTION, buttonTitle: 'Revoke all', options: { opensAppToForeground: true } },
  ])
}

/** The primer comes once, after the first arm, and only if notifications are not allowed yet. */
export async function primerDue(): Promise<boolean> {
  if (storage.getBoolean('primer-shown')) return false
  return !(await Notifications.getPermissionsAsync()).granted
}

/** Records the answer; asks the system only when the owner said yes. */
export async function answerPrimer(allow: boolean): Promise<boolean> {
  storage.set('primer-shown', true)
  if (!allow) return false
  return (await Notifications.requestPermissionsAsync()).granted
}

type Content = { title: string; body: string; sticky?: boolean; categoryIdentifier?: string; data?: Record<string, string> }

function show(identifier: string, content: Content): Promise<string> {
  return Notifications.scheduleNotificationAsync({ identifier, content: { color: '#FFB38A', ...content }, trigger: { channelId: CHANNEL } })
}

/** The guard's notification while it is armed, with "Revoke all". */
export function notifyArmed(amount: string): Promise<string> {
  return show(GUARD_ID, {
    title: 'Guard armed',
    body: `${amount}. Sells only after the wallets you watch start dumping, and pays only you.`,
    sticky: true,
    categoryIdentifier: ARMED_CATEGORY,
  })
}

/** The same notification while the program waits out its hold. */
export function notifyHolding(amount: string, secondsLeft: number): Promise<string> {
  return show(GUARD_ID, {
    title: 'The wallets you watch are selling',
    body: secondsLeft > 0 ? `Your guard sells ${amount} once the hold ends, in ${secondsLeft} s.` : `The hold is over. Your guard sells ${amount} next.`,
    sticky: true,
    categoryIdentifier: ARMED_CATEGORY,
  })
}

/** The same notification once the guard tripped. */
export function notifySelling(amount: string): Promise<string> {
  return show(GUARD_ID, { title: 'Selling', body: `Your guard is selling ${amount}, at no less than the floor.`, sticky: true })
}

export type ReceiptNote = { proceeds: string; amount: string; seconds: string; url: string }

/** The receipt, in place of the guard's notification; a tap opens it in the app. */
export async function notifyReceipt(r: ReceiptNote): Promise<string> {
  await Notifications.dismissNotificationAsync(GUARD_ID)
  const time = r.seconds ? ` ${r.seconds} s from the trigger to the sale.` : ''
  return show(`receipt-${Date.now()}`, { title: 'You are out', body: `${r.proceeds} for ${r.amount}.${time}`, data: { url: r.url } })
}

/** Where a tap on a notification leads: "Revoke all", a receipt, or nowhere. */
export function routeFor(response: Notifications.NotificationResponse): string | null {
  if (response.actionIdentifier === REVOKE_ACTION) return '/?revoke=1'
  const url = response.notification.request.content.data?.url
  return typeof url === 'string' && url.startsWith('/') ? url : null
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Haptics from docs/design.md: a tick while a hold fills, one confirm when
 * armed, a warning once a trigger nears, a reject and a heavy tap when it
 * trips, a light tap per printed line of a slip and a firmer one for its
 * stamp, two strong taps when a receipt arrives, a reject when refused.
 */
export const haptic = {
  tick: () => Haptics.selectionAsync(),
  armed: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  near: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
  tripped: async () => {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
  },
  line: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  stamp: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
  receipt: async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
    await wait(120)
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
  },
  refused: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
}
