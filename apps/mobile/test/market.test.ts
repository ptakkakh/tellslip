// The devnet market and the guard sheet: the Worker calls, buying in the pool
// and arming what the sheet lists, over an in-memory devnet.
import { type Address, generateKeyPairSigner, getBase64Decoder } from '@solana/kit'
import { RAYDIUM_CPMM, TOKEN_PROGRAM, amountOut, ata } from '@tellslip/sdk'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  worker: vi.fn(),
  armInstruction: vi.fn(async (a: unknown) => ({ arm: a })),
  cpmmSwapInstruction: vi.fn(async (a: unknown) => ({ swap: a })),
  readPool: vi.fn(),
  rpc: null as unknown,
}))
vi.mock('../src/tellslip/worker', () => ({ worker: mocks.worker }))
vi.mock('../src/tellslip/rpc', () => ({ rpcFor: (c: string) => (expect(c).toBe('devnet'), mocks.rpc) }))
vi.mock('@tellslip/sdk', async (orig) => ({
  ...(await orig<typeof import('@tellslip/sdk')>()),
  armInstruction: mocks.armInstruction,
  cpmmSwapInstruction: mocks.cpmmSwapInstruction,
  getWatchDecoder: () => ({ decode: (d: Uint8Array) => ({ watchBytes: [...d] }) }),
  readPool: mocks.readPool,
}))

import { SLIPPAGE_BPS, arm, buy, faucet, isQuote, marketCoins, nameOf, price, sheetFor, type Sheet } from '../src/tellslip/market'
import type { Owner } from '../src/tellslip/owner'
import { storage } from '../src/tellslip/storage'

const addr = async () => (await generateKeyPairSigner()).address
const token = (amount: bigint) => {
  const d = new Uint8Array(165)
  new DataView(d.buffer).setBigUint64(64, amount, true)
  return d
}

let accounts: Map<string, Uint8Array>
let ME: Address, MINT: Address, QUOTE: Address, POOL: Address, BV: Address, QV: Address
let owner: Owner
const send = vi.fn(async (_ixs: unknown[]) => 'sig')

beforeAll(async () => {
  ;[MINT, QUOTE, POOL, BV, QV] = await Promise.all(Array.from({ length: 5 }, addr))
  const k = await generateKeyPairSigner()
  ME = k.address
  owner = { signer: k, send, wallet: false }
})

beforeEach(() => {
  accounts = new Map()
  storage.clearAll()
  send.mockClear()
  mocks.worker.mockReset()
  mocks.armInstruction.mockClear()
  mocks.cpmmSwapInstruction.mockClear()
  mocks.readPool.mockReset()
  mocks.rpc = {
    getAccountInfo: (a: string) => ({
      send: async () => {
        const d = accounts.get(a)
        return { value: d ? { data: [getBase64Decoder().decode(d), 'base64'] } : null }
      },
    }),
  }
})

describe('the market list and faucet', () => {
  it('remembers each coin name and the quote mint', async () => {
    expect(nameOf(MINT)).toBeNull()
    expect(isQuote(QUOTE)).toBe(false)
    const coin = { symbol: 'FERN', mint: MINT, pool: POOL, quoteMint: QUOTE, base: '100000000000000', quote: '100000000000' }
    mocks.worker.mockResolvedValue({ coins: [coin] })
    expect(await marketCoins()).toEqual([coin])
    expect(mocks.worker).toHaveBeenCalledWith('/v1/market/coins')
    expect(nameOf(MINT)).toBe('FERN')
    expect(isQuote(QUOTE)).toBe(true)
    // A second listing adds to what is known.
    mocks.worker.mockResolvedValue({ coins: [{ ...coin, mint: POOL, symbol: 'KILN' }] })
    await marketCoins()
    expect([nameOf(MINT), nameOf(POOL)]).toEqual(['FERN', 'KILN'])
    expect(JSON.parse(storage.getString('quote-mints')!)).toEqual([QUOTE])
  })

  it('counts the quote of the practice it replaced', () => {
    storage.set('practice-quotes', JSON.stringify([QUOTE]))
    expect(isQuote(QUOTE)).toBe(true)
  })

  it('prices a whole token in quote', () => {
    expect(price({ base: '100000000000000', quote: '100000000000' })).toBeCloseTo(0.000001)
    expect(price({ base: '0', quote: '5' })).toBe(0)
  })

  it('takes from the faucet and knows the quote it gave', async () => {
    mocks.worker.mockResolvedValue({ quoteMint: QUOTE, amount: '3000000000', signature: 's' })
    expect(await faucet(ME)).toMatchObject({ amount: '3000000000' })
    expect(mocks.worker).toHaveBeenCalledWith('/v1/market/faucet', { body: { owner: ME } })
    expect(isQuote(QUOTE)).toBe(true)
  })

  it('asks for the sheet of a mint for an owner', async () => {
    mocks.worker.mockResolvedValue({ refused: 'no' })
    expect(await sheetFor(MINT, ME)).toEqual({ refused: 'no' })
    expect(mocks.worker).toHaveBeenCalledWith('/v1/sheet', { body: { mint: MINT, owner: ME } })
  })
})

