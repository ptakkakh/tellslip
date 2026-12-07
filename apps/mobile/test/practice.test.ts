// Practice on devnet: the session key, the Worker calls, arming and following
// the guard to the receipt, over an in-memory devnet.
import { type Address, createKeyPairSignerFromPrivateKeyBytes, generateKeyPairSigner, getBase64Decoder } from '@solana/kit'
import { STATUS_ARMED, STATUS_TRIPPED, TOKEN_PROGRAM, amountOut, findConfigPda, findGuardPda, getGuardEncoder } from '@tellslip/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  worker: vi.fn(),
  sendLocal: vi.fn(async () => 'armSig'),
  sendWithWallet: vi.fn(async () => 'walletSig'),
  armInstruction: vi.fn(async (a: unknown) => ({ arm: a })),
  readPool: vi.fn(),
  rpc: null as unknown,
}))
vi.mock('../src/tellslip/worker', () => ({ worker: mocks.worker }))
vi.mock('../src/tellslip/send', () => ({ sendLocal: mocks.sendLocal, sendWithWallet: mocks.sendWithWallet }))
vi.mock('../src/tellslip/rpc', () => ({ rpcFor: (c: string) => (expect(c).toBe('devnet'), mocks.rpc) }))
vi.mock('@tellslip/sdk', async (orig) => ({
  ...(await orig<typeof import('@tellslip/sdk')>()),
  armInstruction: mocks.armInstruction,
  getWatchDecoder: () => ({ decode: (d: Uint8Array) => ({ watchBytes: [...d] }) }),
  getConfigDecoder: () => ({ decode: (d: Uint8Array) => ({ holdSlots: d[0] }) }),
  readPool: mocks.readPool,
}))

import { POLL_MS, SLOT_MS, arm, dump, follow, holdLeft, lease, oneShot, ownerOf, practiceMints, practiceQuotes, sendAs, sessionKey, type Lease } from '../src/tellslip/practice'
import { storage } from '../src/tellslip/storage'

const addr = async () => (await generateKeyPairSigner()).address
const token = (amount: bigint) => {
  const d = new Uint8Array(165)
  new DataView(d.buffer).setBigUint64(64, amount, true)
  return d
}

/** Devnet accounts by address; a function is read on every call. */
let accounts: Map<string, Uint8Array | null | (() => Uint8Array | null)>
let sigs: { signature: string; blockTime: bigint | null; slot: bigint }[]
let statusSlot: bigint | null
let blockTime: (slot: bigint) => Promise<bigint>
let asked: { method: string; args: unknown[] }[]
let slots: bigint[]

beforeEach(() => {
  accounts = new Map()
  sigs = []
  statusSlot = 55n
  blockTime = async () => 1_000n
  asked = []
  slots = []
  const call = (method: string, args: unknown[], f: () => unknown) => (asked.push({ method, args }), { send: async () => f() })
  mocks.rpc = {
    getAccountInfo: (a: string, o: unknown) =>
      call('getAccountInfo', [a, o], () => {
        const v = accounts.get(a)
        const d = typeof v === 'function' ? v() : v
        return { value: d ? { data: [getBase64Decoder().decode(d), 'base64'] } : null }
      }),
    getSignaturesForAddress: (a: string, o: unknown) => call('getSignaturesForAddress', [a, o], () => sigs),
    getSignatureStatuses: (s: unknown, o: unknown) => call('getSignatureStatuses', [s, o], () => ({ value: [statusSlot === null ? null : { slot: statusSlot }] })),
    getBlockTime: (s: bigint) => call('getBlockTime', [s], () => blockTime(s)),
    getSlot: (o: unknown) => call('getSlot', [o], () => slots.shift()),
  }
  mocks.worker.mockReset()
  mocks.armInstruction.mockClear()
  mocks.sendLocal.mockClear()
  mocks.sendWithWallet.mockClear()
  mocks.readPool.mockReset()
  storage.clearAll()
})
afterEach(() => vi.useRealTimers())

