import { describe, it, expect, beforeEach, vi } from 'vitest'
import { Test } from '@nestjs/testing'
import type { TestingModule } from '@nestjs/testing'
import { NotFoundException, BadRequestException } from '@nestjs/common'
import { Decimal } from 'decimal.js'
import { ReimbursementsService } from './reimbursements.service'
import { PrismaService } from '../prisma/prisma.service'
import { ReimbursementStatus, TransactionType } from '../generated/prisma'

const mockUserId = '550e8400-e29b-41d4-a716-446655440001'

const mockPerson = {
  id: '550e8400-e29b-41d4-a716-446655440010',
  name: 'Alice Martin',
}

const mockCategory = {
  id: '550e8400-e29b-41d4-a716-446655440020',
  name: 'Remboursement Santé',
}

const mockTransaction = {
  id: '550e8400-e29b-41d4-a716-446655440030',
  userId: mockUserId,
  date: new Date('2024-01-15'),
  description: 'Pharmacie',
  amount: new Decimal(-50),
  // A reimbursement repays a spending: the service now checks the type it
  // always assumed.
  type: TransactionType.EXPENSE,
}

const mockReimbursement = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  userId: mockUserId,
  transactionId: mockTransaction.id,
  personId: mockPerson.id,
  amount: new Decimal(30),
  note: 'Test note',
  createdAt: new Date('2024-01-15T10:30:00.000Z'),
  updatedAt: new Date('2024-01-15T10:30:00.000Z'),
  person: mockPerson,
  transaction: { ...mockTransaction, category: null },
  payments: [] as Array<{ amount: Decimal; kind: string }>,
}

const mockReimbursementPartial = {
  ...mockReimbursement,
  id: '550e8400-e29b-41d4-a716-446655440002',
  // 15 of the 30 credited: PARTIAL is read off this, never stored.
  payments: [{ amount: new Decimal(15), kind: 'CASH' }],
}

const mockPrismaService = {
  reimbursementRequest: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
    aggregate: vi.fn(),
  },
  transaction: {
    findFirst: vi.fn(),
  },
  person: {
    findFirst: vi.fn(),
  },
  category: {
    findFirst: vi.fn(),
  },
}

