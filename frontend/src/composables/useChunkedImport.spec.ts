import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImportTransactionDto } from '@/lib/api'
import { useChunkedImport } from './useChunkedImport'

vi.mock('@/lib/api', () => ({
  api: { previewImport: vi.fn(), importTransactions: vi.fn() },
}))
// The identity of a row is its description here; crypto is not the subject.
vi.mock('@/lib/hashUtils', () => ({
  computeAllHashes: (transactions: ImportTransactionDto[]) =>
    Promise.resolve(
      transactions.map(transaction => ({
        transaction,
        hash: transaction.description,
      }))
    ),
}))

import { api } from '@/lib/api'

const row = (description: string): ImportTransactionDto => ({
  date: '2026-12-20T00:00:00.000Z',
  description,
  amount: -2.5,
  category: 'Divers',
  account: 'Compte',
  type: 'EXPENSE',
  isPointed: false,
})

/** The server: rows are numbered within the call, `known` ones are external. */
function serverKnows(...known: string[]) {
  vi.mocked(api.previewImport).mockImplementation(rows => {
    const external = rows.flatMap((tx, index) =>
      known.includes(tx.description)
        ? [
            {
              hash: `srv-${tx.description}`,
              uploaded: { ...tx, index },
              existing: {
                id: `tx-${tx.description}`,
                date: tx.date,
                description: tx.description,
                amount: tx.amount,
                account: tx.account,
                type: tx.type,
                createdAt: '2026-12-01',
              },
            },
          ]
        : []
    )
    return Promise.resolve({
      newCount: rows.length - external.length,
      internalDuplicateCount: 0,
      externalDuplicateCount: external.length,
      total: rows.length,
      internalDuplicates: [],
      externalDuplicates: external,
    })
  })
}

/** What went to the server: each row, and whether it bypasses the check. */
const sent = () =>
  vi
    .mocked(api.importTransactions)
    .mock.calls.flatMap(([rows]) =>
      rows.map(tx => [tx.description, tx.forceImport === true])
    )

describe('useChunkedImport', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.importTransactions).mockImplementation(rows =>
      Promise.resolve({
        imported: rows.length,
        duplicates: 0,
        total: rows.length,
      })
    )
  })

  it('does not count a repeated line as new: it waits for a decision', async () => {
    serverKnows()
    const { chunkedPreviewImport } = useChunkedImport()

    const preview = await chunkedPreviewImport([
      row('Café'),
      row('Café'),
      row('Tabac'),
    ])

    expect(preview.newCount).toBe(1)
    expect(preview.internalDuplicates.map(g => g.indices)).toEqual([[0, 1]])
  })

  it('imports both of two identical purchases when both are chosen', async () => {
    const { chunkedImportTransactions } = useChunkedImport()

    const result = await chunkedImportTransactions(
      [row('Café'), row('Café'), row('Tabac')],
      new Set([0, 1])
    )

    // The first keeps its plain identity, so the same file read again later
    // recognises it; only the second has to be forced.
    expect(sent()).toEqual([
      ['Café', false],
      ['Café', true],
      ['Tabac', false],
    ])
    expect(result).toEqual({ imported: 3, duplicates: 0, total: 3 })
  })

  it('leaves out every line of a group left unchecked, and counts them', async () => {
    const { chunkedImportTransactions } = useChunkedImport()

    const result = await chunkedImportTransactions(
      [row('Café'), row('Café'), row('Tabac')],
      new Set()
    )

    expect(sent()).toEqual([['Tabac', false]])
    expect(result).toEqual({ imported: 1, duplicates: 2, total: 3 })
  })

  it('reports a repeated line already in the account as such, not as a choice', async () => {
    serverKnows('Café')
    const { chunkedPreviewImport } = useChunkedImport()

    const preview = await chunkedPreviewImport([row('Café'), row('Café')])

    expect(preview.newCount).toBe(0)
    expect(preview.internalDuplicates).toEqual([])
    expect(preview.externalDuplicates.map(d => d.uploaded.index)).toEqual([
      0, 1,
    ])
  })

  it('names a duplicate by its line in the file, past the first batch too', async () => {
    serverKnows('Ligne 230')
    const rows = Array.from({ length: 250 }, (_, i) => row(`Ligne ${i}`))
    const { chunkedPreviewImport, chunkedImportTransactions } =
      useChunkedImport()

    const preview = await chunkedPreviewImport(rows)
    const known = preview.externalDuplicates.map(d => d.uploaded.index)
    expect(known).toEqual([230])

    // « Importer quand même » forces that row, and no other.
    await chunkedImportTransactions(rows, new Set(known), 'h', new Set(known))
    expect(sent().filter(([, forced]) => forced)).toEqual([['Ligne 230', true]])
  })

  it('does not send the rows already in the account', async () => {
    const { chunkedImportTransactions } = useChunkedImport()

    const result = await chunkedImportTransactions(
      [row('Vieux'), row('Neuf')],
      new Set(),
      'h',
      new Set([0])
    )

    expect(sent()).toEqual([['Neuf', false]])
    expect(result.duplicates).toBe(1)
  })
})
