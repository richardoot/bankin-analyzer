import { describe, it, expect, beforeEach, vi } from 'vitest'
import { Test } from '@nestjs/testing'
import type { TestingModule } from '@nestjs/testing'
import { BadRequestException, NotFoundException } from '@nestjs/common'
import { TransactionsService } from './transactions.service'
import { PrismaService } from '../prisma/prisma.service'
import { CategoriesService } from '../categories/categories.service'
import { SubcategoriesService } from '../subcategories/subcategories.service'
import { AccountsService } from '../accounts/accounts.service'
import { AiSuggestionsService } from '../ai-suggestions/ai-suggestions.service'
import { TransactionType } from '../generated/prisma'
import { Decimal } from 'decimal.js'

interface FindManyArgs {
  where?: { hash?: { in?: string[] }; userId?: string }
}

const mockUserId = '550e8400-e29b-41d4-a716-446655440001'

const mockCategory = {
  id: '550e8400-e29b-41d4-a716-446655440010',
  userId: mockUserId,
  name: 'Alimentation',
  type: TransactionType.EXPENSE,
  createdAt: new Date('2024-01-15T10:30:00.000Z'),
}

const mockTransaction = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  userId: mockUserId,
  accountId: 'acc-1',
  categoryId: mockCategory.id,
  subcategoryId: null,
  hash: 'abc123hash',
  date: new Date('2024-01-15T10:30:00.000Z'),
  description: 'Restaurant',
  amount: new Decimal(-45.5),
  type: TransactionType.EXPENSE,
  subcategory: 'Restaurant - Autres',
  note: null,
  isPointed: false,
  amortizationMonths: null as number | null,
  importHistoryId: null,
  createdAt: new Date('2024-01-15T10:30:00.000Z'),
  updatedAt: new Date('2024-01-15T10:30:00.000Z'),
  category: mockCategory,
  subcategoryRef: null,
  accountRef: { name: 'Compte Courant' },
}

const mockTransaction2 = {
  ...mockTransaction,
  id: '550e8400-e29b-41d4-a716-446655440002',
  hash: 'def456hash',
  description: 'Supermarche',
  amount: new Decimal(-85.0),
}

// Relations included on every read path (mirrors TRANSACTION_READ_INCLUDE)
const readInclude = {
  category: true,
  subcategoryRef: true,
  accountRef: { select: { name: true } },
  settlementsAsIncome: {
    select: {
      id: true,
      amountUsed: true,
      personId: true,
      person: { select: { name: true } },
    },
  },
  tags: {
    select: {
      tag: {
        select: { id: true, name: true, color: true, icon: true },
      },
    },
  },
  recurrences: {
    select: {
      recurrence: {
        select: {
          status: true,
          period: true,
          merchantKey: true,
          amountBucket: true,
          label: true,
          name: true,
        },
      },
    },
  },
  subscriptionLink: { select: { id: true } },
}

const mockPrismaService = {
  $queryRaw: vi.fn(),
  transaction: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    count: vi.fn(),
    createMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
  },
  subcategory: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
  },
  category: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
  },
  filterPreferences: {
    findUnique: vi.fn(),
  },
  transactionTag: {
    findMany: vi.fn(),
  },
}

const mockAccountsService = {
  upsertByName: vi.fn(),
  /**
   * Delegates to `upsertByName` so every case that configures the older mock
   * keeps describing what it meant. What the alias adds — a label surviving a
   * rename — is a database behaviour, and is proven against real Postgres in
   * `test/import-account-aliases.e2e-spec.ts` rather than against a stub that
   * would only echo its own assumptions back.
   */
  resolveByImportLabel: vi.fn(async (userId: string, label: string) => ({
    account: await mockAccountsService.upsertByName(userId, label),
    created: false,
  })),
  /** The preview's reading half, through the same older mock. */
  findByImportLabels: vi.fn(
    async (userId: string, labels: string[]) =>
      new Map(
        await Promise.all(
          labels.map(
            async label =>
              [
                label,
                await mockAccountsService.upsertByName(userId, label),
              ] as const
          )
        )
      )
  ),
  findOne: vi.fn(),
}

const mockCategoriesService = {
  findManyByName: vi.fn(),
}

const mockSubcategoriesService = {
  findOrCreateMany: vi.fn(),
}

const mockAiSuggestionsService = {
  generateAndSaveIcons: vi.fn(),
  categorizeTransactions: vi.fn(),
}

