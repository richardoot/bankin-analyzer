/**
 * Starting with the bank: opening an account here from a bank account.
 *
 * Until this existed, only a CSV import could create an account, so someone
 * who connected their bank first was left with accounts to match and nothing
 * to match them with.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import request from 'supertest'
import type { PrismaService } from '../src/prisma/prisma.service'
import { createE2eApp, e2eIdentity } from './e2e-app'
import type { E2eContext } from './e2e-app'

const owner = e2eIdentity('owner')
const stranger = e2eIdentity('stranger')

describe('Opening an account from a bank account (e2e)', () => {
  let ctx: E2eContext
  let prisma: PrismaService
  let userId: string
  let connectionId: string

  beforeAll(async () => {
    ctx = await createE2eApp([owner, stranger])
    prisma = ctx.prisma
  }, 60000)

  afterAll(async () => {
    await ctx.close()
  })

  beforeEach(async () => {
    await prisma.user.deleteMany()
    const me = await request(ctx.server).get('/users/me').set(ctx.auth(owner))
    userId = (me.body as { id: string }).id
    await request(ctx.server).get('/users/me').set(ctx.auth(stranger))
    connectionId = (
      await prisma.bankConnection.create({
        data: { userId, aspspName: 'Boursorama Banque', aspspCountry: 'FR' },
      })
    ).id
  })

  async function link(
    data: { cashAccountType?: string; accountId?: string } = {}
  ): Promise<string> {
    const created = await prisma.bankAccountLink.create({
      data: {
        connectionId,
        userId,
        externalAccountId: `bank-${Math.random()}`,
        accountName: 'M  BOILLEY R OU MLLE TISS',
        cashAccountType: 'CACC',
        ...data,
      },
    })
    return created.id
  }

  const open = (linkId: string, body: unknown, who = owner) =>
    request(ctx.server)
      .post(`/bank-sync/links/${linkId}/account`)
      .set(ctx.auth(who))
      .send(body as object)

  it('opens the account, links it and reads it', async () => {
    const linkId = await link()

    const response = await open(linkId, { name: '  Courant  ' }).expect(201)

    const account = await prisma.account.findFirstOrThrow({ where: { userId } })
    expect(account).toMatchObject({
      name: 'Courant',
      type: 'STANDARD',
      divisor: 1,
    })
    expect(response.body).toMatchObject({
      account: {
        linkId,
        accountId: account.id,
        accountLabel: 'Courant',
        isIngested: true,
      },
      moved: 0,
    })
  })

  it('halves a joint account and keeps an investment one out of the budget', async () => {
    await open(await link(), { name: 'Joint', type: 'JOINT' }).expect(201)
    await open(await link(), { name: 'PEA', type: 'INVESTMENT' }).expect(201)

    const accounts = await prisma.account.findMany({ orderBy: { name: 'asc' } })
    expect(accounts).toMatchObject([
      { name: 'Joint', divisor: 2, isExcludedFromBudget: false },
      { name: 'PEA', divisor: 1, isExcludedFromBudget: true },
    ])
  })

  it('refuses a card account, and opens nothing', async () => {
    const linkId = await link({ cashAccountType: 'CARD' })
    await open(linkId, { name: 'Carte' }).expect(400)
    expect(await prisma.account.count()).toBe(0)
  })

  it('refuses a name already taken rather than mixing two accounts', async () => {
    await prisma.account.create({ data: { userId, name: 'Courant' } })
    const linkId = await link()

    await open(linkId, { name: 'Courant' }).expect(409)

    expect(
      await prisma.bankAccountLink.findUniqueOrThrow({ where: { id: linkId } })
    ).toMatchObject({ accountId: null, isIngested: false })
  })

  it('refuses a bank account that already has one', async () => {
    const account = await prisma.account.create({
      data: { userId, name: 'Courant' },
    })
    await open(await link({ accountId: account.id }), {
      name: 'Autre',
    }).expect(409)
    expect(await prisma.account.count()).toBe(1)
  })

  it('refuses an empty name, and an unknown kind', async () => {
    const linkId = await link()
    await open(linkId, { name: '   ' }).expect(400)
    await open(linkId, { name: 'Courant', type: 'OTHER' }).expect(400)
    expect(await prisma.account.count()).toBe(0)
  })

  it("does not reach someone else's bank account", async () => {
    await open(await link(), { name: 'Courant' }, stranger).expect(404)
    expect(await prisma.account.count()).toBe(0)
  })

  it('takes along the rows a cleared link had left behind', async () => {
    const wrong = await prisma.account.create({
      data: { userId, name: 'Mauvais compte' },
    })
    const linkId = await link()
    const { externalAccountId } =
      await prisma.bankAccountLink.findUniqueOrThrow({ where: { id: linkId } })
    const run = await prisma.bankSyncRun.create({
      data: {
        userId,
        aspspName: 'Boursorama Banque',
        fetchedAt: new Date(),
      },
    })
    const row = {
      userId,
      date: new Date('2026-08-25'),
      amount: -39.99,
    }
    await prisma.bankStagedTransaction.create({
      data: {
        ...row,
        runId: run.id,
        externalAccountId,
        accountName: 'M BOILLEY',
        externalId: 'ENTRY-1',
        label: 'CARTE FITNESS PARK',
        raw: {},
      },
    })
    await prisma.transaction.create({
      data: {
        ...row,
        accountId: wrong.id,
        hash: 'orphan',
        description: 'CARTE FITNESS PARK',
        type: 'EXPENSE',
        source: 'BANK_API',
      },
    })

    const response = await open(linkId, { name: 'Courant' }).expect(201)

    expect((response.body as { moved: number }).moved).toBe(1)
    const moved = await prisma.transaction.findFirstOrThrow({
      include: { accountRef: true },
    })
    expect(moved.accountRef.name).toBe('Courant')
    expect(moved.externalId).toBe('ENTRY-1')
  })
})