describe('holdLeft', () => {
  it('turns the slots left into whole seconds, never below zero', () => {
    expect(SLOT_MS).toBe(400)
    expect(holdLeft(100n, 50, 100n)).toBe(20)
    expect(holdLeft(100n, 50, 149n)).toBe(1)
    expect(holdLeft(100n, 50, 147n)).toBe(2)
    expect(holdLeft(100n, 50, 150n)).toBe(0)
    expect(holdLeft(100n, 50, 300n)).toBe(0)
  })
})

describe('sessionKey', () => {
  it('makes a seed once and signs with it every time', async () => {
    const a = await sessionKey()
    const seed = storage.getString('practice-seed')!
    expect(seed).toMatch(/^[0-9a-f]{64}$/)
    expect((await sessionKey()).address).toBe(a.address)
    const bytes = Uint8Array.from(seed.match(/../g)!.map((h) => parseInt(h, 16)))
    expect((await createKeyPairSignerFromPrivateKeyBytes(bytes)).address).toBe(a.address)
  })

  it('reads a stored seed', async () => {
    storage.set('practice-seed', '01'.repeat(32))
    const expected = await createKeyPairSignerFromPrivateKeyBytes(new Uint8Array(32).fill(1))
    expect((await sessionKey()).address).toBe(expected.address)
  })
})

describe('the Worker calls', () => {
  it('leases a coin for the owner and remembers each practice mint once', async () => {
    expect(practiceMints()).toEqual([])
    expect(practiceQuotes()).toEqual([])
    mocks.worker.mockResolvedValue({ mint: 'm', quoteMint: 'q' })
    expect(await lease('owner' as Address)).toEqual({ mint: 'm', quoteMint: 'q' })
    expect(mocks.worker).toHaveBeenCalledWith('/v1/practice/lease', { body: { owner: 'owner' } })
    expect(practiceMints()).toEqual(['m'])
    await lease('owner' as Address)
    mocks.worker.mockResolvedValue({ mint: 'n', quoteMint: 'q' })
    await lease('owner' as Address)
    expect(practiceMints()).toEqual(['m', 'n'])
    expect(JSON.parse(storage.getString('practice-mints')!)).toEqual(['m', 'n'])
    expect(practiceQuotes()).toEqual(['q'])
    mocks.worker.mockResolvedValue({ mint: 'n', quoteMint: 'r' })
    await lease('owner' as Address)
    expect(JSON.parse(storage.getString('practice-quotes')!)).toEqual(['q', 'r'])
  })

  it('asks for the first part of the dump by default, and the rest when told', async () => {
    mocks.worker.mockResolvedValue({ signatures: ['a', 'b'] })
    expect(await dump()).toEqual(['a', 'b'])
    expect(mocks.worker).toHaveBeenLastCalledWith('/v1/practice/dump', { method: 'POST', body: { stage: 'start' } })
    await dump('rest')
    expect(mocks.worker).toHaveBeenLastCalledWith('/v1/practice/dump', { method: 'POST', body: { stage: 'rest' } })
  })
})

async function newLease(): Promise<Lease> {
  const [mint, quoteMint, pool, watch, lpMint, ownerTokenAccount, ownerQuoteAccount, w] = await Promise.all(Array.from({ length: 8 }, addr))
  return { mint, quoteMint, pool, watch, lpMint, ownerTokenAccount, ownerQuoteAccount, amount: '1000', watched: [{ account: w, class: 0 }] }
}

describe('arm', () => {
  it('arms the leased amount against the watch and sends it with the session key', async () => {
    const owner = await generateKeyPairSigner()
    const l = await newLease()
    accounts.set(l.watch, new Uint8Array([9, 8]))
    expect(await arm(owner, l, sendAs(owner))).toBe('armSig')
    expect(mocks.armInstruction).toHaveBeenCalledWith({
      owner,
      watchAddress: l.watch,
      watch: { watchBytes: [9, 8] },
      lpMint: l.lpMint,
      ownerTokenAccount: l.ownerTokenAccount,
      amount: 1000n,
      watched: l.watched,
      tokenProgram: TOKEN_PROGRAM,
      quoteTokenProgram: TOKEN_PROGRAM,
    })
    expect(mocks.sendLocal).toHaveBeenCalledWith(mocks.rpc, owner, [{ arm: expect.anything() }])
    expect(asked[0]).toEqual({ method: 'getAccountInfo', args: [l.watch, { encoding: 'base64', commitment: 'confirmed' }] })
  })

  it('refuses before the pool is ready', async () => {
    const send = vi.fn()
    await expect(arm(await generateKeyPairSigner(), await newLease(), send)).rejects.toThrow('The practice pool is not ready')
    expect(send).not.toHaveBeenCalled()
  })
})

