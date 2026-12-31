import { ref } from 'vue'
import { api, type BankSyncRunDto } from '@/lib/api'
import { NO_CATEGORY } from '@/lib/transactionsLink'

/** What the last sync of a bank brought, and what is left to do about it. */
export interface LastSyncRun {
  run: BankSyncRunDto
  /** Rows of that run without a category; null when it could not be read. */
  toFile: number | null
}

/**
 * The last run of each bank, by the bank's name — a run carries no
 * connection id, and a user has one connection per bank.
 *
 * The daily sync has no screen: without this, what it brought overnight is
 * only visible to someone who thinks of opening the history. It is a
 * complement: when it cannot be read, the page stands without it.
 */
export function useLastSyncRuns() {
  const lastRuns = ref<Map<string, LastSyncRun>>(new Map())

  async function countToFile(run: BankSyncRunDto): Promise<number | null> {
    if (run.inserted === 0) return 0
    try {
      const { meta } = await api.getTransactions({
        syncRunId: run.id,
        categoryId: NO_CATEGORY,
        limit: 1,
      })
      return meta.total
    } catch {
      return null
    }
  }

  async function loadLastRuns(): Promise<void> {
    try {
      const latest = new Map<string, BankSyncRunDto>()
      // Most recent first: the first met of each bank is its last.
      for (const run of await api.getBankSyncRuns()) {
        if (!latest.has(run.aspspName)) latest.set(run.aspspName, run)
      }
      const entries = await Promise.all(
        [...latest.values()]
          .filter(run => !run.undoneAt)
          .map(async run => {
            const last: LastSyncRun = { run, toFile: await countToFile(run) }
            return [run.aspspName, last] as const
          })
      )
      lastRuns.value = new Map(entries)
    } catch {
      // See above: nothing to say is better than an error about a detail.
    }
  }

  return { lastRuns, loadLastRuns }
}
