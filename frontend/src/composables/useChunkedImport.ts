/**
 * Composable for chunked transaction imports.
 * Handles large imports (>1000 transactions) by:
 * 1. Pre-deduplicating internal duplicates client-side
 * 2. Chunking into 200-transaction batches
 * 3. Automatic retry with exponential backoff
 * 4. Consolidating responses
 */

import { ref } from 'vue'
import { api } from '@/lib/api'
import { computeAllHashes } from '@/lib/hashUtils'
import type {
  ImportTransactionDto,
  ImportAccountChoiceDto,
  ImportPreviewResultDto,
  ImportResultDto,
  InternalDuplicateDto,
  ExternalDuplicateDto,
  UploadedTransactionDto,
} from '@/lib/api'

// Constants
const CHUNK_SIZE = 200 // ~50KB per chunk (well under 100KB limit)
const MAX_RETRIES = 3
const RETRY_DELAY_MS = 1000 // Exponential backoff: 1s, 2s, 4s

// Types
export interface ChunkProgress {
  phase: 'idle' | 'hashing' | 'previewing' | 'importing' | 'done' | 'error'
  totalChunks: number
  completedChunks: number
  percent: number
  message: string
  error?: {
    chunkIndex: number
    message: string
    retryCount: number
  }
}

export interface ConsolidatedPreview {
  newCount: number
  internalDuplicateCount: number
  externalDuplicateCount: number
  total: number
  internalDuplicates: InternalDuplicateDto[]
  externalDuplicates: ExternalDuplicateDto[]
}

export class PartialImportError extends Error {
  constructor(
    public details: {
      imported: number
      duplicates: number
      total: number
      failedAtChunk: number
      chunksCompleted: number
      chunksTotal: number
      lastError: Error
    }
  ) {
    super(
      `Import interrompu au lot ${details.failedAtChunk + 1}/${details.chunksTotal}`
    )
    this.name = 'PartialImportError'
  }
}

interface PreDeduplicationResult {
  deduplicated: ImportTransactionDto[]
  internalDuplicates: InternalDuplicateDto[]
  /** For each deduplicated row, where the file has it. */
  originalIndices: number[]
}

/**
 * Sleep utility for retry delays
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Split array into chunks of specified size
 */
function chunkArray<T>(array: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size))
  }
  return chunks
}

/**
 * Pre-deduplicate transactions by computing hashes client-side.
 * Detects internal duplicates (same transaction appearing multiple times in the file).
 */
async function preDeduplicateTransactions(
  transactions: ImportTransactionDto[]
): Promise<PreDeduplicationResult> {
  if (transactions.length === 0) {
    return {
      deduplicated: [],
      internalDuplicates: [],
      originalIndices: [],
    }
  }

  const hashed = await computeAllHashes(transactions)

  // Group by hash to find duplicates
  const hashToIndices = new Map<string, number[]>()
  hashed.forEach(({ hash }, index) => {
    const indices = hashToIndices.get(hash) ?? []
    indices.push(index)
    hashToIndices.set(hash, indices)
  })

  // Build results
  const internalDuplicates: InternalDuplicateDto[] = []
  const deduplicated: ImportTransactionDto[] = []
  const originalIndices: number[] = []
  const seenHashes = new Set<string>()

  hashed.forEach(({ transaction, hash }, index) => {
    if (seenHashes.has(hash)) return // duplicate already seen -> skip

    const indices = hashToIndices.get(hash) ?? []
    originalIndices.push(index)
    deduplicated.push(transaction)
    seenHashes.add(hash)

    if (indices.length > 1) {
      internalDuplicates.push({
        hash,
        indices,
        transactions: indices.map(idx =>
          toUploadedDto(hashed[idx]?.transaction ?? transaction, idx)
        ),
      })
    }
  })

  return { deduplicated, internalDuplicates, originalIndices }
}

/**
 * The rows to send once the user has decided, each marked or not to bypass
 * the server's duplicate check.
 *
 * A row met once goes as it is. Of rows identical within the file, only the
 * chosen ones go: the first under its plain identity, so that importing the
 * same file again recognises it, the others forced, since they would be
 * refused as copies of the first. A row already in the account goes only
 * when chosen, and then forced.
 */
