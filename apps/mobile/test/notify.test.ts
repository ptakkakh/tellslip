// Local notifications and haptics, over stand-ins for the Expo modules.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ARMED_CATEGORY,
  CHANNEL,
  GUARD_ID,
  REVOKE_ACTION,
  answerPrimer,
  haptic,
  notifyArmed,
  notifyHolding,
  notifyReceipt,
  notifySelling,
  primerDue,
  routeFor,
  setUpNotifications,
} from '../src/tellslip/notify'
import { storage } from '../src/tellslip/storage'

const n = vi.hoisted(() => ({
  setNotificationHandler: vi.fn(),
  setNotificationChannelAsync: vi.fn(async () => null),
  setNotificationCategoryAsync: vi.fn(async () => null),
  getPermissionsAsync: vi.fn(async () => ({ granted: false })),
  requestPermissionsAsync: vi.fn(async () => ({ granted: true })),
  scheduleNotificationAsync: vi.fn(async (r: { identifier: string }) => r.identifier),
  dismissNotificationAsync: vi.fn(async () => {}),
  AndroidImportance: { HIGH: 4 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
}))
const h = vi.hoisted(() => ({
  calls: [] as string[],
  notificationAsync: vi.fn(async (t: string) => void h.calls.push(`n:${t}`)),
  impactAsync: vi.fn(async (s: string) => void h.calls.push(`i:${s}`)),
  selectionAsync: vi.fn(async () => void h.calls.push('s')),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
}))
vi.mock('expo-notifications', () => n)
vi.mock('expo-haptics', () => h)

beforeEach(() => {
  storage.clearAll()
  vi.clearAllMocks()
  h.calls = []
})
afterEach(() => vi.useRealTimers())

const shown = () => n.scheduleNotificationAsync.mock.calls.map((c) => c[0] as { identifier: string; content: { body: string } })

describe('setUpNotifications', () => {
  it('makes a public channel, the "Revoke all" action, and no banner in the app', async () => {
    await setUpNotifications()
    expect(CHANNEL).toBe('guards')
    expect(n.setNotificationChannelAsync).toHaveBeenCalledWith('guards', {
      name: 'Guards and receipts',
      importance: 4,
      lockscreenVisibility: 1,
      vibrationPattern: [0, 120, 80, 120],
      lightColor: '#FFB38A',
    })
    expect(n.setNotificationCategoryAsync).toHaveBeenCalledWith('armed', [
      { identifier: 'revoke', buttonTitle: 'Revoke all', options: { opensAppToForeground: true } },
    ])
    const handler = n.setNotificationHandler.mock.calls[0][0] as { handleNotification: () => Promise<unknown> }
    expect(await handler.handleNotification()).toEqual({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false })
  })
})

describe('the primer', () => {
  it('is due once, and only while notifications are not allowed', async () => {
    expect(await primerDue()).toBe(true)
    n.getPermissionsAsync.mockResolvedValueOnce({ granted: true })
    expect(await primerDue()).toBe(false)
    expect(await answerPrimer(false)).toBe(false)
    expect(n.requestPermissionsAsync).not.toHaveBeenCalled()
    expect(await primerDue()).toBe(false)
    expect(n.getPermissionsAsync).toHaveBeenCalledTimes(2)
  })

  it('asks the system only after a yes, and reports its answer', async () => {
    expect(await answerPrimer(true)).toBe(true)
    n.requestPermissionsAsync.mockResolvedValueOnce({ granted: false })
    expect(await answerPrimer(true)).toBe(false)
    expect(n.requestPermissionsAsync).toHaveBeenCalledTimes(2)
    expect(storage.getBoolean('primer-shown')).toBe(true)
  })
})

describe('the guard notification', () => {
  it('stays in place and changes as the guard moves', async () => {
    expect(await notifyArmed('100,000 PRAC')).toBe(GUARD_ID)
    await notifyHolding('100,000 PRAC', 12)
    await notifyHolding('100,000 PRAC', 0)
    await notifySelling('100,000 PRAC')
    const common = { identifier: 'guard', trigger: { channelId: 'guards' } }
    expect(shown()).toEqual([
      {
        ...common,
        content: {
          color: '#FFB38A',
          title: 'Guard armed',
          body: '100,000 PRAC. Sells only after the wallets you watch start dumping, and pays only you.',
          sticky: true,
          categoryIdentifier: ARMED_CATEGORY,
        },
      },
      {
        ...common,
        content: {
          color: '#FFB38A',
          title: 'The wallets you watch are selling',
          body: 'Your guard sells 100,000 PRAC once the hold ends, in 12 s.',
          sticky: true,
          categoryIdentifier: ARMED_CATEGORY,
        },
      },
      {
        ...common,
        content: {
          color: '#FFB38A',
          title: 'The wallets you watch are selling',
          body: 'The hold is over. Your guard sells 100,000 PRAC next.',
          sticky: true,
          categoryIdentifier: ARMED_CATEGORY,
        },
      },
      { ...common, content: { color: '#FFB38A', title: 'Selling', body: 'Your guard is selling 100,000 PRAC, at no less than the floor.', sticky: true } },
    ])
  })

  it('gives way to the receipt, which opens in the app', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    const id = await notifyReceipt({ proceeds: '0.0936 practice SOL', amount: '100,000 PRAC', seconds: '19', url: '/receipt?x=1' })
    expect(n.dismissNotificationAsync).toHaveBeenCalledWith('guard')
    expect(id).toBe('receipt-1000')
    expect(shown()[0]).toEqual({
      identifier: 'receipt-1000',
      content: {
        color: '#FFB38A',
        title: 'You are out',
        body: '0.0936 practice SOL for 100,000 PRAC. 19 s from the trigger to the sale.',
        data: { url: '/receipt?x=1' },
      },
      trigger: { channelId: 'guards' },
    })
    await notifyReceipt({ proceeds: '1 SOL', amount: '5 X', seconds: '', url: '/receipt' })
    expect(shown()[1].content.body).toBe('1 SOL for 5 X.')
  })
})

