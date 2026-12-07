import { describe, expect, it } from 'vitest'

import { dismissNotice, friendly, notices, showNotice, subscribeNotices } from '../src/tellslip/notice'

describe('notices', () => {
  it('shows, keeps the last three and dismisses on its timer', () => {
    const timers: [() => void, number][] = []
    const later = (f: () => void, ms: number) => timers.push([f, ms])
    let seen = 0
    const off = subscribeNotices(() => seen++)
    const ids = [1, 2, 3, 4].map((n) => showNotice({ title: `n${n}`, tone: 'info' }, 1000 * n, later))
    expect(notices().map((n) => n.title)).toEqual(['n2', 'n3', 'n4'])
    expect(timers.map((t) => t[1])).toEqual([1000, 2000, 3000, 4000])
    expect(seen).toBe(4)
    timers[2][0]()
    expect(notices().map((n) => n.title)).toEqual(['n2', 'n4'])
    expect(seen).toBe(5)
    dismissNotice(ids[2])
    expect(seen).toBe(5)
    off()
    dismissNotice(ids[1])
    expect(seen).toBe(5)
    expect(notices().map((n) => n.id)).toEqual([ids[3]])
    dismissNotice(ids[3])
  })

  it('defaults to four and a half seconds', () => {
    const timers: number[] = []
    const id = showNotice({ title: 't', body: 'b', tone: 'error' }, undefined, (_f, ms) => timers.push(ms))
    expect(timers).toEqual([4500])
    expect(notices()).toEqual([{ id, title: 't', body: 'b', tone: 'error' }])
    dismissNotice(id)
  })
})

describe('friendly', () => {
  it('puts known errors in plain words', () => {
    const desk = 'The practice desk did not answer. Try again in a moment.'
    expect(friendly(new Error('Practice keeper refused'))).toBe(desk)
    expect(friendly(new Error('Something went wrong on our side'))).toBe(desk)
    expect(friendly(new Error('Network request failed'))).toBe(desk)
    expect(friendly(new Error('fetch failed'))).toBe(desk)
    expect(friendly(new Error('Request timed out'))).toBe(desk)
    expect(friendly(new Error('Timeout'))).toBe(desk)
    expect(friendly(new Error('Too many requests'))).toBe('That is the limit for now. Try again in an hour.')
    expect(friendly(new Error('User declined'))).toBe('You declined it in your wallet.')
    expect(friendly(new Error('Request rejected'))).toBe('You declined it in your wallet.')
    expect(friendly('cancelled')).toBe('You declined it in your wallet.')
    expect(friendly(new Error('No practice coin leased'))).toBe('Get a practice coin first.')
  })

  it('passes anything else through', () => {
    expect(friendly(new Error('The practice pool is not ready'))).toBe('The practice pool is not ready')
    expect(friendly(42)).toBe('42')
  })
})