describe('oneShot', () => {
  it('prices one sale by every insider against the pool, early buyers and missing accounts left out', async () => {
    const l = await newLease()
    const [baseVault, quoteVault, insiderA, insiderB, gone, early] = await Promise.all([addr(), addr(), addr(), addr(), addr(), addr()])
    l.watched = [
      { account: insiderA, class: 0 },
      { account: insiderB, class: 0 },
      { account: gone, class: 0 },
      { account: early, class: 1 },
    ]
    accounts.set(l.pool, new Uint8Array([1]))
    accounts.set(baseVault, token(100_000n))
    accounts.set(quoteVault, token(9_000n))
    accounts.set(insiderA, token(6_000n))
    accounts.set(insiderB, token(4_000n))
    accounts.set(early, token(90_000n))
    mocks.readPool.mockReturnValue({ a: { mint: l.quoteMint, vault: quoteVault, adjust: 0n }, b: { mint: l.mint, vault: baseVault, adjust: 0n } })
    // (100k / 110k)² of the price is left
    expect(await oneShot(l)).toBe(8_264n)
    expect(asked.filter((a) => a.method === 'getAccountInfo').every((a) => (a.args[1] as { commitment: string }).commitment === 'confirmed')).toBe(true)
  })

  it('is null without a pool to read', async () => {
    expect(await oneShot(await newLease())).toBeNull()
  })
})

describe('ownerOf', () => {
  it('signs with the connected wallet and sends through devnet', async () => {
    const address = await addr()
    const sign = vi.fn()
    const o = await ownerOf({ address, sign })
    expect(o.wallet).toBe(true)
    expect(o.signer.address).toBe(address)
    expect(storage.getString('practice-seed')).toBeUndefined()
    const ix = { programAddress: address, accounts: [], data: new Uint8Array() }
    expect(await o.send([ix])).toBe('walletSig')
    expect(mocks.sendWithWallet).toHaveBeenCalledWith(mocks.rpc, o.signer, [ix], sign)
    expect(mocks.sendLocal).not.toHaveBeenCalled()
  })

  it('falls back to the session key without a wallet', async () => {
    const o = await ownerOf()
    expect(o.wallet).toBe(false)
    expect(o.signer.address).toBe((await sessionKey()).address)
    expect(await o.send([])).toBe('armSig')
    expect(mocks.sendLocal).toHaveBeenCalledWith(mocks.rpc, o.signer, [])
    expect(mocks.sendWithWallet).not.toHaveBeenCalled()
  })
})