describe('ReimbursementsService', () => {
  let service: ReimbursementsService

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReimbursementsService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
      ],
    }).compile()

    service = module.get<ReimbursementsService>(ReimbursementsService)

    vi.clearAllMocks()

    // By default nothing else is owed on the expense, so the cap never binds.
    // The specs that exercise it say so explicitly.
    mockPrismaService.reimbursementRequest.aggregate.mockResolvedValue({
      _sum: { amount: null },
    })
  })

  describe('findAllByUser', () => {
    it('should return all reimbursements for a user', async () => {
      mockPrismaService.reimbursementRequest.findMany.mockResolvedValue([
        mockReimbursement,
      ])

      const result = await service.findAllByUser(mockUserId)

      expect(result).toHaveLength(1)
      expect(result[0].id).toBe(mockReimbursement.id)
      expect(result[0].personName).toBe(mockPerson.name)
      expect(result[0].amount).toBe(30)
      expect(result[0].amountReceived).toBe(0)
      expect(result[0].amountRemaining).toBe(30)
    })

    it('should filter by status', async () => {
      mockPrismaService.reimbursementRequest.findMany.mockResolvedValue([
        mockReimbursementPartial,
      ])

      const result = await service.findAllByUser(mockUserId, {
        status: ReimbursementStatus.PARTIAL,
      })

      expect(result).toHaveLength(1)
      expect(result[0].status).toBe(ReimbursementStatus.PARTIAL)
      // Filtered on the derived reading, not in the WHERE clause: no column
      // holds the status any more, and Prisma rejects the argument outright.
      expect(
        mockPrismaService.reimbursementRequest.findMany
      ).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: mockUserId } })
      )
    })

    it('should return empty array when no reimbursements', async () => {
      mockPrismaService.reimbursementRequest.findMany.mockResolvedValue([])

      const result = await service.findAllByUser('user-without-reimbursements')

      expect(result).toEqual([])
    })
  })

  describe('findByTransaction', () => {
    it('should return reimbursements for a transaction', async () => {
      mockPrismaService.reimbursementRequest.findMany.mockResolvedValue([
        mockReimbursement,
      ])

      const result = await service.findByTransaction(
        mockTransaction.id,
        mockUserId
      )

      expect(result).toHaveLength(1)
      expect(result[0].transactionId).toBe(mockTransaction.id)
    })
  })

  describe('findByPerson', () => {
    it('should return reimbursements for a person', async () => {
      const reimbursementWithTransaction = {
        ...mockReimbursement,
        transaction: mockTransaction,
      }
      mockPrismaService.reimbursementRequest.findMany.mockResolvedValue([
        reimbursementWithTransaction,
      ])

      const result = await service.findByPerson(mockPerson.id, mockUserId)

      expect(result).toHaveLength(1)
      expect(result[0].personId).toBe(mockPerson.id)
      expect(result[0].transaction).toBeDefined()
    })
  })

  describe('findOne', () => {
    it('should return a reimbursement by id', async () => {
      mockPrismaService.reimbursementRequest.findFirst.mockResolvedValue(
        mockReimbursement
      )

      const result = await service.findOne(mockReimbursement.id, mockUserId)

      expect(result.id).toBe(mockReimbursement.id)
      expect(result.personName).toBe(mockPerson.name)
    })

    it('should throw NotFoundException when not found', async () => {
      mockPrismaService.reimbursementRequest.findFirst.mockResolvedValue(null)

      await expect(
        service.findOne('non-existent-id', mockUserId)
      ).rejects.toThrow(NotFoundException)
    })
  })

  describe('create', () => {
    it('should create a new reimbursement', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.person.findFirst.mockResolvedValue(mockPerson)
      mockPrismaService.reimbursementRequest.create.mockResolvedValue(
        mockReimbursement
      )

      const result = await service.create(mockUserId, {
        transactionId: mockTransaction.id,
        personId: mockPerson.id,
        amount: 30,
        note: 'Test note',
      })

      expect(result.id).toBe(mockReimbursement.id)
      // Asserted on the data written, not on the shape of the relations
      // loaded back: the latter is a rendering detail that moved when the
      // expense category joined the response.
      expect(
        mockPrismaService.reimbursementRequest.create
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            userId: mockUserId,
            transactionId: mockTransaction.id,
            personId: mockPerson.id,
            amount: 30,
            note: 'Test note',
          },
        })
      )
    })

    it('should throw NotFoundException when transaction not found', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(null)

      await expect(
        service.create(mockUserId, {
          transactionId: 'non-existent',
          personId: mockPerson.id,
          amount: 30,
        })
      ).rejects.toThrow(NotFoundException)
    })

    it('should refuse a reimbursement on an income transaction', async () => {
      // The deduction is anchored on the expense being repaid; a request on an
      // income has nothing to reduce.
      mockPrismaService.transaction.findFirst.mockResolvedValue({
        ...mockTransaction,
        amount: new Decimal(200),
        type: TransactionType.INCOME,
      })

      await expect(
        service.create(mockUserId, {
          transactionId: mockTransaction.id,
          personId: mockPerson.id,
          amount: 30,
        })
      ).rejects.toThrow(BadRequestException)
    })

    it('should refuse to owe more on an expense than it cost', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      // 40 already claimed on a 50 spending: 30 more overshoots by 20.
      mockPrismaService.reimbursementRequest.aggregate.mockResolvedValue({
        _sum: { amount: new Decimal(40) },
      })

      await expect(
        service.create(mockUserId, {
          transactionId: mockTransaction.id,
          personId: mockPerson.id,
          amount: 30,
        })
      ).rejects.toThrow(BadRequestException)

      expect(
        mockPrismaService.reimbursementRequest.create
      ).not.toHaveBeenCalled()
    })

    it('should allow debts that exactly cover the expense', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.reimbursementRequest.aggregate.mockResolvedValue({
        _sum: { amount: new Decimal(20) },
      })
      mockPrismaService.person.findFirst.mockResolvedValue(mockPerson)
      mockPrismaService.category.findFirst.mockResolvedValue(mockCategory)
      mockPrismaService.reimbursementRequest.create.mockResolvedValue(
        mockReimbursement
      )

      // 20 + 30 = 50, the whole spending. The cap is inclusive.
      await expect(
        service.create(mockUserId, {
          transactionId: mockTransaction.id,
          personId: mockPerson.id,
          amount: 30,
        })
      ).resolves.toBeDefined()
    })

    it('should throw NotFoundException when person not found', async () => {
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.person.findFirst.mockResolvedValue(null)

      await expect(
        service.create(mockUserId, {
          transactionId: mockTransaction.id,
          personId: 'non-existent',
          amount: 30,
        })
      ).rejects.toThrow(NotFoundException)
    })

    it('reads the category off the expense rather than taking one', async () => {
      // A debt carries no category of its own since phase 6, so there is no
      // category to look up and none to reject. The one it reports is the
      // expense transaction's, which is also what makes recategorising a
      // transaction move its debts with it.
      mockPrismaService.transaction.findFirst.mockResolvedValue(mockTransaction)
      mockPrismaService.person.findFirst.mockResolvedValue(mockPerson)
      mockPrismaService.reimbursementRequest.create.mockResolvedValue({
        ...mockReimbursement,
        transaction: { ...mockTransaction, category: mockCategory },
      })

      const result = await service.create(mockUserId, {
        transactionId: mockTransaction.id,
        personId: mockPerson.id,
        amount: 30,
      })

      expect(result.expenseCategoryId).toBe(mockCategory.id)
      expect(mockPrismaService.category.findFirst).not.toHaveBeenCalled()
    })
  })

  describe('update', () => {
    it('should update a reimbursement', async () => {
      const updatedReimbursement = {
        ...mockReimbursement,
        note: 'Updated note',
      }
      mockPrismaService.reimbursementRequest.findFirst.mockResolvedValue(
        mockReimbursement
      )
      mockPrismaService.reimbursementRequest.update.mockResolvedValue(
        updatedReimbursement
      )

      const result = await service.update(mockReimbursement.id, mockUserId, {
        note: 'Updated note',
      })

      expect(result.note).toBe('Updated note')
    })

    it('should throw NotFoundException when not found', async () => {
      mockPrismaService.reimbursementRequest.findFirst.mockResolvedValue(null)

      await expect(
        service.update('non-existent-id', mockUserId, { note: 'Test' })
      ).rejects.toThrow(NotFoundException)
    })
  })

  describe('delete', () => {
    it('should delete a reimbursement', async () => {
      mockPrismaService.reimbursementRequest.findFirst.mockResolvedValue(
        mockReimbursement
      )
      mockPrismaService.reimbursementRequest.deleteMany.mockResolvedValue({
        count: 1,
      })

      await service.delete(mockReimbursement.id, mockUserId)

      expect(
        mockPrismaService.reimbursementRequest.deleteMany
      ).toHaveBeenCalledWith({
        where: {
          id: mockReimbursement.id,
          userId: mockUserId,
          payments: { none: {} },
        },
      })
    })

    it('refuses to delete a debt something was already credited to', async () => {
      mockPrismaService.reimbursementRequest.findFirst.mockResolvedValue(
        mockReimbursement
      )
      mockPrismaService.reimbursementRequest.deleteMany.mockResolvedValue({
        count: 0,
      })

      await expect(
        service.delete(mockReimbursement.id, mockUserId)
      ).rejects.toThrow(BadRequestException)
    })

    it('should throw NotFoundException when not found', async () => {
      mockPrismaService.reimbursementRequest.findFirst.mockResolvedValue(null)

      await expect(
        service.delete('non-existent-id', mockUserId)
      ).rejects.toThrow(NotFoundException)
    })
  })
})
