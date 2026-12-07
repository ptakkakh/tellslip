// In-app notices: a short note that slides up over the screen and goes away
// by itself, in place of the system alert box. Errors are put in plain words
// first: a tester should never read a stack trace or "something went wrong".

export type Tone = 'error' | 'info' | 'safe'
export type Notice = { id: number; title: string; body?: string; tone: Tone }

let list: Notice[] = []
let next = 1
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

/** Shows a notice for `ms`; returns its id. */
export function showNotice(n: Omit<Notice, 'id'>, ms = 4500, later: (f: () => void, ms: number) => unknown = setTimeout): number {
  const id = next++
  list = [...list.slice(-2), { id, ...n }]
  emit()
  later(() => dismissNotice(id), ms)
  return id
}

export function dismissNotice(id: number): void {
  const before = list.length
  list = list.filter((n) => n.id !== id)
  if (list.length !== before) emit()
}

export const notices = (): Notice[] => list

export function subscribeNotices(f: () => void): () => void {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}

/** An error in words a tester can act on. */
export function friendly(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/keeper refused|on our side|network request failed|fetch failed|timed? ?out/i.test(m)) return 'The practice desk did not answer. Try again in a moment.'
  if (/too many/i.test(m)) return 'That is the limit for now. Try again in an hour.'
  if (/declin|reject|cancel/i.test(m)) return 'You declined it in your wallet.'
  if (/no practice coin leased/i.test(m)) return 'Get a practice coin first.'
  return m
}