describe('follow', () => {
  const guardBytes = (status: number, conditionSince = 0n) =>
    new Uint8Array(
      getGuardEncoder().encode({
        owner: TOKEN_PROGRAM,
        mint: TOKEN_PROGRAM,
        pool: TOKEN_PROGRAM,
        ownerTokenAccount: TOKEN_PROGRAM,
        ownerQuoteAccount: TOKEN_PROGRAM,
        amount: 1n,
        quoteValue: 1n,
        quoteIndex: 0,
        armedSlot: 1n,
        expiresAt: 1n,
        lpBaseline: 0n,
        status,
        conditionSince,
        trippedSlot: 0n,
        watched: [],
        bump: 255,
      }),
    )

  /** The guard reads armed, then tripped, then is closed by the sale. */
  async function scene(l: Lease, owner: Address, states: (number | [number, bigint])[]) {
    const [guard] = await findGuardPda({ owner, mint: l.mint })
    const queue = [...states]
    accounts.set(guard, () => {
      const s = queue.shift()
      return s === undefined ? null : typeof s === 'number' ? guardBytes(s) : guardBytes(...s)
    })
    return guard
  }

  /** Runs fake time forward until `p` settles. Hashing for the guard PDA is
   * real async work, so real turns of the event loop go in between. */
  async function run<T>(p: Promise<T>) {
    let done = false
    const out = p.then(
      (v) => ((done = true), { v }),
      (e: Error) => ((done = true), { e }),
    )
    while (!done) {
      await new Promise((r) => setImmediate(r))
      await vi.advanceTimersByTimeAsync(100)
    }
    return out
  }

  it('reports each phase once and writes the receipt from the chain', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    const owner = await addr()
    const l = await newLease()
    await scene(l, owner, [STATUS_ARMED, STATUS_ARMED, STATUS_TRIPPED, STATUS_TRIPPED])
    let quote = 100n
    accounts.set(l.ownerQuoteAccount, () => token(quote))
    const [baseVault, quoteVault] = await Promise.all([addr(), addr()])
    accounts.set(l.pool, new Uint8Array([1]))
    accounts.set(baseVault, token(50_000n))
    accounts.set(quoteVault, token(9_000n))
    mocks.readPool.mockReturnValue({ a: { mint: l.mint, vault: baseVault, adjust: 0n }, b: { mint: l.quoteMint, vault: quoteVault, adjust: 0n } })
    mocks.worker.mockRejectedValue(new Error('gone'))
    sigs = [{ signature: 'saleSig', blockTime: 1_012n, slot: 70n }]
    const phases: string[] = []
    const p = follow(owner, l, ['d1', 'd2'], (ph) => {
      phases.push(ph)
      if (ph === 'tripped') quote = 600n
    })
    const r = await run(p)
    expect(r).toEqual({
      v: { mint: l.mint, amount: 1000n, proceeds: 500n, ifHeld: amountOut(50_000n, 9_000n, 1000n), saleSignature: 'saleSig', seconds: 12, cluster: 'devnet' },
    })
    expect(phases).toEqual(['tripped', 'sold'])
    expect(mocks.worker).toHaveBeenCalledWith('/v1/practice/dump', { method: 'POST', body: { stage: 'rest' } })
    expect(asked.find((a) => a.method === 'getSignatureStatuses')!.args).toEqual([['d2'], { searchTransactionHistory: true }])
    expect(asked.filter((a) => a.method === 'getBlockTime').map((a) => a.args)).toEqual([[55n]])
    expect(asked.find((a) => a.method === 'getSignaturesForAddress')!.args).toEqual([l.ownerQuoteAccount, { limit: 1, commitment: 'confirmed' }])
    expect(asked.filter((a) => a.method === 'getAccountInfo').every((a) => (a.args[1] as { commitment: string }).commitment === 'confirmed')).toBe(true)
  })

  it('counts down the hold from the slot the condition started, and notices when it stops', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    const owner = await addr()
    const l = await newLease()
    const [config] = await findConfigPda()
    accounts.set(config, new Uint8Array([50]))
    await scene(l, owner, [STATUS_ARMED, [STATUS_ARMED, 100n], [STATUS_ARMED, 100n], STATUS_ARMED, [STATUS_ARMED, 200n], STATUS_TRIPPED])
    slots = [110n, 130n, 249n]
    mocks.worker.mockResolvedValue({ signatures: [] })
    const phases: [string, number | undefined][] = []
    await run(follow(owner, l, [], (p, left) => phases.push([p, left])))
    expect(phases).toEqual([
      ['holding', 16],
      ['holding', 8],
      ['armed', undefined],
      ['holding', 1],
      ['tripped', undefined],
      ['sold', undefined],
    ])
    // The config is read once; the slot at every read while holding.
    expect(asked.filter((a) => a.method === 'getAccountInfo' && a.args[0] === config)).toHaveLength(1)
    expect(asked.filter((a) => a.method === 'getSlot').map((a) => a.args)).toEqual([[{ commitment: 'confirmed' }], [{ commitment: 'confirmed' }], [{ commitment: 'confirmed' }]])
  })

  it('stops when there is no config to read the hold from', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    const owner = await addr()
    const l = await newLease()
    await scene(l, owner, [[STATUS_ARMED, 100n]])
    expect(await run(follow(owner, l, [], () => {}))).toEqual({ e: new Error('No Tellslip config on devnet') })
  })

  it('reads the pool with the quote on either side', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    const owner = await addr()
    const l = await newLease()
    await scene(l, owner, [])
    const [baseVault, quoteVault] = await Promise.all([addr(), addr()])
    accounts.set(l.pool, new Uint8Array([1]))
    accounts.set(baseVault, token(40_000n))
    accounts.set(quoteVault, token(7_000n))
    mocks.readPool.mockReturnValue({ a: { mint: l.quoteMint, vault: quoteVault, adjust: 0n }, b: { mint: l.mint, vault: baseVault, adjust: 0n } })
    mocks.worker.mockResolvedValue({ signatures: [] })
    const r = await run(follow(owner, l, [], () => {}))
    expect(r).toMatchObject({ v: { ifHeld: amountOut(40_000n, 7_000n, 1000n), proceeds: 0n, saleSignature: null, seconds: null } })
  })

  it('counts missing vaults and accounts as empty', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    const owner = await addr()
    const l = await newLease()
    await scene(l, owner, [])
    accounts.set(l.pool, new Uint8Array([1]))
    mocks.readPool.mockReturnValue({ a: { mint: l.mint, vault: await addr(), adjust: 0n }, b: { mint: l.quoteMint, vault: await addr(), adjust: 0n } })
    mocks.worker.mockResolvedValue({ signatures: [] })
    expect(await run(follow(owner, l, ['d'], () => {}))).toMatchObject({ v: { ifHeld: 0n, proceeds: 0n } })
  })

  it('leaves the time out when it cannot be measured', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    const owner = await addr()
    const l = await newLease()
    mocks.worker.mockResolvedValue({ signatures: [] })

    await scene(l, owner, [])
    sigs = [{ signature: 's', blockTime: null, slot: 70n }]
    blockTime = async (slot) => {
      if (slot === 70n) throw new Error('no block')
      return 1_000n
    }
    expect(await run(follow(owner, l, ['d'], () => {}))).toMatchObject({ v: { seconds: null, saleSignature: 's', ifHeld: 0n } })

    // Without the sale's block time, the time of its slot.
    await scene(l, owner, [])
    asked = []
    blockTime = async (slot) => (slot === 70n ? 1_020n : 1_000n)
    expect(await run(follow(owner, l, ['d'], () => {}))).toMatchObject({ v: { seconds: 20 } })
    expect(asked.filter((a) => a.method === 'getBlockTime').map((a) => a.args)).toEqual([[70n], [55n]])

    await scene(l, owner, [])
    sigs = [{ signature: 's', blockTime: 1_010n, slot: 70n }]
    statusSlot = null
    expect(await run(follow(owner, l, ['d'], () => {}))).toMatchObject({ v: { seconds: null } })

    await scene(l, owner, [])
    statusSlot = 9n
    blockTime = async () => {
      throw new Error('no block')
    }
    expect(await run(follow(owner, l, ['d'], () => {}))).toMatchObject({ v: { seconds: null } })

    await scene(l, owner, [])
    blockTime = async () => 1_004n
    expect(await run(follow(owner, l, ['d'], () => {}))).toMatchObject({ v: { seconds: 6 } })
  })

  it('polls every two seconds and gives up when no sale comes in time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    const owner = await addr()
    const l = await newLease()
    const guard = await scene(l, owner, [])
    accounts.set(guard, guardBytes(STATUS_ARMED))
    const phases: string[] = []
    expect(POLL_MS).toBe(2_000)
    const r = await run(follow(owner, l, [], (p) => phases.push(p), 6_000))
    expect(r).toEqual({ e: new Error('No sale in time') })
    expect(phases).toEqual([])
    expect(asked.filter((a) => a.method === 'getAccountInfo' && a.args[0] === guard)).toHaveLength(3)
    expect(mocks.worker).not.toHaveBeenCalled()
  })

  it('waits three minutes by default', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    const owner = await addr()
    const l = await newLease()
    const guard = await scene(l, owner, [])
    accounts.set(guard, guardBytes(STATUS_ARMED))
    const r = await run(follow(owner, l, [], () => {}))
    expect(r).toEqual({ e: new Error('No sale in time') })
    expect(asked.filter((a) => a.args[0] === guard)).toHaveLength(90)
  })
})