export async function rowsToSend(
  transactions: ImportTransactionDto[],
  chosen: Set<number>,
  alreadyImported: Set<number>
): Promise<ImportTransactionDto[]> {
  const hashed = await computeAllHashes(transactions)
  const occurrences = new Map<string, number>()
  for (const { hash } of hashed) {
    occurrences.set(hash, (occurrences.get(hash) ?? 0) + 1)
  }

  const rows: ImportTransactionDto[] = []
  const sent = new Set<string>()
  hashed.forEach(({ transaction, hash }, index) => {
    if (alreadyImported.has(index)) {
      if (chosen.has(index)) rows.push({ ...transaction, forceImport: true })
      return
    }
    const repeated = (occurrences.get(hash) ?? 0) > 1
    if (repeated && !chosen.has(index)) return
    rows.push({ ...transaction, forceImport: sent.has(hash) })
    sent.add(hash)
  })
  return rows
}

/**
 * Convert transaction to UploadedTransactionDto format
 */
function toUploadedDto(
  tx: ImportTransactionDto,
  index: number
): UploadedTransactionDto {
  return {
    index,
    date: tx.date,
    description: tx.description,
    amount: tx.amount,
    account: tx.account,
    category: tx.category,
    type: tx.type,
    ...(tx.subcategory && { subcategory: tx.subcategory }),
    ...(tx.note && { note: tx.note }),
  }
}

/**
 * Consolidate preview results from multiple chunks.
 *
 * The server numbers rows within the chunk it was given: each is put back
 * at its place in the file, or « importer quand même » would force another
 * row. A row repeated in the file and already in the account is reported
 * once, as already there, for every line that carries it.
 */
function consolidatePreviewResults(
  chunkResults: ImportPreviewResultDto[],
  repeated: InternalDuplicateDto[],
  originalIndices: number[],
  originalTotal: number
): ConsolidatedPreview {
  let newCount = 0
  const externalDuplicates: ExternalDuplicateDto[] = []
  const repeatedByFirst = new Map(repeated.map(g => [g.indices[0], g]))
  const known = new Set<InternalDuplicateDto>()

  chunkResults.forEach((result, chunk) => {
    newCount += result.newCount
    for (const duplicate of result.externalDuplicates) {
      const index =
        originalIndices[chunk * CHUNK_SIZE + duplicate.uploaded.index] ??
        duplicate.uploaded.index
      const group = repeatedByFirst.get(index)
      if (group) known.add(group)
      for (const line of group?.indices ?? [index]) {
        externalDuplicates.push({
          ...duplicate,
          uploaded: { ...duplicate.uploaded, index: line },
        })
      }
    }
  })

  const internalDuplicates = repeated.filter(group => !known.has(group))
  return {
    // The first line of each repeated group was sent, and counted as new,
    // but it waits for a decision like the others.
    newCount: Math.max(0, newCount - internalDuplicates.length),
    internalDuplicateCount: internalDuplicates.length,
    externalDuplicateCount: externalDuplicates.length,
    total: originalTotal,
    internalDuplicates,
    externalDuplicates,
  }
}

