import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { createHash, randomUUID } from 'crypto'
import { PrismaService } from '../prisma/prisma.service'
import { recordEvent, timed } from '../common/metrics'
import { CategoriesService } from '../categories/categories.service'
import { SubcategoriesService } from '../subcategories/subcategories.service'
import { AccountsService } from '../accounts/accounts.service'
import { AiSuggestionsService } from '../ai-suggestions/ai-suggestions.service'
import {
  filingCategories,
  isFilingKind,
} from '../ai-suggestions/transaction-categorizer'
import { proposeCategoryFromHistory } from '../ai-suggestions/category-rules'
import {
  FILING_HISTORY_LIMIT,
  filingHistoryOf,
} from '../ai-suggestions/filing-history'
import type { CategorizableTransaction } from '../ai-suggestions/transaction-categorizer'
import { Prisma, TransactionSource } from '../generated/prisma'
import type { Transaction, TransactionType } from '../generated/prisma'
import { LEDGER_EPSILON } from '../reimbursements/reimbursement-ledger'
import {
  buildTransactionWhere,
  type TransactionFilters,
} from './transaction-filters'
import {
  reconcileAll,
  type LedgerTransaction,
  type StagedTransaction,
} from '../bank-sync/reconciliation'
import {
  assertAmortizationMonths,
  notAnExpenseError,
  smoothingAnExceptionalError,
} from './amortization'
import type {
  CreateTransactionDto,
  FilingSuggestionDto,
  ImportAccountChoiceDto,
  ImportResultDto,
  ImportPreviewResultDto,
  UploadedTransactionDto,
  InternalDuplicateDto,
  ExternalDuplicateDto,
  ExistingTransactionDto,
} from './dto'

/**
 * Which transactions a bulk action applies to: the ids the user ticked, or the
 * filter the list was showing plus the count they were shown.
 */
/** What a row is when no category says otherwise: its sign. */
function typeBySign(amount: { toNumber(): number } | number): TransactionType {
  const value = typeof amount === 'number' ? amount : amount.toNumber()
  return value < 0 ? 'EXPENSE' : 'INCOME'
}

export type BulkSelection =
  { ids: string[] } | { filters: TransactionFilters; expectedCount: number }

/** Where an imported transaction lands, however that was decided. */
interface ImportFiling {
  categoryId: string | null
  subcategoryId: string | null
  /** The denormalized label the dashboard groups on. */
  subcategory: string | null
}

// Internal type for batch processing
interface HashData {
  index: number
  hash: string
  tx: CreateTransactionDto
  date: Date
}

// Relations included whenever transactions are read for the API. Settlements are
// only meaningful for INCOME transactions; the reimbursement details are fetched
// on demand via the settlements endpoint, so a lightweight summary is enough here.
const TRANSACTION_READ_INCLUDE = {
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
} as const

@Injectable()
export class TransactionsService {
  private readonly logger = new Logger(TransactionsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly categoriesService: CategoriesService,
    private readonly subcategoriesService: SubcategoriesService,
    private readonly accountsService: AccountsService,
    private readonly aiSuggestionsService: AiSuggestionsService
  ) {}

  /**
   * Compute the v2 hash for a transaction. Uses the Account FK (`accountId`)
   * rather than the legacy `account` string. Matches the formula used by the
   * rehash migration script (`backend/src/scripts/rehash-transactions.ts`).
   *
   * The optional `uniqueKey` is appended after `description` and serves two
   * purposes:
   *   - `force-...` random nonce for `forceImport` mode (caller-generated).
   *   - `:N` deterministic suffix backfilled into existing duplicate rows.
   */
  private computeHash(
    userId: string,
    date: Date,
    amount: number,
    accountId: string,
    description: string,
    uniqueKey?: string
  ): string {
    const base = `${userId}|${date.toISOString()}|${amount}|${accountId}|${description}`
    const data = uniqueKey ? `${base}|${uniqueKey}` : base
    return createHash('sha256').update(data).digest('hex')
  }

  private generateUniqueKey(): string {
    return `force-${Date.now()}-${randomUUID().slice(0, 8)}`
  }

  /**
   * Resolve every `Compte` label in an import to an account, opening the ones
   * that do not exist yet.
   *
   * Keyed by the label the export used, not by the account's current name:
   * those diverge the moment the user renames an account, and resolving by
   * name is what used to create a second account beside the first.
   */
  private async resolveImportAccounts(
    userId: string,
    transactions: CreateTransactionDto[],
    choices: ImportAccountChoiceDto[] = []
  ): Promise<Map<string, string>> {
    const labels = [...new Set(transactions.map(tx => tx.account))]
    const chosen = new Map(choices.map(c => [c.label, c.accountId]))
    const byLabel = new Map<string, string>()

    // Sequential on purpose: two labels resolving at once can both find no
    // account and both create one, and only one of them survives the unique
    // constraint.
    for (const label of labels) {
      const resolved = await this.accountsService.resolveByImportLabel(
        userId,
        label,
        chosen.get(label)
      )
      byLabel.set(label, resolved.account.id)
    }

    return byLabel
  }

