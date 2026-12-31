<script setup lang="ts">
  import PageShell from '@/components/ui/PageShell.vue'
  import { ref, computed, nextTick } from 'vue'
  import { useRouter } from 'vue-router'
  import {
    api,
    type AccountDto,
    type ImportAccountChoiceDto,
    type ImportLabelDto,
    type ImportTransactionDto,
    type ImportPreviewResultDto,
  } from '@/lib/api'
  import { parseCsvRecords } from '@/lib/csv'
  import {
    useChunkedImport,
    PartialImportError,
  } from '@/composables/useChunkedImport'
  import DuplicatesReviewModal from '@/components/DuplicatesReviewModal.vue'
  import StepIndicator from '@/components/ui/StepIndicator.vue'
  import { formatCurrency, formatDate } from '@/lib/formatters'
  import BaseButton from '@/components/ui/BaseButton.vue'
  import BaseField from '@/components/ui/BaseField.vue'
  import BaseIconButton from '@/components/ui/BaseIconButton.vue'
  import IconClose from '@/components/icons/IconClose.vue'
  import BaseCard from '@/components/ui/BaseCard.vue'
  import BackLink from '@/components/ui/BackLink.vue'
  import InlineAlert from '@/components/ui/InlineAlert.vue'
  import IconCheckCircle from '@/components/icons/IconCheckCircle.vue'
  import TransactionsLink from '@/components/ui/TransactionsLink.vue'
  import { transactionsLink } from '@/lib/transactionsLink'

  /** A row the parser could not use, and why. */
  interface SkippedRow {
    line: number
    reason: string
    excerpt: string
  }

  /** What stopped the file, and what to do about it. */
  interface FileProblem {
    title: string
    detail: string
  }

  class UnreadableFileError extends Error {
    constructor(readonly problem: FileProblem) {
      super(problem.title)
    }
  }

  const router = useRouter()
  const {
    progress,
    chunkedPreviewImport,
    chunkedImportTransactions,
    resetProgress,
  } = useChunkedImport()

  const file = ref<File | null>(null)
  const isDragOver = ref(false)
  const isUploading = ref(false)
  const isPreviewLoading = ref(false)
  const error = ref<string | null>(null)
  const fileProblem = ref<FileProblem | null>(null)
  const parsedTransactions = ref<ImportTransactionDto[]>([])
  /** Rows the parser refused, surfaced instead of dropped. */
  const skippedRows = ref<SkippedRow[]>([])
  const showPreview = ref(false)
  const showDuplicatesModal = ref(false)
  const previewResult = ref<ImportPreviewResultDto | null>(null)
  const partialImportError = ref<PartialImportError | null>(null)
  /** The history of the import under way, so a partial one can show its rows. */
  const currentImportHistoryId = ref<string | null>(null)

  /**
   * Everything in the file is already in the account: the usual answer to a
   * weekly export that overlaps the last one. Said as a result, not as a
   * pile of duplicates to go through.
   */
  const nothingNew = ref(false)

  // ── Which account each label of the file is ───────────────────────────────
  // An export names an account its own way, and the bank another: left to
  // decide alone, the import opens a second account beside the first and every
  // transaction counts twice. So an unknown label is asked about, once.
  /** Stands beside the real ids in the list; none can be equal to it. */
  const NEW_ACCOUNT = 'new'
  const fileLabels = ref<ImportLabelDto[] | null>(null)
  const accounts = ref<AccountDto[]>([])
  const labelAnswers = ref<Record<string, string>>({})
  const answersRequired = ref(false)
  const labelsSection = ref<HTMLElement | null>(null)

  /** With no account yet, there is nothing it could be but a new one. */
  const labelsToAsk = computed(() =>
    accounts.value.length === 0
      ? []
      : (fileLabels.value ?? [])
          .filter(known => known.accountId === null)
          .map(known => known.label)
  )
  const accountChoices = computed<ImportAccountChoiceDto[]>(() =>
    labelsToAsk.value.flatMap(label => {
      const accountId = labelAnswers.value[label]
      return accountId && accountId !== NEW_ACCOUNT
        ? [{ label, accountId }]
        : []
    })
  )

  function resetLabels(): void {
    fileLabels.value = null
    labelAnswers.value = {}
    answersRequired.value = false
  }

  async function loadLabels(): Promise<void> {
    const rows = parsedTransactions.value
    const labels = [...new Set(rows.map(t => t.account))]
    const [known, existing] = await Promise.all([
      api.getImportLabels(labels),
      api.getAccounts(),
    ])
    // Another file was chosen meanwhile: this answer is not about it.
    if (parsedTransactions.value !== rows) return
    accounts.value = existing
    fileLabels.value = known
  }

  /** Where the flow stands: dépôt → aperçu → doublons (→ récapitulatif). */
  const IMPORT_STEPS = ['Dépôt', 'Aperçu', 'Doublons', 'Récapitulatif']
  const currentStep = computed(() => {
    if (showDuplicatesModal.value || nothingNew.value) return 3
    if (showPreview.value) return 2
    return 1
  })

  // Show progress bar during chunking
  const showProgressBar = computed(() => {
    return (
      progress.value.phase === 'hashing' ||
      progress.value.phase === 'previewing' ||
      progress.value.phase === 'importing'
    )
  })

  function handleDragOver(e: DragEvent) {
    e.preventDefault()
    isDragOver.value = true
  }

  function handleDragLeave() {
    isDragOver.value = false
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault()
    isDragOver.value = false
    const file = e.dataTransfer?.files?.[0]
    if (file) processFile(file)
  }

  function handleFileSelect(e: Event) {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    if (file) processFile(file)
    // Corrected on disk, the same file must be selectable again: with its
    // old value kept, the browser sees no change and says nothing.
    input.value = ''
  }

  async function processFile(selectedFile: File) {
    // Case-insensitive: Windows and some banks name it `export.CSV`.
    if (!selectedFile.name.toLowerCase().endsWith('.csv')) {
      error.value = null
      skippedRows.value = []
      fileProblem.value = {
        title: 'Veuillez sélectionner un fichier CSV',
        detail: `« ${selectedFile.name} » n'en est pas un : l'export Bankin se termine par .csv.`,
      }
      return
    }

    file.value = selectedFile
    error.value = null
    fileProblem.value = null
    skippedRows.value = []

    try {
      const text = await selectedFile.text()
      const transactions = parseCSV(text)
      resetLabels()
      parsedTransactions.value = transactions
      showPreview.value = true
      // Asked again on « Importer » if it fails here: nothing is imported
      // before the answer is known.
      loadLabels().catch(() => undefined)
    } catch (err) {
      fileProblem.value =
        err instanceof UnreadableFileError
          ? err.problem
          : {
              title: "Le fichier n'a pas pu être lu",
              detail:
                'Refaites l’export depuis Bankin, puis choisissez-le ici.',
            }
    }
  }

  function parseCSV(csvText: string): ImportTransactionDto[] {
    // Records, not lines: a note written on two lines is one record, and
    // splitting on newlines turned it into two short fragments that were both
    // dropped without a word.
    const records = parseCsvRecords(csvText)
    if (records.length === 0) {
      throw new UnreadableFileError({
        title: 'Ce fichier est vide',
        detail: 'Refaites l’export depuis Bankin, puis choisissez-le ici.',
      })
    }

    // Parse header - Bankin format uses semicolon
    const headers: string[] = (records[0]?.fields ?? []).map(field =>
      field.replace(/"/g, '').toLowerCase().trim()
    )

    // Expected headers: Date;Description;Compte;Montant;Catégorie;Sous-Catégorie;Note;Pointée
    const dateIdx = headers.findIndex(h => h === 'date')
    const descIdx = headers.findIndex(h => h === 'description')
    const accountIdx = headers.findIndex(h => h === 'compte')
    const amountIdx = headers.findIndex(h => h === 'montant')
    const categoryIdx = headers.findIndex(
      h => h.includes('cat') && !h.includes('sous')
    )
    const subcategoryIdx = headers.findIndex(
      h => h.includes('sous-cat') || h.includes('sous cat')
    )
    const noteIdx = headers.findIndex(h => h === 'note')
    const pointedIdx = headers.findIndex(h => h.includes('point'))

    // Without an account the rows would all land in one without a name.
    const missing = [
      dateIdx === -1 && 'Date',
      accountIdx === -1 && 'Compte',
      amountIdx === -1 && 'Montant',
    ].filter(name => name !== false)
    if (missing.length > 0) {
      throw new UnreadableFileError({
        title: 'Format CSV invalide',
        detail:
          `${missing.length > 1 ? 'Colonnes manquantes' : 'Colonne manquante'} : ${missing.join(', ')}. ` +
          'Seul l’export CSV de Bankin est lu, avec ses colonnes séparées par des points-virgules.',
      })
    }
    if (records.length === 1) {
      throw new UnreadableFileError({
        title: 'Aucune transaction dans ce fichier',
        detail:
          'Il ne contient que les titres des colonnes. Vérifiez la période choisie dans Bankin, puis refaites l’export.',
      })
    }

    const transactions: ImportTransactionDto[] = []

    // Anything the loop refuses is collected rather than swallowed: a silently
    // dropped row is indistinguishable from a row that was never in the file.
    const skipped: SkippedRow[] = []

    for (const record of records.slice(1)) {
      const values = record.fields
      if (values.length < headers.length) {
        skipped.push({
          line: record.line,
          reason: `${values.length} colonnes au lieu de ${headers.length}`,
          excerpt: values.join(';').slice(0, 60),
        })
        continue
      }

      const rawDate = values[dateIdx] || ''
      const description = values[descIdx] || ''
      const account = values[accountIdx] || ''
      const rawAmount = values[amountIdx] || '0'
      const rawCategory = values[categoryIdx] || 'Autre'
      const subcategory = values[subcategoryIdx] || undefined
      const note = values[noteIdx] || undefined
      const rawPointed = values[pointedIdx] || 'Non'

      // Parse amount - handle Unicode minus sign (U+2212) used by Bankin
      const amount = parseFloat(
        rawAmount
          .replace(/\s/g, '')
          .replace(',', '.')
          .replace(/[€$£]/g, '')
          .replace('−', '-')
      )
      if (isNaN(amount)) {
        skipped.push({
          line: record.line,
          reason: `montant illisible ("${rawAmount}")`,
          excerpt: description.slice(0, 60),
        })
        continue
      }

      // Parse date DD/MM/YYYY to ISO. Anchored at UTC midnight, never local
      // midnight: a local-midnight Date serialises to the *previous* day for
      // any timezone east of UTC (Paris → 23:00Z / 22:00Z in DST), which
      // shifts the transaction into the wrong day and the wrong month for
      // every UTC-based query downstream (budget ranges, monthly grouping).
      const dateParts = rawDate.match(/(\d{2})\/(\d{2})\/(\d{4})/)
      const [, day, month, year] = dateParts ?? []
      if (!day || !month || !year) {
        skipped.push({
          line: record.line,
          reason: `date illisible ("${rawDate}")`,
          excerpt: description.slice(0, 60),
        })
        continue
      }
      const isoDate = new Date(
        Date.UTC(parseInt(year), parseInt(month) - 1, parseInt(day))
      ).toISOString()

      // Parse pointed
      const isPointed = rawPointed.toLowerCase() === 'oui'

      // For income transactions, use subcategory as category
      // (Bankin always uses "Entrées d'argent" as category for income)
      const isIncome = amount >= 0
      const category = isIncome && subcategory ? subcategory : rawCategory

      transactions.push({
        date: isoDate,
        description,
        amount,
        category,
        // Omitted rather than sent as `undefined`: an absent subcategory is
        // said by saying nothing.
        ...(subcategory && { subcategory }),
        account,
        type: isIncome ? 'INCOME' : 'EXPENSE',
        ...(note && { note }),
        isPointed,
      })
    }

    skippedRows.value = skipped

    if (transactions.length === 0) {
      throw new UnreadableFileError({
        title: 'Aucune transaction valide trouvée dans le fichier',
        detail: 'La raison est donnée ligne par ligne ci-dessous.',
      })
    }

    return transactions
  }

  async function submitImport() {
    if (parsedTransactions.value.length === 0) return

    isPreviewLoading.value = true
    error.value = null
    partialImportError.value = null
    resetProgress()

    try {
      if (fileLabels.value === null) await loadLabels()
      if (labelsToAsk.value.some(label => !labelAnswers.value[label])) {
        answersRequired.value = true
        // A disabled field takes no focus: the analysis is over first.
        isPreviewLoading.value = false
        await nextTick()
        labelsSection.value
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus()
        return
      }

      // Step 1: Chunked preview to detect duplicates
      const preview = await chunkedPreviewImport(
        parsedTransactions.value,
        accountChoices.value
      )

      // If duplicates detected, show modal
      if (
        preview.internalDuplicateCount > 0 ||
        preview.externalDuplicateCount > 0
      ) {
        // Convert ConsolidatedPreview to ImportPreviewResultDto format
        previewResult.value = preview as ImportPreviewResultDto
        if (preview.newCount === 0 && preview.internalDuplicateCount === 0) {
          nothingNew.value = true
        } else {
          showDuplicatesModal.value = true
        }
        return
      }

      // No duplicates → Direct import
      await performImport(new Set())
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Le fichier n'a pas pu être analysé"
    } finally {
      isPreviewLoading.value = false
    }
  }

  async function performImport(forceIndices: Set<number>) {
    isUploading.value = true
    error.value = null
    partialImportError.value = null
    resetProgress()

    try {
      // Start import history BEFORE importing transactions. Inside the try:
      // a failure here used to leave the button stuck on "Import en cours…".
      const importHistory = await api.startImport({
        totalInFile: parsedTransactions.value.length,
        ...(file.value?.name && { fileName: file.value.name }),
      })

      currentImportHistoryId.value = importHistory.id

      // Chunked import with automatic retry, passing importHistoryId
      const result = await chunkedImportTransactions(
        parsedTransactions.value,
        forceIndices,
        importHistory.id,
        new Set(
          previewResult.value?.externalDuplicates.map(d => d.uploaded.index)
        ),
        accountChoices.value
      )

      // Calculate date range from transactions
      const dates = parsedTransactions.value.map(t =>
        new Date(t.date).getTime()
      )
      const dateRangeStart = new Date(Math.min(...dates)).toISOString()
      const dateRangeEnd = new Date(Math.max(...dates)).toISOString()

      // Finalize import history with final stats. The list of accounts touched
      // is computed server-side from the imported transactions, no need to send
      // it explicitly.
      await api.finalizeImport(importHistory.id, {
        transactionsImported: result.imported,
        duplicatesSkipped: result.duplicates,
        dateRangeStart,
        dateRangeEnd,
      })

      // The recap reads the import back from the history: one source of
      // truth, and a page that can be reopened later.
      router.push({
        name: 'import-recap',
        params: { id: importHistory.id },
      })
    } catch (err) {
      if (err instanceof PartialImportError) {
        // Partial import failure - show retry UI
        // The import history stays in IN_PROGRESS status
        // User can delete it from the history page if needed
        partialImportError.value = err
        error.value = `Import interrompu au lot ${err.details.failedAtChunk + 1}/${err.details.chunksTotal}. ${err.details.imported} transactions importées sur ${err.details.total}.`
      } else {
        error.value =
          err instanceof Error ? err.message : "Erreur lors de l'import"
      }
    } finally {
      isUploading.value = false
      showDuplicatesModal.value = false
    }
  }

  function handleDuplicatesConfirm(selectedIndices: Set<number>) {
    performImport(selectedIndices)
  }

  function handleDuplicatesClose() {
    showDuplicatesModal.value = false
    // Opened from « rien de nouveau », it closes back onto it.
    if (!nothingNew.value) previewResult.value = null
  }

  function cancelImport() {
    file.value = null
    parsedTransactions.value = []
    resetLabels()
    showPreview.value = false
    nothingNew.value = false
    previewResult.value = null
    skippedRows.value = []
    error.value = null
    fileProblem.value = null
    partialImportError.value = null
    resetProgress()
  }

  function retryImport() {
    // Retry the full import - thanks to idempotent design,
    // already imported transactions will be detected as duplicates
    partialImportError.value = null
    error.value = null
    previewResult.value = null
    submitImport()
  }

  const formatAmount = formatCurrency

  const countLabel = (n: number): string =>
    `${n.toLocaleString('fr-FR')} transaction${n > 1 ? 's' : ''}`

  /** What tells the right export from another: when, and which accounts. */
  const previewRange = computed(() => {
    const dates = parsedTransactions.value.map(t => t.date).sort()
    const first = dates[0]
    const last = dates[dates.length - 1]
    if (!first || !last) return ''
    return first === last
      ? formatDate(first)
      : `du ${formatDate(first)} au ${formatDate(last)}`
  })
  /** Each account of the file, and its name here when it has another. */
  const previewAccounts = computed(() => {
    const nameHere = new Map(
      fileLabels.value?.map(known => [known.label, known.accountName])
    )
    return [...new Set(parsedTransactions.value.map(t => t.account))]
      .map(label => {
        const here = nameHere.get(label)
        const shown = label || 'Sans nom'
        return here && here !== label ? `${shown} (ici « ${here} »)` : shown
      })
      .sort((a, b) => a.localeCompare(b, 'fr'))
  })
</script>

<template>
  <PageShell width="narrow">
    <BackLink to="/accounts" class="mb-4">Comptes</BackLink>
    <div class="text-center mb-8">
      <h1
        class="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100"
      >
        Import de transactions
      </h1>
      <p class="mt-2 text-gray-600 dark:text-gray-400">
        Importez vos transactions depuis un export CSV Bankin
      </p>
      <StepIndicator
        class="mt-6"
        :steps="IMPORT_STEPS"
        :current="currentStep"
      />
    </div>

    <!-- Progress bar during chunking -->
    <div
      v-if="showProgressBar"
      role="status"
      aria-live="polite"
      class="mb-6 bg-white dark:bg-slate-900 border border-primary-200 dark:border-primary-800 rounded-lg p-4"
    >
      <div class="flex items-center justify-between mb-2">
        <span
          class="text-sm font-medium text-primary-700 dark:text-primary-400"
        >
          {{ progress.message }}
        </span>
        <span class="text-sm text-primary-700 dark:text-primary-400"
          >{{ progress.percent }}%</span
        >
      </div>
      <div
        class="w-full bg-primary-100 dark:bg-primary-900/30 rounded-full h-2.5"
      >
        <div
          class="bg-primary-600 h-2.5 rounded-full transition-all duration-300"
          :style="{ width: `${progress.percent}%` }"
        ></div>
      </div>
    </div>

    <!-- Partial import error with retry -->
    <div
      v-if="partialImportError"
      role="alert"
      class="mb-6 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4"
    >
      <div class="flex items-start gap-3">
        <svg
          class="w-6 h-6 text-amber-600 dark:text-amber-500 flex-shrink-0 mt-0.5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
          />
        </svg>
        <div class="flex-1">
          <h3 class="font-medium text-amber-800 dark:text-amber-300">
            Import partiel
          </h3>
          <p class="text-sm text-amber-700 dark:text-amber-300 mt-1">
            {{ partialImportError.details.imported }} transactions importées sur
            {{ partialImportError.details.total }}.
          </p>
          <p class="text-xs text-amber-700 dark:text-amber-300 mt-2">
            Vous pouvez réessayer sans risque de dupliquer les transactions déjà
            importées.
            <!-- An import is under way: the rows open beside it. -->
            <TransactionsLink
              v-if="currentImportHistoryId"
              :to="
                transactionsLink({
                  importId: currentImportHistoryId,
                  label: 'Import en cours',
                })
              "
              subject="cet import"
              new-tab
              data-testid="partial-import-transactions-link"
            >
              Voir celles déjà importées
            </TransactionsLink>
          </p>
          <div class="mt-3 flex gap-2">
            <BaseButton size="sm" @click="retryImport">
              Réessayer l'import
            </BaseButton>
            <BaseButton size="sm" variant="secondary" @click="cancelImport">
              Annuler
            </BaseButton>
          </div>
        </div>
      </div>
    </div>

    <!-- What stopped the file, with the way out -->
    <InlineAlert
      v-if="fileProblem"
      class="mb-6"
      :title="fileProblem.title"
      data-testid="file-problem"
    >
      {{ fileProblem.detail }}
    </InlineAlert>

    <!-- What stopped the import: the file is kept, the button still there -->
    <InlineAlert v-if="error && !partialImportError" class="mb-6">
      {{ error }}
    </InlineAlert>

    <!--
        A row the parser refused used to vanish without a trace, which is how a
        two-line note cost a transaction for months. Naming the line and the
        reason is what makes the next case visible on the spot.
      -->
    <div
      v-if="skippedRows.length > 0"
      role="status"
      data-testid="skipped-rows"
      class="mb-6 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 px-4 py-3 rounded-lg"
    >
      <p class="font-medium">
        {{ skippedRows.length }} ligne{{ skippedRows.length > 1 ? 's' : '' }} du
        fichier {{ skippedRows.length > 1 ? 'ont' : 'a' }} été ignorée{{
          skippedRows.length > 1 ? 's' : ''
        }}
      </p>
      <ul class="mt-2 space-y-1 text-sm">
        <li v-for="row in skippedRows.slice(0, 10)" :key="row.line">
          Ligne {{ row.line }} : {{ row.reason }}
          <span v-if="row.excerpt" class="opacity-75">
            &mdash; {{ row.excerpt }}
          </span>
        </li>
      </ul>
      <p v-if="skippedRows.length > 10" class="mt-1 text-sm">
        … et {{ skippedRows.length - 10 }} autre{{
          skippedRows.length - 10 > 1 ? 's' : ''
        }}
      </p>
    </div>

    <!-- File upload zone -->
    <div
      v-if="!showPreview"
      class="bg-white dark:bg-slate-900 rounded-xl shadow-sm dark:shadow-slate-900/20 border-2 border-dashed transition-colors focus-within:ring-2 focus-within:ring-primary-500 focus-within:ring-offset-2 dark:focus-within:ring-offset-slate-800"
      :class="
        isDragOver
          ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
          : 'border-gray-300 dark:border-slate-600'
      "
      @dragover="handleDragOver"
      @dragleave="handleDragLeave"
      @drop="handleDrop"
    >
      <label
        class="flex flex-col items-center justify-center py-16 cursor-pointer"
      >
        <svg
          class="w-16 h-16 text-gray-500 dark:text-gray-400 mb-4"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="1.5"
            d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
          />
        </svg>
        <!-- On a phone there is nothing to drag: say what a tap does. -->
        <span
          class="hidden text-lg font-medium text-gray-700 sm:inline dark:text-gray-300"
        >
          Glissez-déposez votre fichier CSV ici
        </span>
        <span
          class="text-lg font-medium text-gray-700 sm:hidden dark:text-gray-300"
        >
          Choisissez votre fichier CSV
        </span>
        <span
          class="mt-1 hidden text-sm text-gray-500 sm:inline dark:text-gray-400"
          >ou cliquez pour parcourir</span
        >
        <span
          class="mt-3 max-w-sm px-4 text-center text-sm text-gray-500 dark:text-gray-400"
        >
          Un export déjà importé peut l'être de nouveau : seules les nouvelles
          transactions sont ajoutées.
        </span>
        <!-- sr-only, not hidden: the input stays in the tab order, and the
               ring on the drop zone shows where the focus is. -->
        <input
          type="file"
          accept=".csv"
          class="sr-only"
          data-testid="import-file-input"
          @change="handleFileSelect"
        />
      </label>
    </div>

    <!-- Everything is already there: a result, not a chore -->
    <BaseCard
      v-if="nothingNew"
      padding="lg"
      class="text-center"
      data-testid="nothing-new"
      role="status"
    >
      <IconCheckCircle
        class="mx-auto h-12 w-12 text-gray-500 dark:text-gray-400"
      />
      <h2 class="mt-4 text-xl font-semibold text-gray-900 dark:text-gray-100">
        Rien de nouveau dans ce fichier
      </h2>
      <p class="mt-2 text-gray-600 dark:text-gray-400">
        {{
          parsedTransactions.length > 1
            ? `Ses ${countLabel(parsedTransactions.length)}, ${previewRange}, sont déjà dans vos comptes.`
            : `Sa transaction, ${previewRange}, est déjà dans vos comptes.`
        }}
        Rien n'a été ajouté ni modifié.
      </p>
      <div class="mt-6 flex flex-col gap-3 sm:flex-row">
        <BaseButton to="/accounts" class="flex-1">Voir mes comptes</BaseButton>
        <BaseButton
          variant="secondary"
          class="flex-1"
          data-testid="nothing-new-other-file"
          @click="cancelImport"
        >
          Choisir un autre fichier
        </BaseButton>
      </div>
      <BaseButton
        variant="ghost"
        size="sm"
        class="mt-4"
        data-testid="nothing-new-review"
        @click="showDuplicatesModal = true"
      >
        En importer quand même
      </BaseButton>
    </BaseCard>

    <!-- Preview -->
    <BaseCard v-else-if="showPreview">
      <div class="flex items-center justify-between mb-6">
        <div>
          <h2 class="text-xl font-semibold text-gray-900 dark:text-gray-100">
            Aperçu de l'import
          </h2>
          <p class="text-sm text-gray-500 dark:text-gray-400">
            {{ file?.name }}
          </p>
        </div>
        <BaseIconButton label="Retirer ce fichier" @click="cancelImport">
          <IconClose />
        </BaseIconButton>
      </div>

      <!-- Enough to tell the right export from another -->
      <dl
        class="mb-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-lg bg-gray-50 p-4 text-sm dark:bg-slate-800"
        data-testid="import-summary-facts"
      >
        <dt class="text-gray-500 dark:text-gray-400">Contenu</dt>
        <dd class="font-medium text-gray-900 dark:text-gray-100">
          {{ countLabel(parsedTransactions.length) }}
        </dd>
        <dt class="text-gray-500 dark:text-gray-400">Période</dt>
        <dd
          class="font-medium text-gray-900 first-letter:uppercase dark:text-gray-100"
        >
          {{ previewRange }}
        </dd>
        <dt class="text-gray-500 dark:text-gray-400">
          {{ previewAccounts.length > 1 ? 'Comptes' : 'Compte' }}
        </dt>
        <dd
          class="min-w-0 font-medium break-words text-gray-900 dark:text-gray-100"
        >
          {{ previewAccounts.join(', ') }}
        </dd>
      </dl>

      <!-- An unknown label is a question, never a second account opened
           without a word. -->
      <section
        v-if="labelsToAsk.length > 0"
        ref="labelsSection"
        class="mb-6 space-y-4 rounded-lg border border-gray-200 p-4 dark:border-slate-700"
        aria-labelledby="import-labels-title"
        data-testid="import-labels"
      >
        <div>
          <h3
            id="import-labels-title"
            class="text-sm font-semibold text-gray-900 dark:text-gray-100"
          >
            {{
              labelsToAsk.length > 1
                ? 'Ces comptes du fichier sont inconnus ici'
                : 'Ce compte du fichier est inconnu ici'
            }}
          </h3>
          <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
            Si vous l'avez déjà sous un autre nom, par exemple depuis votre
            banque, choisissez-le : ses transactions ne seront pas comptées deux
            fois. La réponse est retenue pour les prochains imports.
          </p>
        </div>
        <BaseField
          v-for="label in labelsToAsk"
          :key="label"
          as="select"
          size="sm"
          :label="`« ${label || 'Sans nom'} » correspond à`"
          :model-value="labelAnswers[label] ?? ''"
          :error="
            answersRequired && !labelAnswers[label]
              ? 'Choisissez un compte avant d\'importer.'
              : undefined
          "
          :disabled="isUploading || isPreviewLoading"
          data-testid="import-label-select"
          @update:model-value="labelAnswers[label] = String($event)"
        >
          <option value="">— choisir —</option>
          <option :value="NEW_ACCOUNT">Nouveau compte</option>
          <option
            v-for="account in accounts"
            :key="account.id"
            :value="account.id"
          >
            {{ account.name }}
          </option>
        </BaseField>
      </section>

      <!-- Transaction preview list -->
      <div
        class="border border-gray-200 dark:border-slate-700 rounded-lg overflow-hidden mb-6"
      >
        <div
          class="bg-gray-50 dark:bg-slate-800 px-4 py-2 border-b border-gray-200 dark:border-slate-700"
        >
          <span class="text-sm font-medium text-gray-700 dark:text-gray-300">
            {{
              parsedTransactions.length > 5
                ? 'Les 5 premières lignes'
                : 'Lignes du fichier'
            }}
          </span>
        </div>
        <div
          class="divide-y divide-gray-100 dark:divide-slate-700 max-h-64 overflow-y-auto"
        >
          <div
            v-for="(tx, index) in parsedTransactions.slice(0, 5)"
            :key="index"
            class="px-4 py-3 flex items-center justify-between bg-white dark:bg-slate-900"
          >
            <div>
              <div class="font-medium text-gray-900 dark:text-gray-100 text-sm">
                {{ tx.description }}
              </div>
              <div class="text-xs text-gray-500 dark:text-gray-400">
                {{ new Date(tx.date).toLocaleDateString('fr-FR') }} -
                {{ tx.category }}
              </div>
            </div>
            <div
              class="font-semibold"
              :class="
                tx.amount < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-green-700 dark:text-green-400'
              "
            >
              {{ formatAmount(tx.amount) }}
            </div>
          </div>
        </div>
      </div>

      <!-- Actions -->
      <div class="flex gap-4">
        <BaseButton variant="secondary" class="flex-1" @click="cancelImport">
          Annuler
        </BaseButton>
        <BaseButton
          class="flex-1"
          :loading="isUploading || isPreviewLoading"
          @click="submitImport"
        >
          <span v-if="isPreviewLoading">Analyse en cours…</span>
          <span v-else-if="isUploading">Import en cours…</span>
          <span v-else
            >Importer {{ countLabel(parsedTransactions.length) }}</span
          >
        </BaseButton>
      </div>
    </BaseCard>

    <!-- Duplicates Review Modal -->
    <DuplicatesReviewModal
      :is-open="showDuplicatesModal"
      :loading="isUploading"
      :preview-result="previewResult"
      @close="handleDuplicatesClose"
      @confirm="handleDuplicatesConfirm"
    />
  </PageShell>
</template>