export function useChunkedImport() {
  const progress = ref<ChunkProgress>({
    phase: 'idle',
    totalChunks: 0,
    completedChunks: 0,
    percent: 0,
    message: '',
  })

  /**
   * Preview import with chunking.
   * Pre-deduplicates on client, then sends chunks to server for external duplicate detection.
   */
  async function chunkedPreviewImport(
    transactions: ImportTransactionDto[],
    accountChoices: ImportAccountChoiceDto[] = []
  ): Promise<ConsolidatedPreview> {
    progress.value = {
      phase: 'hashing',
      totalChunks: 0,
      completedChunks: 0,
      percent: 0,
      message: 'Analyse des transactions…',
    }

    // Pre-deduplicate
    const { deduplicated, internalDuplicates, originalIndices } =
      await preDeduplicateTransactions(transactions)

    const chunks = chunkArray(deduplicated, CHUNK_SIZE)

    progress.value = {
      phase: 'previewing',
      totalChunks: chunks.length,
      completedChunks: 0,
      percent: 0,
      message: `Analyse 0/${chunks.length}…`,
    }

    const results: ImportPreviewResultDto[] = []

    for (const [i, chunk] of chunks.entries()) {
      const result = await api.previewImport(chunk, accountChoices)
      results.push(result)

      progress.value = {
        phase: 'previewing',
        totalChunks: chunks.length,
        completedChunks: i + 1,
        percent: Math.round(((i + 1) / chunks.length) * 100),
        message: `Analyse ${i + 1}/${chunks.length}…`,
      }
    }

    progress.value = {
      phase: 'done',
      totalChunks: chunks.length,
      completedChunks: chunks.length,
      percent: 100,
      message: 'Analyse terminée',
    }

    return consolidatePreviewResults(
      results,
      internalDuplicates,
      originalIndices,
      transactions.length
    )
  }

  /**
   * Import transactions with chunking and automatic retry.
   * @param transactions All transactions from CSV
   * @param chosenIndices Duplicates the user asked to import all the same
   * @param importHistoryId Optional import history ID to link transactions to
   * @param alreadyImported Rows the preview found in the account
   * @param accountChoices Which account each unknown label of the file is
   */
  async function chunkedImportTransactions(
    transactions: ImportTransactionDto[],
    chosenIndices: Set<number> = new Set(),
    importHistoryId?: string,
    alreadyImported: Set<number> = new Set(),
    accountChoices: ImportAccountChoiceDto[] = []
  ): Promise<ImportResultDto> {
    progress.value = {
      phase: 'hashing',
      totalChunks: 0,
      completedChunks: 0,
      percent: 0,
      message: "Préparation de l'import…",
    }

    const rows = await rowsToSend(transactions, chosenIndices, alreadyImported)

    const chunks = chunkArray(rows, CHUNK_SIZE)

    progress.value = {
      phase: 'importing',
      totalChunks: chunks.length,
      completedChunks: 0,
      percent: 0,
      message: `Lot 0/${chunks.length}…`,
    }

    let totalImported = 0
    let totalDuplicates = 0

    for (const [i, chunk] of chunks.entries()) {
      let success = false
      let lastError: Error | null = null

      // Retry loop with exponential backoff
      for (let attempt = 0; attempt < MAX_RETRIES && !success; attempt++) {
        try {
          if (attempt > 0) {
            const delay = RETRY_DELAY_MS * Math.pow(2, attempt - 1)
            progress.value = {
              ...progress.value,
              message: `Nouvelle tentative (${attempt}/${MAX_RETRIES}) pour le lot ${i + 1}…`,
              error: {
                chunkIndex: i,
                message: lastError?.message || 'Erreur inconnue',
                retryCount: attempt,
              },
            }
            await sleep(delay)
          }

          const result = await api.importTransactions(
            chunk,
            importHistoryId,
            accountChoices
          )
          totalImported += result.imported
          totalDuplicates += result.duplicates
          success = true

          progress.value = {
            phase: 'importing',
            totalChunks: chunks.length,
            completedChunks: i + 1,
            percent: Math.round(((i + 1) / chunks.length) * 100),
            message: `Lot ${i + 1}/${chunks.length}…`,
          }
        } catch (error) {
          lastError = error as Error
        }
      }

      if (!success) {
        progress.value = {
          phase: 'error',
          totalChunks: chunks.length,
          completedChunks: i,
          percent: Math.round((i / chunks.length) * 100),
          message: `Échec au lot ${i + 1}/${chunks.length}`,
          error: {
            chunkIndex: i,
            message: lastError?.message || 'Erreur inconnue',
            retryCount: MAX_RETRIES,
          },
        }

        throw new PartialImportError({
          imported: totalImported,
          duplicates: totalDuplicates,
          total: transactions.length,
          failedAtChunk: i,
          chunksCompleted: i,
          chunksTotal: chunks.length,
          lastError: lastError ?? new Error('Unknown error'),
        })
      }
    }

    progress.value = {
      phase: 'done',
      totalChunks: chunks.length,
      completedChunks: chunks.length,
      percent: 100,
      message: 'Import terminé',
    }

    return {
      imported: totalImported,
      // Every line of the file that added nothing, the ones held back here
      // included: imported and ignored add up to what the file holds.
      duplicates: transactions.length - totalImported,
      total: transactions.length,
    }
  }

  /**
   * Reset progress state
   */
  function resetProgress() {
    progress.value = {
      phase: 'idle',
      totalChunks: 0,
      completedChunks: 0,
      percent: 0,
      message: '',
    }
  }

  return {
    progress,
    chunkedPreviewImport,
    chunkedImportTransactions,
    resetProgress,
    CHUNK_SIZE,
    PartialImportError,
  }
}