  /**
   * The same question for a preview, which writes nothing: a label with no
   * account keeps a stand-in id. No stored row can carry it, so its rows read
   * as new — which is what they are — and leaving the preview leaves no empty
   * account behind.
   *
   * `created` names those labels, so the preview can say what the import is
   * about to open.
   */
  private async previewImportAccounts(
    userId: string,
    transactions: CreateTransactionDto[],
    choices: ImportAccountChoiceDto[] = []
  ): Promise<{ byLabel: Map<string, string>; created: string[] }> {
    const labels = [...new Set(transactions.map(tx => tx.account))]
    const known = await this.accountsService.findByImportLabels(userId, labels)
    const chosen = new Map(choices.map(c => [c.label, c.accountId]))
    const byLabel = new Map<string, string>()
    const created: string[] = []

    for (const label of labels) {
      const account = known.get(label)
      const choice = chosen.get(label)
      if (account) {
        byLabel.set(label, account.id)
      } else if (choice) {
        byLabel.set(
          label,
          (await this.accountsService.findOne(userId, choice)).id
        )
      } else {
        byLabel.set(label, `new:${label}`)
        created.push(label)
      }
    }

    return { byLabel, created }
  }

  /**
   * Compute hashes for all transactions in memory (no DB queries).
   *
   * Requires `accountIdByName` to be pre-populated by the caller — the caller
   * MUST upsert every unique account name before calling this so that every
   * `tx.account` resolves to an id. Missing ids throw.
   */
  private computeHashesWithData(
    userId: string,
    transactions: CreateTransactionDto[],
    accountIdByName: Map<string, string>
  ): HashData[] {
    return transactions.map((tx, index) => {
      const accountId = accountIdByName.get(tx.account)
      if (!accountId) {
        throw new Error(
          `Account upsert did not return an id for "${tx.account}". ` +
            'Caller must upsert all accounts before computing hashes.'
        )
      }
      return {
        index,
        hash: this.computeHash(
          userId,
          new Date(tx.date),
          tx.amount,
          accountId,
          tx.description
        ),
        tx,
        date: new Date(tx.date),
      }
    })
  }

  /**
   * Convert HashData to UploadedTransactionDto for API response
   */
  private toUploadedDto(data: HashData): UploadedTransactionDto {
    return {
      index: data.index,
      date: data.tx.date,
      description: data.tx.description,
      amount: data.tx.amount,
      account: data.tx.account,
      category: data.tx.category,
      type: data.tx.type,
      ...(data.tx.subcategory && { subcategory: data.tx.subcategory }),
      ...(data.tx.note && { note: data.tx.note }),
    }
  }

  /**
   * Convert DB Transaction to ExistingTransactionDto for API response.
   * Requires `accountRef` to be included in the originating query.
   */
  private toExistingDto(
    tx: Transaction & {
      category?: { name: string } | null
      accountRef: { name: string }
    }
  ): ExistingTransactionDto {
    return {
      id: tx.id,
      date: tx.date.toISOString(),
      description: tx.description,
      amount: Number(tx.amount),
      account: tx.accountRef.name,
      type: tx.type,
      createdAt: tx.createdAt.toISOString(),
      ...(tx.category?.name && { categoryName: tx.category.name }),
      ...(tx.subcategory && { subcategory: tx.subcategory }),
      ...(tx.note && { note: tx.note }),
    }
  }

  async findAllByUser(
    userId: string,
    filters?: {
      type?: TransactionType
      startDate?: Date
      endDate?: Date
      categoryId?: string
    }
  ): Promise<Transaction[]> {
    return this.prisma.transaction.findMany({
      where: {
        userId,
        ...(filters?.type && { type: filters.type }),
        ...(filters?.categoryId && { categoryId: filters.categoryId }),
        ...(filters?.startDate &&
          filters?.endDate && {
            date: {
              gte: filters.startDate,
              lte: filters.endDate,
            },
          }),
      },
      include: TRANSACTION_READ_INCLUDE,
      orderBy: { date: 'desc' },
    })
  }