describe('buy', () => {
  const pool = (quoteIsA: boolean) => {
    const base = { mint: MINT, vault: BV, tokenProgram: TOKEN_PROGRAM, adjust: 0n }
    const quote = { mint: QUOTE, vault: QV, tokenProgram: TOKEN_PROGRAM, adjust: 0n }
    return quoteIsA ? { a: quote, b: base } : { a: base, b: quote }
  }

  it.each([false, true])('swaps quote for the coin with a 2%% floor, quote on side a: %s', async (quoteIsA) => {
    accounts.set(POOL, new Uint8Array([1]))
    accounts.set(BV, token(1_000_000n))
    accounts.set(QV, token(1_000n))
    const p = pool(quoteIsA)
    mocks.readPool.mockReturnValue(p)
    const out = await buy(owner, { mint: MINT, pool: POOL, quoteMint: QUOTE }, 100n)
    const expected = amountOut(1_000n, 1_000_000n, 99n)
    expect(out).toEqual({ signature: 'sig', expected })
    expect(mocks.cpmmSwapInstruction).toHaveBeenCalledWith({
      program: RAYDIUM_CPMM.devnet,
      owner: ME,
      poolAddress: POOL,
      pool: p,
      inMint: QUOTE,
      inAccount: await ata(ME, QUOTE),
      outAccount: await ata(ME, MINT),
      amountIn: 100n,
      minOut: (expected * (10_000n - SLIPPAGE_BPS)) / 10_000n,
    })
    const [create, swap] = send.mock.calls[0][0] as [{ data: Uint8Array }, unknown]
    expect(create.data).toEqual(Uint8Array.of(1))
    expect(swap).toHaveProperty('swap')
  })

  it('refuses without a pool, and reads missing vaults as empty', async () => {
    await expect(buy(owner, { mint: MINT, pool: POOL, quoteMint: QUOTE }, 1n)).rejects.toThrow(/pool/)
    accounts.set(POOL, new Uint8Array([1]))
    mocks.readPool.mockReturnValue(pool(false))
    expect((await buy(owner, { mint: MINT, pool: POOL, quoteMint: QUOTE }, 1n)).expected).toBe(0n)
  })
})

describe('arm', () => {
  let sheet: Sheet
  beforeAll(async () => {
    const [watch, lpMint, w1, w2, o1] = await Promise.all(Array.from({ length: 5 }, addr))
    sheet = {
      cluster: 'devnet', mint: MINT, pool: POOL, dexProgram: RAYDIUM_CPMM.devnet, watch, lpMint, quoteMint: QUOTE,
      tokenProgram: TOKEN_PROGRAM, quoteTokenProgram: TOKEN_PROGRAM, ownerTokenAccount: await ata(ME, MINT), ownerQuoteAccount: await ata(ME, QUOTE),
      maxAmount: '500', reserves: { base: '1', quote: '1' }, createdAt: 1,
      watched: [
        { account: w1, owner: o1, class: 0, source: 'creator', balance: '9' },
        { account: w2, owner: o1, class: 1, source: 'early_buyer', balance: '3', firstBuySecs: 8 },
      ],
    }
  })

  it('makes the quote account, then arms the amount against the watch with the sheet accounts', async () => {
    accounts.set(sheet.watch, new Uint8Array([7]))
    expect(await arm(owner, sheet, 400n)).toBe('sig')
    expect(mocks.armInstruction).toHaveBeenCalledWith({
      owner: owner.signer,
      watchAddress: sheet.watch,
      watch: { watchBytes: [7] },
      lpMint: sheet.lpMint,
      ownerTokenAccount: sheet.ownerTokenAccount,
      amount: 400n,
      watched: [
        { account: sheet.watched[0].account, class: 0 },
        { account: sheet.watched[1].account, class: 1 },
      ],
      tokenProgram: TOKEN_PROGRAM,
      quoteTokenProgram: TOKEN_PROGRAM,
    })
    const [create] = send.mock.calls[0][0] as [{ accounts: { address: string }[] }]
    expect(create.accounts[1].address).toBe(sheet.ownerQuoteAccount)
  })

  it('refuses before the watch exists', async () => {
    await expect(arm(owner, sheet, 1n)).rejects.toThrow(/not ready/)
  })
})