describe('routeFor', () => {
  const response = (actionIdentifier: string, data?: Record<string, unknown>) =>
    ({ actionIdentifier, notification: { request: { content: { data } } } }) as never

  it('opens "Revoke all" for the action, a receipt for a tap, and nothing else', () => {
    expect(REVOKE_ACTION).toBe('revoke')
    expect(routeFor(response('revoke', { url: '/receipt' }))).toBe('/?revoke=1')
    expect(routeFor(response('expo.modules.notifications.actions.DEFAULT', { url: '/receipt?a=1' }))).toBe('/receipt?a=1')
    expect(routeFor(response('expo.modules.notifications.actions.DEFAULT', { url: 'https://example.com' }))).toBeNull()
    expect(routeFor(response('expo.modules.notifications.actions.DEFAULT', { url: 7 }))).toBeNull()
    expect(routeFor(response('expo.modules.notifications.actions.DEFAULT'))).toBeNull()
  })
})

describe('haptic', () => {
  it('confirms an arm, taps twice for a receipt, and rejects a refusal', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    await haptic.armed()
    const p = haptic.receipt()
    await vi.advanceTimersByTimeAsync(119)
    expect(h.calls).toEqual(['n:success', 'i:heavy'])
    await vi.advanceTimersByTimeAsync(1)
    await p
    await haptic.refused()
    expect(h.calls).toEqual(['n:success', 'i:heavy', 'i:heavy', 'n:error'])
  })

  it('ticks a hold, warns near a trigger, and marks a trip, a printed line and a stamp', async () => {
    await haptic.tick()
    await haptic.near()
    await haptic.tripped()
    await haptic.line()
    await haptic.stamp()
    expect(h.calls).toEqual(['s', 'n:warning', 'n:error', 'i:heavy', 'i:light', 'i:medium'])
  })
})