  /**
   * The expenses on which this person — or anyone — is still owed
   * something. « Still owed » is the ledger's word, not a column's: the
   * same arithmetic as `derivedStatusOf`, run in SQL so a where clause can
   * name the rows. Scoped to the user before anything else.
   */
  private async openDebtTransactionIds(
    userId: string,
    personId?: string
  ): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ transactionId: string }[]>`
      SELECT DISTINCT r.transaction_id AS "transactionId"
      FROM app.reimbursement_requests r
      WHERE r.user_id = ${userId}
        ${personId ? Prisma.sql`AND r.person_id = ${personId}` : Prisma.empty}
        AND r.amount - COALESCE((
          SELECT SUM(p.amount) FROM app.reimbursement_payments p
          WHERE p.reimbursement_id = r.id
        ), 0) > ${LEDGER_EPSILON}
    `
    return rows.map(row => row.transactionId)
  }

  /**
   * The where clause for a filter, with whatever the pure builder cannot
   * know resolved first. The list and the bulk action both come through
   * here, so « everything matching the filter » means the same rows to both.
   */
  private async whereFor(
    userId: string,
    filters?: TransactionFilters
  ): Promise<Prisma.TransactionWhereInput> {
    const resolved = filters?.reimbursement?.open
      ? {
          openDebtTransactionIds: await this.openDebtTransactionIds(
            userId,
            filters.reimbursement.personId
          ),
        }
      : {}
    return buildTransactionWhere(userId, filters, resolved)
  }

  async findAllByUserPaginated(
    userId: string,
    pagination: { page: number; limit: number },
    filters?: TransactionFilters,
    sort?: { by: 'date' | 'amount'; order: 'asc' | 'desc' }
  ): Promise<{ data: Transaction[]; total: number }> {
    const where = await this.whereFor(userId, filters)

    // The id tiebreak keeps pagination stable: many rows share a date (or an
    // amount), and without it the same row can appear on two pages.
    const orderBy: Prisma.TransactionOrderByWithRelationInput[] = [
      sort ? { [sort.by]: sort.order } : { date: 'desc' },
      { id: 'desc' },
    ]

    const [data, total] = await Promise.all([
      this.prisma.transaction.findMany({
        where,
        include: TRANSACTION_READ_INCLUDE,
        orderBy,
        skip: (pagination.page - 1) * pagination.limit,
        take: pagination.limit,
      }),
      this.prisma.transaction.count({ where }),
    ])

    return { data, total }
  }

  async findOne(id: string, userId: string): Promise<Transaction> {
    const transaction = await this.prisma.transaction.findFirst({
      where: { id, userId },
      include: TRANSACTION_READ_INCLUDE,
    })

    if (!transaction) {
      throw new NotFoundException(`Transaction with ID ${id} not found`)
    }

    return transaction
  }

  /**
   * Rows the bank sync already wrote that this import would write again.
   *
   * The hash cannot see them. It is computed over the description, and the two
   * sources word the same transaction differently — `CB Protiming` against
   * `CARTE 31/08/24 PROTIMING CB*7962` — so a synced month re-imported from an
   * export arrives looking entirely new. Measured on real rows, wrong every
   * time.
   *
   * So the comparison is the matcher's: same account, same amount to the cent,
   * a date within three days, and the label to confirm. Only rows carrying a
   * bank reference are offered as candidates; everything else is the hash's
   * job, and matching a CSV row against another CSV row on amount and date
   * alone would invent duplicates that are not there.
   *
   * Returns the index of each incoming transaction that already exists,
   * against the row it duplicates.
   */
  private async findSyncedDuplicates(
    userId: string,
    candidates: { index: number; tx: CreateTransactionDto; date: Date }[],
    accountIdByName: Map<string, string>
  ): Promise<Map<number, Transaction & { accountRef: { name: string } }>> {
    if (candidates.length === 0) return new Map()

    const accountIds = [...new Set(accountIdByName.values())]
    const dates = candidates.map(c => c.date.getTime())
    // The window is widened by the matcher's own tolerance, so a transaction
    // the two sources date three days apart is still compared.
    const margin = 4 * 86_400_000
    const synced = await this.prisma.transaction.findMany({
      where: {
        userId,
        accountId: { in: accountIds },
        externalId: { not: null },
        date: {
          gte: new Date(Math.min(...dates) - margin),
          lte: new Date(Math.max(...dates) + margin),
        },
      },
      include: { category: true, accountRef: { select: { name: true } } },
    })
    if (synced.length === 0) return new Map()

    const ledger: LedgerTransaction[] = synced.map(row => ({
      id: row.id,
      accountId: row.accountId,
      date: row.date.toISOString().slice(0, 10),
      amount: Number(row.amount),
      description: row.description,
      externalId: row.externalId,
    }))

    // The account an incoming row belongs to is known outright, so it is used
    // as its own identifier: the matcher then restricts candidates to that
    // account without a mapping having to be inferred.
    const incoming: StagedTransaction[] = candidates.map(({ tx, date }) => ({
      externalAccountId: accountIdByName.get(tx.account) ?? '',
      externalId: null,
      date: date.toISOString().slice(0, 10),
      amount: tx.amount,
      label: tx.description,
    }))
    const identity: Record<string, string> = {}
    for (const accountId of accountIds) identity[accountId] = accountId

    const verdicts = reconcileAll(incoming, ledger, {
      candidates: 'linked',
      accountIdByExternalAccountId: identity,
    })

    const byId = new Map(synced.map(row => [row.id, row]))
    const found = new Map<
      number,
      Transaction & { accountRef: { name: string } }
    >()
    verdicts.forEach((verdict, position) => {
      if (verdict.kind !== 'matched') return
      const candidate = candidates[position]
      const row = byId.get(verdict.transactionId)
      if (candidate && row) found.set(candidate.index, row)
    })
    return found
  }

  /**
   * Preview import with batch hash lookups for better performance.
   * Reduces N DB queries to 1 single query.
   */
  async previewImport(
    userId: string,
    transactions: CreateTransactionDto[],
    accountChoices?: ImportAccountChoiceDto[]
  ): Promise<ImportPreviewResultDto> {
    if (transactions.length === 0) {
      return {
        newCount: 0,
        internalDuplicateCount: 0,
        externalDuplicateCount: 0,
        total: 0,
        internalDuplicates: [],
        externalDuplicates: [],
        newAccounts: [],
      }
    }

    // 1. Resolve account labels to ids for hashing: the hash formula depends
    //    on accountId, not on the legacy `account` string. Read-only.
    const { byLabel: accountIdByName, created: newAccounts } =
      await this.previewImportAccounts(userId, transactions, accountChoices)

    // 2. Compute all hashes in memory (no DB queries)
    const hashesData = this.computeHashesWithData(
      userId,
      transactions,
      accountIdByName
    )

    // 2. Detect INTERNAL duplicates (same hash in this batch)
    const hashToIndices = new Map<string, number[]>()
    for (const { index, hash } of hashesData) {
      const existing = hashToIndices.get(hash) || []
      existing.push(index)
      hashToIndices.set(hash, existing)
    }

    // 3. Collect unique hashes for DB query
    const uniqueHashes = [...hashToIndices.keys()]

    // 4. ONE SINGLE query to check existence in DB
    const existingInDb = await this.prisma.transaction.findMany({
      where: {
        hash: { in: uniqueHashes },
        userId,
      },
      include: { category: true, accountRef: { select: { name: true } } },
    })
    const existingHashSet = new Set(existingInDb.map(t => t.hash))
    const existingByHash = new Map(existingInDb.map(t => [t.hash, t]))

    // 5. What the hash cannot see: rows the sync already wrote.
    //
    // Only the transactions the hash called new are offered — a row already
    // recognised as an exact duplicate needs no second opinion.
    const notFoundByHash = hashesData.filter(
      data => !existingHashSet.has(data.hash)
    )
    const syncedDuplicates = await this.findSyncedDuplicates(
      userId,
      notFoundByHash,
      accountIdByName
    )

    // 6. Build results
    const internalDuplicates: InternalDuplicateDto[] = []
    const externalDuplicates: ExternalDuplicateDto[] = []
    let newCount = 0

    for (const [hash, indices] of hashToIndices) {
      const txsData = indices
        .map(i => hashesData[i])
        .filter((d): d is HashData => d !== undefined)

      // Case: EXTERNAL duplicate (exists in DB)
      if (existingHashSet.has(hash)) {
        const existing = existingByHash.get(hash)!
        for (const data of txsData) {
          externalDuplicates.push({
            hash,
            uploaded: this.toUploadedDto(data),
            existing: this.toExistingDto(existing),
          })
        }
        continue
      }

      // Case: EXTERNAL duplicate the sync wrote. Reported in the same shape as
      // a hash duplicate, so the review the user already knows covers it.
      const synced = indices
        .map(index => syncedDuplicates.get(index))
        .find(row => row !== undefined)
      if (synced) {
        for (const data of txsData) {
          externalDuplicates.push({
            hash,
            uploaded: this.toUploadedDto(data),
            existing: this.toExistingDto(synced),
          })
        }
        continue
      }

      // Case: INTERNAL duplicate (>1 occurrence of same hash)
      if (indices.length > 1) {
        internalDuplicates.push({
          hash,
          indices,
          transactions: txsData.map(d => this.toUploadedDto(d)),
        })
        continue
      }

      // Case: New unique transaction
      newCount++
    }

    return {
      newCount,
      internalDuplicateCount: internalDuplicates.length,
      externalDuplicateCount: externalDuplicates.length,
      total: transactions.length,
      internalDuplicates,
      externalDuplicates,
      newAccounts,
    }
  }

  /**
   * Import transactions with batch operations for better performance.
   * Reduces N*3 DB queries to ~4 queries total.
   * @param importHistoryId - Optional import history ID to link transactions
   */
  async importTransactions(
    userId: string,
    transactions: CreateTransactionDto[],
    importHistoryId?: string,
    accountChoices?: ImportAccountChoiceDto[]
  ): Promise<ImportResultDto> {
    if (transactions.length === 0) {
      return { imported: 0, duplicates: 0, total: 0 }
    }
    const { result, durationMs } = await timed('import', 'csv import', () =>
      this.performImport(userId, transactions, importHistoryId, accountChoices)
    )
    recordEvent(this.logger, 'csv_import', {
      userId,
      rows: transactions.length,
      forced: transactions.filter(tx => tx.forceImport).length,
      imported: result.imported,
      duplicates: result.duplicates,
      durationMs,
    })
    return result
  }

  private async performImport(
    userId: string,
    transactions: CreateTransactionDto[],
    importHistoryId?: string,
    accountChoices?: ImportAccountChoiceDto[]
  ): Promise<ImportResultDto> {
    // 1. Separate normal transactions from forceImport ones
    const normalTxs: CreateTransactionDto[] = []
    const forcedTxs: CreateTransactionDto[] = []

    for (const tx of transactions) {
      if (tx.forceImport) {
        forcedTxs.push(tx)
      } else {
        normalTxs.push(tx)
      }
    }

    // 2. Upsert accounts upfront so we can resolve account names to ids for
    //    hashing. The hash formula depends on accountId, not the legacy
    //    `account` string, so the Account rows must exist before hashing.
    const accountIdByName = await this.resolveImportAccounts(
      userId,
      transactions,
      accountChoices
    )

    // 3. Compute hashes and batch lookup duplicates for normal transactions
    const hashesData = this.computeHashesWithData(
      userId,
      normalTxs,
      accountIdByName
    )
    const uniqueHashes = [...new Set(hashesData.map(h => h.hash))]

    const existingHashes = new Set(
      (
        await this.prisma.transaction.findMany({
          where: { hash: { in: uniqueHashes }, userId },
          select: { hash: true },
        })
      ).map(t => t.hash)
    )

    // 4. Filter non-duplicates (keep only first occurrence of each hash)
    const seenHashes = new Set<string>()
    const survivedHash: HashData[] = []

    for (const data of hashesData) {
      if (!existingHashes.has(data.hash) && !seenHashes.has(data.hash)) {
        survivedHash.push(data)
        seenHashes.add(data.hash)
      }
    }

    // 4b. Drop what the sync already wrote.
    //
    // The hash is blind to it: it covers the description, and an export words a
    // transaction differently from the bank. Without this, importing a month
    // already synced duplicates it in full — and the duplicate carries no bank
    // reference, so nothing downstream would ever reconcile the two.
    //
    // The row is left exactly as it is. It may already carry a category, a
    // tag, a reimbursement; the import has nothing to add that is worth the
    // risk of overwriting any of it.
    const syncedDuplicates = await this.findSyncedDuplicates(
      userId,
      survivedHash,
      accountIdByName
    )
    const toImport = survivedHash.filter(
      data => !syncedDuplicates.has(data.index)
    )

    const duplicates = hashesData.length - toImport.length

    // 5. Prepare forced transactions (with uniqueKey for unique hash)
    const forcedData = forcedTxs.map(tx => {
      const accountId = accountIdByName.get(tx.account)
      if (!accountId) {
        throw new Error(
          `Account upsert did not return an id for "${tx.account}".`
        )
      }
      return {
        tx,
        date: new Date(tx.date),
        hash: this.computeHash(
          userId,
          new Date(tx.date),
          tx.amount,
          accountId,
          tx.description,
          this.generateUniqueKey()
        ),
      }
    })

    // 5. Batch create/fetch all categories
    const allTxsToImport = [...toImport.map(t => t.tx), ...forcedTxs]

    if (allTxsToImport.length === 0) {
      return { imported: 0, duplicates, total: transactions.length }
    }

    // 5. Decide where each transaction is filed.
    //
    // Two ways, chosen by the user. By default the file's own categories are
    // adopted and created as needed, which is how imports have always worked.
    // Turned off, the export's taxonomy is ignored entirely — it drifts from
    // the user's own and spawns near-duplicates like "Achats & Shopping"
    // beside "Achats et Shopping" — and the model places each transaction
    // among the categories that already exist, creating none.
    const preferences = await this.prisma.filterPreferences.findUnique({
      where: { userId },
      select: { importCategoriesFromFile: true },
    })
    // Absent preferences mean a user who never opened the setting, and the
    // long-standing behaviour is to trust the file.
    const useFileCategories = preferences?.importCategoriesFromFile ?? true

    const filingOf = useFileCategories
      ? await this.filingFromFile(userId, allTxsToImport)
      : await this.filingFromModel(userId, allTxsToImport)

    // Note: accountIdByName was already built upfront (step 2). Reuse the
    // resolver here for the createMany payload.
    const resolveAccountId = (name: string): string => {
      const id = accountIdByName.get(name)
      if (!id) {
        throw new Error(
          `Account upsert did not return an id for "${name}". ` +
            'This indicates a critical inconsistency between the upserted ' +
            'accounts and the imported transactions.'
        )
      }
      return id
    }

    // 6. Bulk insert with createMany.
    //
    // `source` is written out even though the column defaults to it. The
    // default exists to backfill the rows that predate the bank sync; relying
    // on it here would leave the one path that definitely produces CSV rows
    // saying nothing about where its rows come from.
    const dataToCreate = [
      ...toImport.map(({ hash, date, tx }, offset) => {
        const filing = filingOf(offset)
        return {
          userId,
          accountId: resolveAccountId(tx.account),
          categoryId: filing.categoryId,
          subcategoryId: filing.subcategoryId,
          importHistoryId: importHistoryId ?? null,
          hash,
          date,
          description: tx.description,
          amount: tx.amount,
          type: tx.type,
          subcategory: filing.subcategory,
          note: tx.note ?? null,
          isPointed: tx.isPointed ?? false,
          source: TransactionSource.BANKIN_CSV,
        }
      }),
      ...forcedData.map(({ hash, date, tx }, offset) => {
        const filing = filingOf(toImport.length + offset)
        return {
          userId,
          accountId: resolveAccountId(tx.account),
          categoryId: filing.categoryId,
          subcategoryId: filing.subcategoryId,
          importHistoryId: importHistoryId ?? null,
          hash,
          date,
          description: tx.description,
          amount: tx.amount,
          type: tx.type,
          subcategory: filing.subcategory,
          note: tx.note ?? null,
          isPointed: tx.isPointed ?? false,
          source: TransactionSource.BANKIN_CSV,
        }
      }),
    ]

    await this.prisma.transaction.createMany({
      data: dataToCreate,
      skipDuplicates: true,
    })

    return {
      imported: dataToCreate.length,
      duplicates,
      total: transactions.length,
    }
  }

  /**
   * Update a transaction. The type follows the category: filing a row under
   * a transfer category is what turns it into a transfer, and filing it back
   * under an expense or income category (or unfiling it) gives it the type
   * its sign says. That is the only way a row ever changes type.
   *
   * `amortizationMonths` smooths an expense over that many months (2 to 60),
   * null stops smoothing it. Only an expense is smoothed, and never one that
   * carries an exceptional tag: the row is an episode or a smoothed cost of
   * everyday life, not both.
   */
  async update(
    id: string,
    userId: string,
    data: {
      note?: string
      /** Null sends the transaction back to "à classer". */
      categoryId?: string | null
      subcategoryId?: string | null
      isPointed?: boolean
      /** Null stops smoothing the transaction. */
      amortizationMonths?: number | null
    }
  ): Promise<Transaction> {
    if (
      data.amortizationMonths !== undefined &&
      data.amortizationMonths !== null
    ) {
      assertAmortizationMonths(data.amortizationMonths)
    }

    const current = await this.findOne(id, userId) // Verify ownership

    // Build update data, handling subcategoryId explicitly
    const updateData: {
      note?: string
      categoryId?: string | null
      subcategoryId?: string | null
      subcategory?: string | null
      isPointed?: boolean
      type?: TransactionType
      amortizationMonths?: number | null
    } = {}

    if (data.note !== undefined) updateData.note = data.note
    if (data.isPointed !== undefined) updateData.isPointed = data.isPointed
    if (data.amortizationMonths !== undefined) {
      updateData.amortizationMonths = data.amortizationMonths
    }

    if (data.categoryId === null) {
      updateData.categoryId = null
      updateData.subcategoryId = null
      updateData.subcategory = null
      if (current.type === 'TRANSFER') {
        updateData.type = typeBySign(current.amount)
      }
    } else if (data.categoryId !== undefined) {
      const category = await this.prisma.category.findFirst({
        where: { id: data.categoryId, userId },
      })
      if (!category) {
        throw new NotFoundException(
          `Category with ID ${data.categoryId} not found`
        )
      }
      updateData.categoryId = category.id
      if (category.type !== current.type) updateData.type = category.type
    }

    // Handle subcategoryId - update both the FK and the string field
    if (data.subcategoryId !== undefined && data.categoryId !== null) {
      updateData.subcategoryId = data.subcategoryId

      // Also update the subcategory string for backward compatibility
      if (data.subcategoryId) {
        const subcategory = await this.prisma.subcategory.findUnique({
          where: { id: data.subcategoryId },
        })
        updateData.subcategory = subcategory?.name ?? null
      } else {
        updateData.subcategory = null
      }
    }

    await this.assertSmoothable(current, updateData, data.amortizationMonths)

    const updated = await this.prisma.transaction.update({
      where: { id },
      data: updateData,
      include: {
        category: true,
        subcategoryRef: true,
        accountRef: { select: { name: true } },
      },
    })
    return updated
  }

  /**
   * Refuse a smoothing the framework does not allow, once the update is known.
   *
   * Checked whenever the row will be smoothed after the update and either the
   * smoothing or the type changes: smoothing a row, or filing a smoothed row
   * under an income or transfer category. The exceptional tags only matter
   * when the smoothing itself is being set, since this endpoint never touches
   * tags (the tags service guards the other direction).
   */
  private async assertSmoothable(
    current: Transaction,
    updateData: { type?: TransactionType },
    requested: number | null | undefined
  ): Promise<void> {
    const months =
      requested !== undefined ? requested : current.amortizationMonths
    if (months === null) return
    if (requested === undefined && updateData.type === undefined) return

    const type = updateData.type ?? current.type
    if (type !== 'EXPENSE' || current.amount.toNumber() >= 0) {
      throw notAnExpenseError()
    }

    if (requested === undefined) return
    const exceptional = await this.prisma.transactionTag.findMany({
      where: { transactionId: current.id, tag: { isExceptional: true } },
      select: { tag: { select: { name: true } } },
    })
    if (exceptional.length > 0) {
      throw smoothingAnExceptionalError(exceptional.map(t => t.tag.name))
    }
  }

  /**
   * Move a batch of transactions to a category, and/or point them.
   *
   * A transaction's subcategory belongs to exactly one category, and nothing in
   * the database enforces the pair — so writing `categoryId` alone used to leave
   * the old subcategory attached to a category it does not belong to. That is
   * not a harmless inconsistency: the dashboard groups on the denormalized
   * `subcategory` label, so those rows show up under a heading that does not
   * exist in the category they now claim. Five rows in production were in that
   * state before this was fixed.
   *
   * There is no correct default here, which is why the caller has to say:
   * passing `subcategoryId` files everything under it, passing `null` (or
   * omitting it) clears the subcategory rather than leaving a stale one.
   *
   * The selection is either an explicit list of ids, or the same filter the
   * list view is showing — the latter so "apply to all 412 results" does not
   * have to ship 412 ids, and does not silently stop at the fifty on screen.
   * A filtered selection carries the count the user was shown and is refused if
   * the database disagrees: the operation has no undo, so acting on more rows
   * than were on screen is worse than failing.
   */
  /** What a transaction is filed under, once decided. */
  private static readonly UNFILED = {
    categoryId: null,
    subcategoryId: null,
    subcategory: null,
  } as const

  /**
   * File each transaction under the category the file names, when the user
   * has it. Categories are the catalogue's and are never created from a
   * name; a heading the user does not have leaves the transaction unfiled.
   * Subcategories are still adopted from the file, inside a category the
   * user owns, with that category's default attributes.
   */
  private async filingFromFile(
    userId: string,
    transactions: CreateTransactionDto[]
  ): Promise<(index: number) => ImportFiling> {
    const categories = await this.categoriesService.findManyByName(
      userId,
      transactions.map(tx => ({ name: tx.category, type: tx.type }))
    )
    const categoryByName = new Map(categories.map(c => [c.name, c]))

    const { subcategories } = await this.subcategoriesService.findOrCreateMany(
      userId,
      transactions
        .filter(tx => tx.subcategory && tx.subcategory.trim())
        .filter(tx => categoryByName.has(tx.category))
        .map(tx => ({
          categoryId: categoryByName.get(tx.category)!.id,
          name: tx.subcategory!,
        }))
    )
    const subcategoryByKey = new Map(
      subcategories.map(s => [`${s.categoryId}|${s.name}`, s])
    )

    // Fire-and-forget: a subcategory just adopted from the file has no icon
    // yet. Categories never do without one any more.
    const subsWithoutIcons = subcategories.filter(s => !s.icon)
    if (subsWithoutIcons.length > 0) {
      void this.aiSuggestionsService.generateAndSaveIcons(
        userId,
        [],
        subsWithoutIcons.map(s => ({ id: s.id, name: s.name }))
      )
    }

    return (index: number): ImportFiling => {
      const tx = transactions[index]
      if (!tx) return TransactionsService.UNFILED
      const category = categoryByName.get(tx.category)
      if (!category) return TransactionsService.UNFILED
      const subcategory =
        tx.subcategory && tx.subcategory.trim()
          ? subcategoryByKey.get(`${category.id}|${tx.subcategory}`)
          : undefined
      return {
        categoryId: category.id,
        subcategoryId: subcategory?.id ?? null,
        subcategory: tx.subcategory ?? null,
      }
    }
  }

  /**
   * The opt-in behaviour: place each transaction among the categories the user
   * already has, and create nothing.
   *
   * Never fatal. An import that lands unfiled is recoverable in a click; one
   * that fails because the model was unavailable is not.
   */
  private async filingFromModel(
    userId: string,
    transactions: CreateTransactionDto[]
  ): Promise<(index: number) => ImportFiling> {
    const [categories, subcategories] = await Promise.all([
      this.prisma.category.findMany({
        where: { userId },
        select: { id: true, name: true, type: true, catalogKey: true },
      }),
      this.prisma.subcategory.findMany({
        where: { userId },
        select: {
          id: true,
          name: true,
          categoryId: true,
          catalogKey: true,
          nature: true,
          rhythm: true,
        },
      }),
    ])

    let assignments: Awaited<
      ReturnType<AiSuggestionsService['categorizeTransactions']>
    > = []
    try {
      // Transfers are never sent to the model: nothing to file, see
      // `FilingKind`. Their index is simply absent from the assignments.
      const toFile: CategorizableTransaction[] = []
      transactions.forEach((tx, index) => {
        if (isFilingKind(tx.type)) {
          toFile.push({
            index,
            description: tx.description,
            amount: tx.amount,
            type: tx.type,
          })
        }
      })
      assignments = await this.aiSuggestionsService.categorizeTransactions(
        toFile,
        filingCategories(categories),
        subcategories
      )
    } catch (error) {
      this.logger.error('Categorization failed; importing unfiled', error)
    }

    const byIndex = new Map(assignments.map(a => [a.index, a]))

    const usedCategoryIds = new Set(assignments.map(a => a.categoryId))
    if (usedCategoryIds.size > 0) {
      const withoutIcons = await this.prisma.category.findMany({
        where: { userId, id: { in: [...usedCategoryIds] }, icon: null },
        select: { id: true, name: true },
      })
      if (withoutIcons.length > 0) {
        void this.aiSuggestionsService.generateAndSaveIcons(
          userId,
          withoutIcons,
          []
        )
      }
    }

    return (index: number): ImportFiling => {
      const assignment = byIndex.get(index)
      if (!assignment) return TransactionsService.UNFILED
      return {
        categoryId: assignment.categoryId,
        subcategoryId: assignment.subcategoryId,
        subcategory: assignment.subcategoryName,
      }
    }
  }

  /**
   * The category this user already gave to the same merchant, to propose when
   * they file one more operation of it. Their own ledger only, and never the
   * model. One earlier filing is enough — an import wants three before it
   * files on its own, but here the user still decides — as long as it wins
   * over half of the similar operations. Only a catalogue category: the ones
   * from before it take no new filing.
   */
  async filingSuggestion(
    id: string,
    userId: string
  ): Promise<FilingSuggestionDto | null> {
    const transaction = await this.prisma.transaction.findFirst({
      where: { id, userId },
      select: { description: true, amount: true },
    })
    if (!transaction) {
      throw new NotFoundException(`Transaction with ID ${id} not found`)
    }
    const type = Number(transaction.amount) < 0 ? 'EXPENSE' : 'INCOME'

    const [categories, subcategories, filed] = await Promise.all([
      this.prisma.category.findMany({
        where: { userId, type, catalogKey: { not: null } },
        select: { id: true, name: true, catalogKey: true },
      }),
      this.prisma.subcategory.findMany({
        where: { userId },
        select: { id: true, name: true, catalogKey: true },
      }),
      this.prisma.transaction.findMany({
        where: { userId, type, categoryId: { not: null }, id: { not: id } },
        select: {
          description: true,
          type: true,
          categoryId: true,
          subcategoryId: true,
        },
        // Recent habits over old ones.
        orderBy: { date: 'desc' },
        take: FILING_HISTORY_LIMIT,
      }),
    ])

    const match = proposeCategoryFromHistory(
      transaction.description,
      type,
      filingHistoryOf(filed, categories, subcategories),
      { minimumMatches: 1, minimumConfidence: 0.51 }
    )
    return (
      match && {
        categoryId: match.categoryId,
        subcategoryId: match.subcategoryId,
        matches: match.matches,
      }
    )
  }

  async bulkUpdate(
    userId: string,
    selection: BulkSelection,
    data: {
      categoryId?: string
      subcategoryId?: string | null
      isPointed?: boolean
    }
  ): Promise<{ updated: number }> {
    const updateData: {
      categoryId?: string
      subcategoryId?: string | null
      subcategory?: string | null
      isPointed?: boolean
      type?: TransactionType
    } = {}

    if (data.isPointed !== undefined) updateData.isPointed = data.isPointed

    if (data.categoryId !== undefined) {
      const category = await this.prisma.category.findFirst({
        where: { id: data.categoryId, userId },
      })
      if (!category) {
        throw new NotFoundException(
          `Category with ID ${data.categoryId} not found`
        )
      }
      updateData.categoryId = data.categoryId
      // The type follows the category, for the whole batch at once.
      updateData.type = category.type

      if (data.subcategoryId) {
        // Scoped to the target category, so a subcategory belonging to another
        // one cannot be attached even if the caller asks for it.
        const subcategory = await this.prisma.subcategory.findFirst({
          where: {
            id: data.subcategoryId,
            userId,
            categoryId: data.categoryId,
          },
        })
        if (!subcategory) {
          throw new NotFoundException(
            `Subcategory with ID ${data.subcategoryId} not found in category ${data.categoryId}`
          )
        }
        updateData.subcategoryId = subcategory.id
        updateData.subcategory = subcategory.name
      } else {
        updateData.subcategoryId = null
        updateData.subcategory = null
      }
    } else if (data.subcategoryId !== undefined) {
      // Without a target category there is nothing to validate the subcategory
      // against: each row could sit in a different category, and only some of
      // them would accept it.
      throw new BadRequestException(
        'A subcategory can only be set together with its category'
      )
    }

    // Both branches scope to the user, so nothing outside their data is ever
    // reachable — by id or by filter.
    let where: Prisma.TransactionWhereInput
    if ('ids' in selection) {
      where = { id: { in: selection.ids }, userId }
    } else {
      where = await this.whereFor(userId, selection.filters)
      const actual = await this.prisma.transaction.count({ where })
      if (actual !== selection.expectedCount) {
        throw new BadRequestException(
          `Selection changed: ${selection.expectedCount} transactions were shown, ${actual} match now. Refresh and try again.`
        )
      }
    }

    // A smoothed row stays an expense: filing it under an income or transfer
    // category would leave a smoothing on something no longer smoothable.
    if (updateData.type !== undefined && updateData.type !== 'EXPENSE') {
      const smoothed = await this.prisma.transaction.count({
        where: { AND: [where, { amortizationMonths: { not: null } }] },
      })
      if (smoothed > 0) throw notAnExpenseError()
    }

    const result = await this.prisma.transaction.updateMany({
      where,
      data: updateData,
    })

    return { updated: result.count }
  }

  async delete(id: string, userId: string): Promise<Transaction> {
    await this.findOne(id, userId) // Verify ownership

    const deleted = await this.prisma.transaction.delete({
      where: { id },
    })
    return deleted
  }
}
