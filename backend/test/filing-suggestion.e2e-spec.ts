/**
 * The category already given to a merchant, proposed when one more of its
 * operations is filed: the user's own ledger only, never the model.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import type { PrismaService } from '../src/prisma/prisma.service'
import type { FilingSuggestionResponseDto } from '../src/transactions/dto'
import { createE2eApp, e2eIdentity } from './e2e-app'
import type { E2eContext } from './e2e-app'

const owner = e2eIdentity('owner')
const stranger = e2eIdentity('stranger')

describe('Filing suggestion (e2e)', () => {
  let ctx: E2eContext
  let prisma: PrismaService
  let counter = 0

  beforeAll(async () => {
    ctx = await createE2eApp([owner, stranger])
    prisma = ctx.prisma
  }, 60_000)

  afterAll(async () => {
    await ctx.close()
  })

  beforeEach(async () => {
    await prisma.user.deleteMany()
  })

  async function userOf(identity: typeof owner): Promise<string> {
    const me = await request(ctx.server)
      .get('/users/me')
      .set(ctx.auth(identity))
    return (me.body as { id: string }).id
  }

  async function operation(
    userId: string,
    description: string,
    subcategoryKey: string | null,
    amount = -20
  ): Promise<string> {
    const account =
      (await prisma.account.findFirst({ where: { userId } })) ??
      (await prisma.account.create({ data: { userId, name: 'Compte' } }))
    const subcategory = subcategoryKey
      ? await prisma.subcategory.findUniqueOrThrow({
          where: { userId_catalogKey: { userId, catalogKey: subcategoryKey } },
        })
      : null
    counter++
    const row = await prisma.transaction.create({
      data: {
        userId,
        accountId: account.id,
        categoryId: subcategory?.categoryId ?? null,
        subcategoryId: subcategory?.id ?? null,
        hash: `filing-${counter}`,
        date: new Date(Date.UTC(2026, 0, counter % 28 || 1)),
        description,
        amount,
        type: amount < 0 ? 'EXPENSE' : 'INCOME',
      },
    })
    return row.id
  }

  async function suggestionFor(
    id: string,
    identity: typeof owner = owner
  ): Promise<FilingSuggestionResponseDto['suggestion']> {
    const response = await request(ctx.server)
      .get(`/transactions/${id}/filing-suggestion`)
      .set(ctx.auth(identity))
    expect(response.status).toBe(200)
    return (response.body as FilingSuggestionResponseDto).suggestion
  }

  it('proposes the filing one earlier operation of the merchant got', async () => {
    const userId = await userOf(owner)
    await operation(userId, 'CB Fitness Park Merignac', 'leisure.streaming')
    const next = await operation(userId, 'CB Fitness Park Merignac', null)
    const expected = await prisma.subcategory.findUniqueOrThrow({
      where: {
        userId_catalogKey: { userId, catalogKey: 'leisure.streaming' },
      },
    })

    expect(await suggestionFor(next)).toEqual({
      categoryId: expected.categoryId,
      subcategoryId: expected.id,
      matches: 1,
    })
  })

  it('proposes nothing for an unknown merchant, nor from an income', async () => {
    const userId = await userOf(owner)
    await operation(userId, 'CB Picard Bordeaux', 'leisure.streaming')
    const unknown = await operation(userId, 'CB Decathlon Merignac', null)
    const refund = await operation(userId, 'CB Picard Bordeaux', null, 12)

    expect(await suggestionFor(unknown)).toBeNull()
    expect(await suggestionFor(refund)).toBeNull()
  })

  it('stays silent when the merchant was filed as often one way as the other', async () => {
    const userId = await userOf(owner)
    await operation(userId, 'CB Amazon Mktp', 'leisure.streaming')
    await operation(userId, 'CB Amazon Mktp', 'leisure.outings')
    const next = await operation(userId, 'CB Amazon Mktp', null)

    expect(await suggestionFor(next)).toBeNull()
  })

  it('reads neither the ledger nor the operation of someone else', async () => {
    const ownerId = await userOf(owner)
    const strangerId = await userOf(stranger)
    await operation(strangerId, 'CB Picard Bordeaux', 'leisure.streaming')
    const next = await operation(ownerId, 'CB Picard Bordeaux', null)

    expect(await suggestionFor(next)).toBeNull()
    const stolen = await request(ctx.server)
      .get(`/transactions/${next}/filing-suggestion`)
      .set(ctx.auth(stranger))
    expect(stolen.status).toBe(404)
  })
})