describe('TransactionsService', () => {
  let service: TransactionsService

  beforeEach(async () => {
    vi.clearAllMocks()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransactionsService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: CategoriesService, useValue: mockCategoriesService },
        { provide: SubcategoriesService, useValue: mockSubcategoriesService },
        { provide: AccountsService, useValue: mockAccountsService },
        { provide: AiSuggestionsService, useValue: mockAiSuggestionsService },
      ],
    }).compile()

    service = module.get<TransactionsService>(TransactionsService)
  })

  // -------------------------------------------------------------------
  // findOne
  // -------------------------------------------------------------------
  describe('findOne', () => {
    it('should return a transaction when found', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)

      const result = await service.findOne(mockTransaction.id, mockUserId)

      expect(result).toEqual(mockTransaction)
      expect(mockPrismaService.transaction.findFirst).toHaveBeenCalledWith({
        where: { id: mockTransaction.id, userId: mockUserId },
        include: readInclude,
      })
    })

    it('should throw NotFoundException when not found', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(null)

      await expect(
        service.findOne('non-existent-id', mockUserId)
      ).rejects.toThrow(NotFoundException)
    })
  })

  // -------------------------------------------------------------------
  // findAllByUser
  // -------------------------------------------------------------------
  describe('findAllByUser', () => {
    it('should return all transactions for a user', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([
        mockTransaction,
        mockTransaction2,
      ])

      const result = await service.findAllByUser(mockUserId)

      expect(result).toEqual([mockTransaction, mockTransaction2])
      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith({
        where: { userId: mockUserId },
        include: readInclude,
        orderBy: { date: 'desc' },
      })
    })

    it('should apply type filter', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([
        mockTransaction,
      ])

      await service.findAllByUser(mockUserId, { type: TransactionType.EXPENSE })

      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith({
        where: {
          userId: mockUserId,
          type: TransactionType.EXPENSE,
        },
        include: readInclude,
        orderBy: { date: 'desc' },
      })
    })

    it('should apply date range filter', async () => {
      const startDate = new Date('2024-01-01')
      const endDate = new Date('2024-01-31')
      mockPrismaService.transaction.findMany.mockResolvedValue([])

      await service.findAllByUser(mockUserId, { startDate, endDate })

      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith({
        where: {
          userId: mockUserId,
          date: { gte: startDate, lte: endDate },
        },
        include: readInclude,
        orderBy: { date: 'desc' },
      })
    })

    it('should apply categoryId filter', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])

      await service.findAllByUser(mockUserId, { categoryId: mockCategory.id })

      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith({
        where: {
          userId: mockUserId,
          categoryId: mockCategory.id,
        },
        include: readInclude,
        orderBy: { date: 'desc' },
      })
    })
  })

  // -------------------------------------------------------------------
  // findAllByUserPaginated
  // -------------------------------------------------------------------
  describe('findAllByUserPaginated', () => {
    it('should return data and total count', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([
        mockTransaction,
      ])
      mockPrismaService.transaction.count.mockResolvedValue(25)

      const result = await service.findAllByUserPaginated(mockUserId, {
        page: 1,
        limit: 10,
      })

      expect(result).toEqual({ data: [mockTransaction], total: 25 })
    })

    it('should apply pagination skip and take', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.count.mockResolvedValue(0)

      await service.findAllByUserPaginated(mockUserId, { page: 3, limit: 20 })

      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          skip: 40, // (3 - 1) * 20
          take: 20,
        })
      )
    })

    it('should apply type filter', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.count.mockResolvedValue(0)

      await service.findAllByUserPaginated(
        mockUserId,
        { page: 1, limit: 10 },
        { type: TransactionType.INCOME }
      )

      const expectedWhere = {
        userId: mockUserId,
        type: TransactionType.INCOME,
      }
      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expectedWhere })
      )
      expect(mockPrismaService.transaction.count).toHaveBeenCalledWith({
        where: expectedWhere,
      })
    })

    it('resolves the open debts off the ledger before narrowing the list', async () => {
      mockPrismaService.$queryRaw.mockResolvedValue([
        { transactionId: 'tx-open' },
      ])
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.count.mockResolvedValue(0)

      await service.findAllByUserPaginated(
        mockUserId,
        { page: 1, limit: 10 },
        { reimbursement: { personId: 'person-1', open: true } }
      )

      expect(mockPrismaService.$queryRaw).toHaveBeenCalledTimes(1)
      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: mockUserId, AND: [{ id: { in: ['tx-open'] } }] },
        })
      )
    })

    it('needs no ledger for every debt, open or not', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.count.mockResolvedValue(0)

      await service.findAllByUserPaginated(
        mockUserId,
        { page: 1, limit: 10 },
        { reimbursement: { personId: 'person-1', open: false } }
      )

      expect(mockPrismaService.$queryRaw).not.toHaveBeenCalled()
      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: mockUserId,
            AND: [
              { reimbursementRequests: { some: { personId: 'person-1' } } },
            ],
          },
        })
      )
    })

    it('should apply isPointed filter', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.count.mockResolvedValue(0)

      await service.findAllByUserPaginated(
        mockUserId,
        { page: 1, limit: 10 },
        { isPointed: true }
      )

      const expectedWhere = {
        userId: mockUserId,
        isPointed: true,
      }
      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expectedWhere })
      )
    })

    it('should apply date range filter', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.count.mockResolvedValue(0)
      const startDate = new Date('2024-01-01')
      const endDate = new Date('2024-01-31')

      await service.findAllByUserPaginated(
        mockUserId,
        { page: 1, limit: 10 },
        { startDate, endDate }
      )

      const expectedWhere = {
        userId: mockUserId,
        date: { gte: startDate, lte: endDate },
      }
      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expectedWhere })
      )
    })

    it('should apply a single date bound independently', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.count.mockResolvedValue(0)
      const startDate = new Date('2024-01-01')

      await service.findAllByUserPaginated(
        mockUserId,
        { page: 1, limit: 10 },
        { startDate }
      )

      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: mockUserId, date: { gte: startDate } },
        })
      )
    })

    it('should search description, note and subcategory (case-insensitive)', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.count.mockResolvedValue(0)

      await service.findAllByUserPaginated(
        mockUserId,
        { page: 1, limit: 10 },
        { search: 'uber' }
      )

      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: mockUserId,
            AND: [
              {
                OR: [
                  { description: { contains: 'uber', mode: 'insensitive' } },
                  { note: { contains: 'uber', mode: 'insensitive' } },
                  { subcategory: { contains: 'uber', mode: 'insensitive' } },
                ],
              },
            ],
          },
        })
      )
    })

    it('should filter by absolute amount range', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.count.mockResolvedValue(0)

      await service.findAllByUserPaginated(
        mockUserId,
        { page: 1, limit: 10 },
        { amountMin: 100, amountMax: 500 }
      )

      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: mockUserId,
            AND: [
              { OR: [{ amount: { gte: 100 } }, { amount: { lte: -100 } }] },
              { amount: { gte: -500, lte: 500 } },
            ],
          },
        })
      )
    })
  })

  // -------------------------------------------------------------------
  // previewImport
  // -------------------------------------------------------------------
  describe('previewImport', () => {
    const createTransactionDto = {
      date: '2024-01-15T10:30:00.000Z',
      description: 'Restaurant',
      amount: -45.5,
      category: 'Alimentation',
      account: 'Compte Courant',
      type: TransactionType.EXPENSE,
    }

    beforeEach(() => {
      // previewImport resolves accounts upfront so it can hash by accountId.
      // Default mock: every name resolves to a synthetic id derived from it.
      mockAccountsService.upsertByName.mockImplementation(
        async (_userId: string, name: string) => ({ id: `id-${name}`, name })
      )
    })

    it('should return empty result for empty array', async () => {
      const result = await service.previewImport(mockUserId, [])

      expect(result).toEqual({
        newCount: 0,
        internalDuplicateCount: 0,
        externalDuplicateCount: 0,
        total: 0,
        internalDuplicates: [],
        externalDuplicates: [],
        newAccounts: [],
      })
      expect(mockPrismaService.transaction.findMany).not.toHaveBeenCalled()
    })

    it('should detect new unique transactions', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])

      const result = await service.previewImport(mockUserId, [
        createTransactionDto,
        { ...createTransactionDto, description: 'Supermarche' },
      ])

      expect(result).toEqual({
        newCount: 2,
        internalDuplicateCount: 0,
        externalDuplicateCount: 0,
        total: 2,
        internalDuplicates: [],
        externalDuplicates: [],
        newAccounts: [],
      })
    })

    it('should detect internal duplicates (same hash in batch)', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])

      const result = await service.previewImport(mockUserId, [
        createTransactionDto,
        createTransactionDto, // same data = same hash
      ])

      expect(result.newCount).toBe(0)
      expect(result.internalDuplicateCount).toBe(1)
      expect(result.internalDuplicates).toHaveLength(1)
      expect(result.internalDuplicates[0]?.indices).toEqual([0, 1])
      expect(result.internalDuplicates[0]?.transactions).toHaveLength(2)
      expect(result.total).toBe(2)
    })

    it('should detect external duplicates (hash exists in DB)', async () => {
      mockPrismaService.transaction.findMany.mockImplementation(
        async ({ where }: FindManyArgs) => {
          if (where?.hash?.in) {
            const hash = where.hash.in[0]
            return [{ ...mockTransaction, hash, category: mockCategory }]
          }
          return []
        }
      )

      const result = await service.previewImport(mockUserId, [
        createTransactionDto,
      ])

      expect(result.newCount).toBe(0)
      expect(result.externalDuplicateCount).toBe(1)
      expect(result.externalDuplicates).toHaveLength(1)
      expect(result.externalDuplicates[0]?.uploaded.description).toBe(
        'Restaurant'
      )
      expect(result.externalDuplicates[0]?.existing.id).toBe(mockTransaction.id)
      expect(result.total).toBe(1)
    })

    it('should handle mix of new, internal and external duplicates', async () => {
      const newTx = { ...createTransactionDto, description: 'New Restaurant' }
      const duplicateInDb = createTransactionDto
      const internalDup1 = {
        ...createTransactionDto,
        description: 'Supermarche',
      }
      const internalDup2 = {
        ...createTransactionDto,
        description: 'Supermarche',
      }

      mockPrismaService.transaction.findMany.mockImplementation(
        async ({ where }: FindManyArgs) => {
          if (where?.hash?.in && where.hash.in.length > 0) {
            const hashes = where.hash.in
            // Return the second unique hash as existing (duplicateInDb's hash)
            if (hashes.length >= 2) {
              return [
                { ...mockTransaction, hash: hashes[1], category: mockCategory },
              ]
            }
          }
          return []
        }
      )

      const result = await service.previewImport(mockUserId, [
        newTx,
        duplicateInDb,
        internalDup1,
        internalDup2,
      ])

      expect(result.newCount).toBe(1) // newTx
      expect(result.externalDuplicateCount).toBe(1) // duplicateInDb
      expect(result.internalDuplicateCount).toBe(1) // internalDup1 + internalDup2
      expect(result.total).toBe(4)
    })

    it('should handle 3+ internal duplicates in same group', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])

      const result = await service.previewImport(mockUserId, [
        createTransactionDto,
        createTransactionDto,
        createTransactionDto,
      ])

      expect(result.newCount).toBe(0)
      expect(result.internalDuplicateCount).toBe(1)
      expect(result.internalDuplicates[0]?.indices).toEqual([0, 1, 2])
      expect(result.internalDuplicates[0]?.transactions).toHaveLength(3)
    })

    it('should handle multiple internal duplicate groups', async () => {
      const tx1 = createTransactionDto
      const tx2 = { ...createTransactionDto, description: 'Supermarche' }

      mockPrismaService.transaction.findMany.mockResolvedValue([])

      const result = await service.previewImport(mockUserId, [
        tx1,
        tx1, // group 1
        tx2,
        tx2, // group 2
      ])

      expect(result.newCount).toBe(0)
      expect(result.internalDuplicateCount).toBe(2)
      expect(result.internalDuplicates).toHaveLength(2)
    })

    it('should include optional fields in uploaded transaction dto', async () => {
      const txWithOptionals = {
        ...createTransactionDto,
        subcategory: 'Restaurant - Italien',
        note: 'Business lunch',
      }
      mockPrismaService.transaction.findMany.mockResolvedValue([])

      const result = await service.previewImport(mockUserId, [txWithOptionals])

      expect(result.newCount).toBe(1)
      expect(result.internalDuplicates).toHaveLength(0)
      expect(result.externalDuplicates).toHaveLength(0)
    })

    it('should include optional fields in existing transaction dto', async () => {
      const existingWithOptionals = {
        ...mockTransaction,
        subcategory: 'Restaurant - Italien',
        note: 'Old note',
        category: mockCategory,
      }
      mockPrismaService.transaction.findMany.mockImplementation(
        async ({ where }: FindManyArgs) => {
          if (where?.hash?.in) {
            return [{ ...existingWithOptionals, hash: where.hash.in[0] }]
          }
          return []
        }
      )

      const result = await service.previewImport(mockUserId, [
        createTransactionDto,
      ])

      expect(result.externalDuplicateCount).toBe(1)
      expect(result.externalDuplicates[0]?.existing.subcategory).toBe(
        'Restaurant - Italien'
      )
      expect(result.externalDuplicates[0]?.existing.note).toBe('Old note')
    })

    it('should not include optional fields when null in existing transaction', async () => {
      const existingNoOptionals = {
        ...mockTransaction,
        subcategory: null,
        note: null,
        category: null,
      }
      mockPrismaService.transaction.findMany.mockImplementation(
        async ({ where }: FindManyArgs) => {
          if (where?.hash?.in) {
            return [{ ...existingNoOptionals, hash: where.hash.in[0] }]
          }
          return []
        }
      )

      const result = await service.previewImport(mockUserId, [
        createTransactionDto,
      ])

      expect(result.externalDuplicates[0]?.existing.subcategory).toBeUndefined()
      expect(result.externalDuplicates[0]?.existing.note).toBeUndefined()
      expect(
        result.externalDuplicates[0]?.existing.categoryName
      ).toBeUndefined()
    })

    it('should correctly set index for each uploaded transaction', async () => {
      const tx1 = { ...createTransactionDto, description: 'First' }
      const tx2 = { ...createTransactionDto, description: 'Second' }
      const tx3 = { ...createTransactionDto, description: 'Third' }

      mockPrismaService.transaction.findMany.mockImplementation(
        async ({ where }: FindManyArgs) => {
          if (where?.hash?.in) {
            return where.hash.in.map((hash: string) => ({
              ...mockTransaction,
              hash,
              category: mockCategory,
            }))
          }
          return []
        }
      )

      const result = await service.previewImport(mockUserId, [tx1, tx2, tx3])

      const indices = result.externalDuplicates.map(
        (d: { uploaded: { index: number } }) => d.uploaded.index
      )
      expect(indices).toContain(0)
      expect(indices).toContain(1)
      expect(indices).toContain(2)
    })

    it('batches its lookups instead of querying per transaction', async () => {
      // Two queries, both over the whole batch: one asks the hash what already
      // exists, the other asks what the bank sync already wrote — which the
      // hash cannot answer, since it covers the description and the two
      // sources word a transaction differently.
      //
      // What this guards is the shape, not the number: a hundred transactions
      // must still cost two queries, never two hundred.
      mockPrismaService.transaction.findMany.mockResolvedValue([])

      await service.previewImport(mockUserId, [
        createTransactionDto,
        createTransactionDto,
      ])

      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledTimes(2)
    })

    it('does not query the sync when the hash already knows every row', async () => {
      // Nothing survives the hash, so there is nothing left to ask about.
      mockPrismaService.transaction.findMany.mockResolvedValue([
        {
          id: 'existing-1',
          hash: 'will-be-replaced',
          date: new Date('2024-01-15'),
          description: 'Test',
          amount: -50,
          type: 'EXPENSE',
          createdAt: new Date(),
          accountRef: { name: 'Compte courant' },
          category: null,
        },
      ])
      mockPrismaService.transaction.findMany.mockImplementationOnce(
        async (args: { where: { hash: { in: string[] } } }) => [
          {
            id: 'existing-1',
            hash: args.where.hash.in[0],
            date: new Date('2024-01-15'),
            description: 'Test',
            amount: -50,
            type: 'EXPENSE',
            createdAt: new Date(),
            accountRef: { name: 'Compte courant' },
            category: null,
          },
        ]
      )

      await service.previewImport(mockUserId, [createTransactionDto])

      expect(mockPrismaService.transaction.findMany).toHaveBeenCalledTimes(1)
    })
  })

  // -------------------------------------------------------------------
  // importTransactions
  // -------------------------------------------------------------------
  describe('importTransactions', () => {
    const createTransactionDto = {
      date: '2024-01-15T10:30:00.000Z',
      description: 'Restaurant',
      amount: -45.5,
      category: 'Alimentation',
      account: 'Compte Courant',
      type: TransactionType.EXPENSE,
      subcategory: 'Restaurant - Autres',
      note: undefined,
      isPointed: false,
    }

    const setupImportMocks = (): void => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.filterPreferences.findUnique.mockResolvedValue({
        importCategoriesFromFile: true,
      })
      mockCategoriesService.findManyByName.mockResolvedValue([mockCategory])
      mockSubcategoriesService.findOrCreateMany.mockResolvedValue({
        subcategories: [],
        newCount: 0,
      })
      mockPrismaService.category.findMany.mockResolvedValue([mockCategory])
      mockPrismaService.subcategory.findMany.mockResolvedValue([])
      mockAiSuggestionsService.categorizeTransactions.mockResolvedValue([])
      mockAccountsService.upsertByName.mockResolvedValue({
        id: 'account-id',
        name: 'Compte Courant',
      })
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 1 })
    }

    it('should return empty result for empty array', async () => {
      const result = await service.importTransactions(mockUserId, [])

      expect(result).toEqual({ imported: 0, duplicates: 0, total: 0 })
      expect(mockPrismaService.transaction.createMany).not.toHaveBeenCalled()
    })

    it('should import new transactions (calls createMany)', async () => {
      setupImportMocks()

      const result = await service.importTransactions(mockUserId, [
        createTransactionDto,
      ])

      expect(result).toEqual({
        imported: 1,
        duplicates: 0,
        total: 1,
      })
      expect(mockPrismaService.transaction.createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({
            userId: mockUserId,
            description: 'Restaurant',
            amount: -45.5,
            accountId: 'account-id',
            categoryId: mockCategory.id,
            type: TransactionType.EXPENSE,
          }),
        ]),
        skipDuplicates: true,
      })
    })

    it('should skip duplicates found in DB', async () => {
      mockPrismaService.transaction.findMany.mockImplementation(
        async ({ where }: FindManyArgs) => {
          if (where?.hash?.in) {
            return where.hash.in.map((hash: string) => ({ hash }))
          }
          return []
        }
      )

      const result = await service.importTransactions(mockUserId, [
        createTransactionDto,
      ])

      expect(result).toEqual({
        imported: 0,
        duplicates: 1,
        total: 1,
      })
      expect(mockPrismaService.transaction.createMany).not.toHaveBeenCalled()
    })

    it('should handle forceImport flag (generates unique key)', async () => {
      setupImportMocks()

      const result = await service.importTransactions(mockUserId, [
        { ...createTransactionDto, forceImport: true },
      ])

      expect(result.imported).toBe(1)
      expect(result.total).toBe(1)
      expect(mockPrismaService.transaction.createMany).toHaveBeenCalled()

      // Verify the hash is a valid SHA-256 format
      const createdData =
        mockPrismaService.transaction.createMany.mock.calls[0]?.[0].data
      expect(createdData[0].hash).toMatch(/^[a-f0-9]{64}$/)
    })

    it('should generate different hashes for multiple forceImport transactions', async () => {
      setupImportMocks()
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 2 })

      await service.importTransactions(mockUserId, [
        { ...createTransactionDto, forceImport: true },
        { ...createTransactionDto, forceImport: true },
      ])

      const createdData =
        mockPrismaService.transaction.createMany.mock.calls[0]?.[0].data
      expect(createdData.length).toBe(2)
      expect(createdData[0].hash).not.toBe(createdData[1].hash)
    })

    it('adopts the categories written in the file by default', async () => {
      // No preference row at all: the long-standing behaviour must survive.
      setupImportMocks()
      mockPrismaService.filterPreferences.findUnique.mockResolvedValue(null)

      await service.importTransactions(mockUserId, [createTransactionDto])

      expect(mockCategoriesService.findManyByName).toHaveBeenCalledWith(
        mockUserId,
        [{ name: 'Alimentation', type: TransactionType.EXPENSE }]
      )
      expect(
        mockAiSuggestionsService.categorizeTransactions
      ).not.toHaveBeenCalled()
    })

    it('files transactions among the existing categories, creating none', async () => {
      mockPrismaService.filterPreferences.findUnique.mockResolvedValue({
        importCategoriesFromFile: false,
      })
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 1 })
      mockPrismaService.category.findMany.mockResolvedValue([mockCategory])
      mockPrismaService.subcategory.findMany.mockResolvedValue([
        { id: 'sub-1', categoryId: mockCategory.id, name: 'Vegetables' },
      ])
      mockAccountsService.upsertByName.mockResolvedValue({
        id: 'account-id',
        name: 'Compte Courant',
      })
      mockAiSuggestionsService.categorizeTransactions.mockResolvedValue([
        {
          index: 0,
          categoryId: mockCategory.id,
          subcategoryId: 'sub-1',
          subcategoryName: 'Vegetables',
        },
      ])

      await service.importTransactions(mockUserId, [
        { ...createTransactionDto, subcategory: 'Vegetables' },
      ])

      // The model is handed the transaction and the user's own catalogue; the
      // file's own category never reaches it.
      const [given] = mockAiSuggestionsService.categorizeTransactions.mock
        .calls[0] as [{ index: number; description: string }[]]
      expect(given).toHaveLength(1)
      expect(given[0]).toMatchObject({ index: 0 })

      const created = mockPrismaService.transaction.createMany.mock
        .calls[0][0] as { data: Record<string, unknown>[] }
      expect(created.data[0]).toMatchObject({
        categoryId: mockCategory.id,
        subcategoryId: 'sub-1',
        subcategory: 'Vegetables',
      })
    })

    it('imports unfiled rather than failing when the model is unavailable', async () => {
      mockPrismaService.filterPreferences.findUnique.mockResolvedValue({
        importCategoriesFromFile: false,
      })
      // A wrong category is worse than none, and a lost import worse than both.
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 1 })
      mockPrismaService.category.findMany.mockResolvedValue([mockCategory])
      mockPrismaService.subcategory.findMany.mockResolvedValue([])
      mockAccountsService.upsertByName.mockResolvedValue({
        id: 'account-id',
        name: 'Compte Courant',
      })
      mockAiSuggestionsService.categorizeTransactions.mockRejectedValue(
        new Error('anthropic unavailable')
      )

      const result = await service.importTransactions(mockUserId, [
        createTransactionDto,
      ])

      expect(result.imported).toBe(1)
      const created = mockPrismaService.transaction.createMany.mock
        .calls[0][0] as { data: Record<string, unknown>[] }
      expect(created.data[0]).toMatchObject({
        categoryId: null,
        subcategoryId: null,
        subcategory: null,
      })
    })

    it('should create accounts during import', async () => {
      setupImportMocks()

      const dto = { ...createTransactionDto, account: 'Savings' }
      mockAccountsService.upsertByName.mockResolvedValue({
        id: 'acc-2',
        name: 'Savings',
      })

      await service.importTransactions(mockUserId, [dto])

      expect(mockAccountsService.upsertByName).toHaveBeenCalledWith(
        mockUserId,
        'Savings'
      )
    })

    it('should create multiple unique accounts during import', async () => {
      setupImportMocks()
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 2 })
      mockAccountsService.upsertByName.mockImplementation(
        async (_userId: string, name: string) => ({ id: `id-${name}`, name })
      )

      const dto1 = { ...createTransactionDto, account: 'Account A' }
      const dto2 = {
        ...createTransactionDto,
        account: 'Account B',
        description: 'Different',
      }

      await service.importTransactions(mockUserId, [dto1, dto2])

      expect(mockAccountsService.upsertByName).toHaveBeenCalledWith(
        mockUserId,
        'Account A'
      )
      expect(mockAccountsService.upsertByName).toHaveBeenCalledWith(
        mockUserId,
        'Account B'
      )
    })

    it('should handle mixed new and duplicate transactions', async () => {
      const newTransaction = {
        ...createTransactionDto,
        date: '2024-01-16T10:30:00.000Z',
        amount: -30.0,
      }

      mockPrismaService.transaction.findMany.mockImplementation(
        async ({ where }: FindManyArgs) => {
          if (where?.hash?.in && where.hash.in.length === 2) {
            return [{ hash: where.hash.in[0] }]
          }
          return []
        }
      )
      mockPrismaService.filterPreferences.findUnique.mockResolvedValue({
        importCategoriesFromFile: true,
      })
      mockCategoriesService.findManyByName.mockResolvedValue([mockCategory])
      mockSubcategoriesService.findOrCreateMany.mockResolvedValue({
        subcategories: [],
        newCount: 0,
      })
      mockPrismaService.category.findMany.mockResolvedValue([mockCategory])
      mockPrismaService.subcategory.findMany.mockResolvedValue([])
      mockAiSuggestionsService.categorizeTransactions.mockResolvedValue([])
      mockAccountsService.upsertByName.mockResolvedValue({
        id: 'account-id',
        name: 'Compte Courant',
      })
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 1 })

      const result = await service.importTransactions(mockUserId, [
        createTransactionDto,
        newTransaction,
      ])

      expect(result).toEqual({
        imported: 1,
        duplicates: 1,
        total: 2,
      })
    })

    it('should mix forceImport and normal transactions in same import', async () => {
      mockPrismaService.transaction.findMany.mockImplementation(
        async ({ where }: FindManyArgs) => {
          if (where?.hash?.in) {
            return where.hash.in.map((hash: string) => ({ hash }))
          }
          return []
        }
      )
      mockPrismaService.filterPreferences.findUnique.mockResolvedValue({
        importCategoriesFromFile: true,
      })
      mockCategoriesService.findManyByName.mockResolvedValue([mockCategory])
      mockSubcategoriesService.findOrCreateMany.mockResolvedValue({
        subcategories: [],
        newCount: 0,
      })
      mockPrismaService.category.findMany.mockResolvedValue([mockCategory])
      mockPrismaService.subcategory.findMany.mockResolvedValue([])
      mockAiSuggestionsService.categorizeTransactions.mockResolvedValue([])
      mockAccountsService.upsertByName.mockResolvedValue({
        id: 'account-id',
        name: 'Compte Courant',
      })
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 1 })

      const result = await service.importTransactions(mockUserId, [
        createTransactionDto, // duplicate, will be skipped
        { ...createTransactionDto, forceImport: true }, // forced, will be imported
      ])

      expect(result.imported).toBe(1)
      expect(result.duplicates).toBe(1)
      expect(mockPrismaService.transaction.createMany).toHaveBeenCalledTimes(1)
    })

    it('should set accountId on imported transactions (linked to upserted Account.id)', async () => {
      setupImportMocks()
      mockAccountsService.upsertByName.mockResolvedValue({
        id: 'account-abc-123',
        name: 'Compte Courant',
      })

      await service.importTransactions(mockUserId, [createTransactionDto])

      const createdData =
        mockPrismaService.transaction.createMany.mock.calls[0]?.[0].data
      expect(createdData[0].accountId).toBe('account-abc-123')
    })

    it('should map each transaction to the correct accountId when importing several accounts', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.filterPreferences.findUnique.mockResolvedValue({
        importCategoriesFromFile: true,
      })
      mockCategoriesService.findManyByName.mockResolvedValue([mockCategory])
      mockSubcategoriesService.findOrCreateMany.mockResolvedValue({
        subcategories: [],
        newCount: 0,
      })
      mockPrismaService.category.findMany.mockResolvedValue([mockCategory])
      mockPrismaService.subcategory.findMany.mockResolvedValue([])
      mockAiSuggestionsService.categorizeTransactions.mockResolvedValue([])
      mockAccountsService.upsertByName.mockImplementation(
        async (_userId: string, name: string) => ({
          id: `id-${name}`,
          name,
        })
      )
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 2 })

      await service.importTransactions(mockUserId, [
        { ...createTransactionDto, account: 'Compte A' },
        {
          ...createTransactionDto,
          account: 'Compte B',
          description: 'Autre',
        },
      ])

      const createdData = mockPrismaService.transaction.createMany.mock
        .calls[0]?.[0].data as Array<{
        accountId: string
      }>
      const accountIds = createdData.map(t => t.accountId).sort()
      expect(accountIds).toEqual(['id-Compte A', 'id-Compte B'])
    })

    it('should throw if account upsert did not return an id for an imported transaction', async () => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.filterPreferences.findUnique.mockResolvedValue({
        importCategoriesFromFile: true,
      })
      mockCategoriesService.findManyByName.mockResolvedValue([mockCategory])
      mockSubcategoriesService.findOrCreateMany.mockResolvedValue({
        subcategories: [],
        newCount: 0,
      })
      mockPrismaService.category.findMany.mockResolvedValue([mockCategory])
      mockPrismaService.subcategory.findMany.mockResolvedValue([])
      mockAiSuggestionsService.categorizeTransactions.mockResolvedValue([])
      // A resolved account with no id. The inconsistency this used to describe
      // — an account coming back under a different name than the one asked for
      // — stopped being expressible once the map was keyed on the export's
      // label rather than on the account's name, which is the point of the
      // aliases. What remains possible is an account that resolves to nothing.
      mockAccountsService.upsertByName.mockResolvedValue({
        id: '',
        name: 'Compte Courant',
      })

      await expect(
        service.importTransactions(mockUserId, [createTransactionDto])
      ).rejects.toThrow(
        /Account upsert did not return an id for "Compte Courant"/
      )

      expect(mockPrismaService.transaction.createMany).not.toHaveBeenCalled()
    })

    it('should set accountId on forceImport transactions as well', async () => {
      setupImportMocks()
      mockAccountsService.upsertByName.mockResolvedValue({
        id: 'forced-account-id',
        name: 'Compte Courant',
      })

      await service.importTransactions(mockUserId, [
        { ...createTransactionDto, forceImport: true },
      ])

      const createdData =
        mockPrismaService.transaction.createMany.mock.calls[0]?.[0].data
      expect(createdData[0].accountId).toBe('forced-account-id')
    })

    it('should link transactions to importHistoryId when provided', async () => {
      setupImportMocks()
      const importHistoryId = 'import-history-1'

      await service.importTransactions(
        mockUserId,
        [createTransactionDto],
        importHistoryId
      )

      const createdData =
        mockPrismaService.transaction.createMany.mock.calls[0]?.[0].data
      expect(createdData[0].importHistoryId).toBe(importHistoryId)
    })

    it('should set importHistoryId to null when not provided', async () => {
      setupImportMocks()

      await service.importTransactions(mockUserId, [createTransactionDto])

      const createdData =
        mockPrismaService.transaction.createMany.mock.calls[0]?.[0].data
      expect(createdData[0].importHistoryId).toBeNull()
    })

    it('should compute consistent hash for same transaction data', async () => {
      setupImportMocks()

      await service.importTransactions(mockUserId, [createTransactionDto])
      const firstCallHashes =
        mockPrismaService.transaction.findMany.mock.calls[0]?.[0].where.hash.in

      vi.clearAllMocks()
      setupImportMocks()

      await service.importTransactions(mockUserId, [createTransactionDto])
      const secondCallHashes =
        mockPrismaService.transaction.findMany.mock.calls[0]?.[0].where.hash.in

      expect(firstCallHashes[0]).toBe(secondCallHashes[0])
    })
  })

  // -------------------------------------------------------------------
  // update
  // -------------------------------------------------------------------
  describe('update', () => {
    it('should update transaction fields', async () => {
      const updatedTransaction = { ...mockTransaction, note: 'New note' }
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.transaction.update.mockResolvedValue(updatedTransaction)

      const result = await service.update(mockTransaction.id, mockUserId, {
        note: 'New note',
      })

      expect(result).toEqual(updatedTransaction)
      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith({
        where: { id: mockTransaction.id },
        data: { note: 'New note' },
        include: {
          category: true,
          subcategoryRef: true,
          accountRef: { select: { name: true } },
        },
      })
    })

    it('should verify ownership (calls findOne first)', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(null)

      await expect(
        service.update(mockTransaction.id, mockUserId, { note: 'test' })
      ).rejects.toThrow(NotFoundException)

      expect(mockPrismaService.transaction.update).not.toHaveBeenCalled()
    })

    it('should update categoryId, keeping the type when the category agrees', async () => {
      const newCategoryId = '550e8400-e29b-41d4-a716-446655440020'
      const updatedTransaction = {
        ...mockTransaction,
        categoryId: newCategoryId,
      }
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.category.findFirst.mockResolvedValue({
        id: newCategoryId,
        userId: mockUserId,
        type: TransactionType.EXPENSE,
      })
      mockPrismaService.transaction.update.mockResolvedValue(updatedTransaction)

      const result = await service.update(mockTransaction.id, mockUserId, {
        categoryId: newCategoryId,
      })

      expect(result.categoryId).toBe(newCategoryId)
      expect(mockPrismaService.category.findFirst).toHaveBeenCalledWith({
        where: { id: newCategoryId, userId: mockUserId },
      })
      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith({
        where: { id: mockTransaction.id },
        data: { categoryId: newCategoryId },
        include: {
          category: true,
          subcategoryRef: true,
          accountRef: { select: { name: true } },
        },
      })
    })

    it('turns a row into a transfer when filed under a transfer category', async () => {
      const savingsId = '550e8400-e29b-41d4-a716-446655440021'
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.category.findFirst.mockResolvedValue({
        id: savingsId,
        userId: mockUserId,
        type: TransactionType.TRANSFER,
      })
      mockPrismaService.transaction.update.mockResolvedValue({
        ...mockTransaction,
        categoryId: savingsId,
        type: TransactionType.TRANSFER,
      })

      await service.update(mockTransaction.id, mockUserId, {
        categoryId: savingsId,
        subcategoryId: null,
      })

      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            categoryId: savingsId,
            subcategoryId: null,
            subcategory: null,
            type: TransactionType.TRANSFER,
          },
        })
      )
    })

    it('gives an unfiled transfer back the type its sign says', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue({
        ...mockTransaction,
        type: TransactionType.TRANSFER,
      })
      mockPrismaService.transaction.update.mockResolvedValue({
        ...mockTransaction,
        categoryId: null,
      })

      await service.update(mockTransaction.id, mockUserId, {
        categoryId: null,
        subcategoryId: null,
      })

      expect(mockPrismaService.category.findFirst).not.toHaveBeenCalled()
      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            categoryId: null,
            subcategoryId: null,
            subcategory: null,
            type: TransactionType.EXPENSE,
          },
        })
      )
    })

    it('refuses a category the user does not own', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.category.findFirst.mockResolvedValue(null)

      await expect(
        service.update(mockTransaction.id, mockUserId, {
          categoryId: 'someone-elses',
        })
      ).rejects.toThrow(NotFoundException)
      expect(mockPrismaService.transaction.update).not.toHaveBeenCalled()
    })

    it('should update isPointed', async () => {
      const updatedTransaction = { ...mockTransaction, isPointed: true }
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.transaction.update.mockResolvedValue(updatedTransaction)

      const result = await service.update(mockTransaction.id, mockUserId, {
        isPointed: true,
      })

      expect(result.isPointed).toBe(true)
      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith({
        where: { id: mockTransaction.id },
        data: { isPointed: true },
        include: {
          category: true,
          subcategoryRef: true,
          accountRef: { select: { name: true } },
        },
      })
    })

    it('should update subcategory string when subcategoryId is set', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.subcategory.findUnique.mockResolvedValue({
        id: 'sub-1',
        name: 'Vegetables',
      })
      const updatedTransaction = {
        ...mockTransaction,
        subcategoryId: 'sub-1',
        subcategory: 'Vegetables',
      }
      mockPrismaService.transaction.update.mockResolvedValue(updatedTransaction)

      const result = await service.update(mockTransaction.id, mockUserId, {
        subcategoryId: 'sub-1',
      })

      expect(result).toEqual(updatedTransaction)
      expect(mockPrismaService.subcategory.findUnique).toHaveBeenCalledWith({
        where: { id: 'sub-1' },
      })
      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith({
        where: { id: mockTransaction.id },
        data: {
          subcategoryId: 'sub-1',
          subcategory: 'Vegetables',
        },
        include: {
          category: true,
          subcategoryRef: true,
          accountRef: { select: { name: true } },
        },
      })
    })

    it('should set subcategory to null when subcategoryId is null', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      const updatedTransaction = {
        ...mockTransaction,
        subcategoryId: null,
        subcategory: null,
      }
      mockPrismaService.transaction.update.mockResolvedValue(updatedTransaction)

      await service.update(mockTransaction.id, mockUserId, {
        subcategoryId: null,
      })

      expect(mockPrismaService.subcategory.findUnique).not.toHaveBeenCalled()
      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith({
        where: { id: mockTransaction.id },
        data: {
          subcategoryId: null,
          subcategory: null,
        },
        include: {
          category: true,
          subcategoryRef: true,
          accountRef: { select: { name: true } },
        },
      })
    })
  })

  // -------------------------------------------------------------------
  // update: smoothing (amortizationMonths)
  // -------------------------------------------------------------------
  describe('update: smoothing', () => {
    const smoothed = { ...mockTransaction, amortizationMonths: 24 }

    it('smooths an expense over the months asked', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.transactionTag.findMany.mockResolvedValue([])
      mockPrismaService.transaction.update.mockResolvedValue(smoothed)

      const result = await service.update(mockTransaction.id, mockUserId, {
        amortizationMonths: 24,
      })

      expect(result.amortizationMonths).toBe(24)
      expect(mockPrismaService.transactionTag.findMany).toHaveBeenCalledWith({
        where: {
          transactionId: mockTransaction.id,
          tag: { isExceptional: true },
        },
        select: { tag: { select: { name: true } } },
      })
      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { amortizationMonths: 24 } })
      )
    })

    it('stops smoothing on null, whatever the row carries', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(smoothed)
      mockPrismaService.transaction.update.mockResolvedValue(mockTransaction)

      await service.update(mockTransaction.id, mockUserId, {
        amortizationMonths: null,
      })

      expect(mockPrismaService.transactionTag.findMany).not.toHaveBeenCalled()
      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { amortizationMonths: null } })
      )
    })

    it.each([1, 61, 0, -12, 2.5, Number.NaN])(
      'refuses %s months',
      async months => {
        mockPrismaService.transaction.findFirst.mockResolvedValue(
          mockTransaction
        )

        await expect(
          service.update(mockTransaction.id, mockUserId, {
            amortizationMonths: months,
          })
        ).rejects.toThrow(/de 2 à 60/)
        expect(mockPrismaService.transaction.update).not.toHaveBeenCalled()
      }
    )

    it('refuses a value that is not a number', async () => {
      await expect(
        service.update(mockTransaction.id, mockUserId, {
          amortizationMonths: '24' as unknown as number,
        })
      ).rejects.toThrow(BadRequestException)
    })

    it('refuses to smooth an income', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue({
        ...mockTransaction,
        amount: new Decimal(1200),
        type: TransactionType.INCOME,
      })

      await expect(
        service.update(mockTransaction.id, mockUserId, {
          amortizationMonths: 12,
        })
      ).rejects.toThrow(/Seule une dépense peut être étalée/)
      expect(mockPrismaService.transaction.update).not.toHaveBeenCalled()
    })

    it('refuses a positive amount even filed under an expense category', async () => {
      // A refund filed under its expense's category: money in, nothing to spread.
      mockPrismaService.transaction.findFirst.mockResolvedValue({
        ...mockTransaction,
        amount: new Decimal(45.5),
      })

      await expect(
        service.update(mockTransaction.id, mockUserId, {
          amortizationMonths: 12,
        })
      ).rejects.toThrow(BadRequestException)
    })

    it('refuses a transfer', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue({
        ...mockTransaction,
        type: TransactionType.TRANSFER,
      })

      await expect(
        service.update(mockTransaction.id, mockUserId, {
          amortizationMonths: 12,
        })
      ).rejects.toThrow(BadRequestException)
    })

    it('refuses to smooth a row carrying an exceptional tag, naming it', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.transactionTag.findMany.mockResolvedValue([
        { tag: { name: 'Mariage' } },
      ])

      await expect(
        service.update(mockTransaction.id, mockUserId, {
          amortizationMonths: 24,
        })
      ).rejects.toThrow(/étiquette exceptionnelle « Mariage »/)
      expect(mockPrismaService.transaction.update).not.toHaveBeenCalled()
    })

    it('refuses to file a smoothed row under a transfer category', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(smoothed)
      mockPrismaService.category.findFirst.mockResolvedValue({
        id: 'savings',
        userId: mockUserId,
        type: TransactionType.TRANSFER,
      })

      await expect(
        service.update(mockTransaction.id, mockUserId, {
          categoryId: 'savings',
        })
      ).rejects.toThrow(/Seule une dépense peut être étalée/)
      expect(mockPrismaService.transaction.update).not.toHaveBeenCalled()
    })

    it('files a row under a transfer category when the same call stops smoothing it', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(smoothed)
      mockPrismaService.category.findFirst.mockResolvedValue({
        id: 'savings',
        userId: mockUserId,
        type: TransactionType.TRANSFER,
      })
      mockPrismaService.transaction.update.mockResolvedValue(mockTransaction)

      await service.update(mockTransaction.id, mockUserId, {
        categoryId: 'savings',
        amortizationMonths: null,
      })

      expect(mockPrismaService.transaction.update).toHaveBeenCalled()
    })

    it('leaves a smoothed row alone on an unrelated edit', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(smoothed)
      mockPrismaService.transaction.update.mockResolvedValue(smoothed)

      await service.update(mockTransaction.id, mockUserId, { note: 'iPhone' })

      expect(mockPrismaService.transactionTag.findMany).not.toHaveBeenCalled()
      expect(mockPrismaService.transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { note: 'iPhone' } })
      )
    })
  })

  // -------------------------------------------------------------------
  // bulkUpdate
  // -------------------------------------------------------------------
  describe('bulkUpdate', () => {
    it('refuses to file smoothed rows under an income category', async () => {
      mockPrismaService.category.findFirst.mockResolvedValue({
        id: 'cat-income',
        userId: mockUserId,
        type: TransactionType.INCOME,
      })
      mockPrismaService.transaction.count.mockResolvedValue(1)

      await expect(
        service.bulkUpdate(
          mockUserId,
          { ids: ['tx-1', 'tx-2'] },
          { categoryId: 'cat-income' }
        )
      ).rejects.toThrow(/Seule une dépense peut être étalée/)
      expect(mockPrismaService.transaction.count).toHaveBeenCalledWith({
        where: {
          AND: [
            { id: { in: ['tx-1', 'tx-2'] }, userId: mockUserId },
            { amortizationMonths: { not: null } },
          ],
        },
      })
      expect(mockPrismaService.transaction.updateMany).not.toHaveBeenCalled()
    })

    const ownedCategory = { id: 'cat-2', userId: mockUserId, name: 'Courses' }

    it('should clear the subcategory when moving to another category', async () => {
      // The heart of the fix: a subcategory belongs to one category, so
      // carrying it across would leave the row filed under a heading that does
      // not exist where it now sits. Five production rows were in that state.
      mockPrismaService.category.findFirst.mockResolvedValue(ownedCategory)
      mockPrismaService.transaction.updateMany.mockResolvedValue({ count: 3 })

      const result = await service.bulkUpdate(
        mockUserId,
        { ids: ['tx-1', 'tx-2', 'tx-3'] },
        { categoryId: 'cat-2' }
      )

      expect(result).toEqual({ updated: 3 })
      expect(mockPrismaService.transaction.updateMany).toHaveBeenCalledWith({
        where: {
          id: { in: ['tx-1', 'tx-2', 'tx-3'] },
          userId: mockUserId,
        },
        data: {
          categoryId: 'cat-2',
          subcategoryId: null,
          subcategory: null,
        },
      })
    })

    it('should file everything under the requested subcategory', async () => {
      mockPrismaService.category.findFirst.mockResolvedValue(ownedCategory)
      mockPrismaService.subcategory.findFirst.mockResolvedValue({
        id: 'sub-9',
        name: 'Supermarche',
        categoryId: 'cat-2',
      })
      mockPrismaService.transaction.updateMany.mockResolvedValue({ count: 2 })

      await service.bulkUpdate(
        mockUserId,
        { ids: ['tx-1', 'tx-2'] },
        {
          categoryId: 'cat-2',
          subcategoryId: 'sub-9',
        }
      )

      expect(mockPrismaService.subcategory.findFirst).toHaveBeenCalledWith({
        where: { id: 'sub-9', userId: mockUserId, categoryId: 'cat-2' },
      })
      expect(mockPrismaService.transaction.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['tx-1', 'tx-2'] }, userId: mockUserId },
        // The denormalized label is written too: the dashboard groups on it.
        data: {
          categoryId: 'cat-2',
          subcategoryId: 'sub-9',
          subcategory: 'Supermarche',
        },
      })
    })

    it('should refuse a subcategory belonging to another category', async () => {
      mockPrismaService.category.findFirst.mockResolvedValue(ownedCategory)
      // Scoped lookup finds nothing: the subcategory exists, elsewhere.
      mockPrismaService.subcategory.findFirst.mockResolvedValue(null)

      await expect(
        service.bulkUpdate(
          mockUserId,
          { ids: ['tx-1'] },
          {
            categoryId: 'cat-2',
            subcategoryId: 'sub-from-elsewhere',
          }
        )
      ).rejects.toThrow(NotFoundException)

      expect(mockPrismaService.transaction.updateMany).not.toHaveBeenCalled()
    })

    it('should refuse a category the user does not own', async () => {
      mockPrismaService.category.findFirst.mockResolvedValue(null)

      await expect(
        service.bulkUpdate(
          mockUserId,
          { ids: ['tx-1'] },
          { categoryId: 'someone-else' }
        )
      ).rejects.toThrow(NotFoundException)

      expect(mockPrismaService.transaction.updateMany).not.toHaveBeenCalled()
    })

    describe('selecting by filter', () => {
      it('applies to everything matching, not just the ids on screen', async () => {
        mockPrismaService.category.findFirst.mockResolvedValue(ownedCategory)
        mockPrismaService.transaction.count.mockResolvedValue(412)
        mockPrismaService.transaction.updateMany.mockResolvedValue({
          count: 412,
        })

        const result = await service.bulkUpdate(
          mockUserId,
          { filters: { categoryId: 'cat-food' }, expectedCount: 412 },
          { categoryId: 'cat-2' }
        )

        expect(result).toEqual({ updated: 412 })
        // Scoped to the user through the shared where-builder, so a filter can
        // never reach another account's rows.
        expect(mockPrismaService.transaction.updateMany).toHaveBeenCalledWith({
          where: { userId: mockUserId, categoryId: 'cat-food' },
          data: {
            categoryId: 'cat-2',
            subcategoryId: null,
            subcategory: null,
          },
        })
      })

      it('refuses when the database no longer agrees with the count shown', async () => {
        // No undo: touching more rows than the user saw is worse than failing.
        mockPrismaService.category.findFirst.mockResolvedValue(ownedCategory)
        mockPrismaService.transaction.count.mockResolvedValue(500)

        await expect(
          service.bulkUpdate(
            mockUserId,
            { filters: { categoryId: 'cat-food' }, expectedCount: 412 },
            { categoryId: 'cat-2' }
          )
        ).rejects.toThrow(/412 transactions were shown, 500 match now/)

        expect(mockPrismaService.transaction.updateMany).not.toHaveBeenCalled()
      })

      it('still guards an empty filter, which would mean every transaction', async () => {
        mockPrismaService.category.findFirst.mockResolvedValue(ownedCategory)
        mockPrismaService.transaction.count.mockResolvedValue(3129)

        await expect(
          service.bulkUpdate(
            mockUserId,
            { filters: {}, expectedCount: 50 },
            { categoryId: 'cat-2' }
          )
        ).rejects.toThrow(BadRequestException)
      })
    })

    it('should refuse a subcategory sent without its category', async () => {
      // Nothing to validate it against: each row may sit in a different
      // category, and only some of them would accept it.
      await expect(
        service.bulkUpdate(
          mockUserId,
          { ids: ['tx-1'] },
          { subcategoryId: 'sub-9' }
        )
      ).rejects.toThrow(BadRequestException)

      expect(mockPrismaService.transaction.updateMany).not.toHaveBeenCalled()
    })

    it('should bulk update isPointed', async () => {
      mockPrismaService.transaction.updateMany.mockResolvedValue({ count: 2 })

      const result = await service.bulkUpdate(
        mockUserId,
        { ids: ['tx-1', 'tx-2'] },
        {
          isPointed: true,
        }
      )

      expect(result).toEqual({ updated: 2 })
      expect(mockPrismaService.transaction.updateMany).toHaveBeenCalledWith({
        where: {
          id: { in: ['tx-1', 'tx-2'] },
          userId: mockUserId,
        },
        data: { isPointed: true },
      })
    })

    it('should return zero when no transactions match', async () => {
      mockPrismaService.transaction.updateMany.mockResolvedValue({ count: 0 })

      mockPrismaService.category.findFirst.mockResolvedValue({
        id: 'cat-1',
        userId: mockUserId,
      })
      const result = await service.bulkUpdate(
        mockUserId,
        { ids: ['nonexistent'] },
        {
          categoryId: 'cat-1',
        }
      )

      expect(result).toEqual({ updated: 0 })
    })
  })

  // -------------------------------------------------------------------
  // delete
  // -------------------------------------------------------------------
  describe('delete', () => {
    it('should delete transaction after ownership check', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.transaction.delete.mockResolvedValue(mockTransaction)

      const result = await service.delete(mockTransaction.id, mockUserId)

      expect(result).toEqual(mockTransaction)
      expect(mockPrismaService.transaction.findFirst).toHaveBeenCalledWith({
        where: { id: mockTransaction.id, userId: mockUserId },
        include: readInclude,
      })
      expect(mockPrismaService.transaction.delete).toHaveBeenCalledWith({
        where: { id: mockTransaction.id },
      })
    })

    it('should throw NotFoundException when deleting non-existent transaction', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(null)

      await expect(
        service.delete('non-existent-id', mockUserId)
      ).rejects.toThrow(NotFoundException)

      expect(mockPrismaService.transaction.delete).not.toHaveBeenCalled()
    })
  })

  // -------------------------------------------------------------------
  // hash computation
  // -------------------------------------------------------------------
  describe('hash computation', () => {
    const createTransactionDto = {
      date: '2024-01-15T10:30:00.000Z',
      description: 'Restaurant',
      amount: -45.5,
      category: 'Alimentation',
      account: 'Compte Courant',
      type: TransactionType.EXPENSE,
    }

    const setupHashMocks = (): void => {
      mockPrismaService.transaction.findMany.mockResolvedValue([])
      mockPrismaService.filterPreferences.findUnique.mockResolvedValue({
        importCategoriesFromFile: true,
      })
      mockCategoriesService.findManyByName.mockResolvedValue([mockCategory])
      mockSubcategoriesService.findOrCreateMany.mockResolvedValue({
        subcategories: [],
        newCount: 0,
      })
      mockPrismaService.category.findMany.mockResolvedValue([mockCategory])
      mockPrismaService.subcategory.findMany.mockResolvedValue([])
      mockAiSuggestionsService.categorizeTransactions.mockResolvedValue([])
      mockAccountsService.upsertByName.mockResolvedValue({
        id: 'account-id',
        name: 'Compte Courant',
      })
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 1 })
    }

    it('should compute different hash for different users', async () => {
      const otherUserId = '550e8400-e29b-41d4-a716-446655440099'
      setupHashMocks()

      await service.importTransactions(mockUserId, [createTransactionDto])
      const hash1 =
        mockPrismaService.transaction.findMany.mock.calls[0]?.[0].where.hash
          .in[0]

      vi.clearAllMocks()
      setupHashMocks()

      await service.importTransactions(otherUserId, [createTransactionDto])
      const hash2 =
        mockPrismaService.transaction.findMany.mock.calls[0]?.[0].where.hash
          .in[0]

      expect(hash1).not.toBe(hash2)
    })

    it('should compute different hash for different descriptions', async () => {
      setupHashMocks()
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 2 })

      await service.importTransactions(mockUserId, [
        createTransactionDto,
        { ...createTransactionDto, description: 'Restaurant B' },
      ])

      const hashes =
        mockPrismaService.transaction.findMany.mock.calls[0]?.[0].where.hash.in

      expect(hashes.length).toBe(2)
      expect(hashes[0]).not.toBe(hashes[1])
    })

    it('should compute different hash for different amounts', async () => {
      setupHashMocks()
      mockPrismaService.transaction.createMany.mockResolvedValue({ count: 2 })

      await service.importTransactions(mockUserId, [
        createTransactionDto,
        { ...createTransactionDto, amount: -50.0 },
      ])

      const hashes =
        mockPrismaService.transaction.findMany.mock.calls[0]?.[0].where.hash.in

      expect(hashes[0]).not.toBe(hashes[1])
    })

    it('should compute same hash regardless of category (category not in hash)', async () => {
      setupHashMocks()

      await service.importTransactions(mockUserId, [
        createTransactionDto,
        { ...createTransactionDto, category: 'Transport' },
      ])

      const hashes =
        mockPrismaService.transaction.findMany.mock.calls[0]?.[0].where.hash.in

      // Category is NOT part of hash computation, so only 1 unique hash
      expect(hashes.length).toBe(1)
    })
  })
})
