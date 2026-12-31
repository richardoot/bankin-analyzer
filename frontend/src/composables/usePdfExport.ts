import jsPDF from 'jspdf'
import { formatCurrency, formatDate } from '@/lib/formatters'
import { round2 } from '@/lib/settlements'

interface TransactionInfo {
  id: string
  date: string
  description: string
  amount: number
}

interface ReimbursementDetail {
  id: string
  transactionId: string
  amount: number
  amountRemaining: number
  note: string | null
  transaction?: TransactionInfo
}

interface CategorySummary {
  // No `categoryId`: the export only ever prints the name, and requiring an id
  // here made the interface reject the caller's own summary, whose id is
  // legitimately null for uncategorized reimbursements.
  categoryName: string
  amountRemaining: number
  reimbursements: ReimbursementDetail[]
}

interface PersonSummary {
  personId: string
  personName: string
  totalRemaining: number
  byCategory: CategorySummary[]
}

/**
 * The PDF's built-in font only knows the Latin characters of WinAnsi. One
 * other character garbles the whole string it is in: the thin space French
 * puts in « 1 536,00 € » came out as « 1/536,00 », spread past the margin.
 */
function printable(text: string): string {
  return text
    .replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ')
    .replace(/[^\u0020-\u007e\u00a1-\u00ff€‘’“”–—…•œŒ]/g, '')
}

const money = (amount: number): string => printable(formatCurrency(amount))

/** « remboursements-lea-martin.pdf », safe on any file system. */
function fileNameFor(personName: string): string {
  const slug = personName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return slug ? `remboursements-${slug}.pdf` : 'remboursements.pdf'
}

/**
 * Whether this device hands a file to another application (messages, mail):
 * a phone does, most desks save it instead.
 */
export function canShareFiles(): boolean {
  if (typeof navigator.canShare !== 'function') return false
  // A desk browser may have a share sheet too, but there the file is what
  // one expects from the button.
  if (!window.matchMedia?.('(pointer: coarse)').matches) return false
  return navigator.canShare({
    files: [new File([''], 'a.pdf', { type: 'application/pdf' })],
  })
}

export function usePdfExport() {
  /**
   * Every amount is what remains due, on the lines, the categories, the
   * people and the total: that is what the document asks for, and the parts
   * have to add up.
   */
  function buildPdf(
    title: string,
    summaryByPerson: PersonSummary[],
    totalDue: number,
    totalLabel: string
  ): jsPDF {
    const doc = new jsPDF()
    let y = 20

    // Titre
    doc.setFontSize(18)
    doc.text(printable(title), 20, y)
    y += 10

    // Date de generation
    doc.setFontSize(10)
    doc.text(`Généré le ${new Date().toLocaleDateString('fr-FR')}`, 20, y)
    y += 15

    // Pour chaque personne
    summaryByPerson.forEach(person => {
      // Verifier si on a besoin d'une nouvelle page
      if (y > 250) {
        doc.addPage()
        y = 20
      }

      // Nom de la personne et total
      doc.setFontSize(14)
      doc.setFont('helvetica', 'bold')
      doc.text(printable(person.personName), 20, y)
      doc.text(money(person.totalRemaining), 190, y, { align: 'right' })
      y += 8

      // Categories
      person.byCategory.forEach(cat => {
        // Verifier si on a besoin d'une nouvelle page
        if (y > 250) {
          doc.addPage()
          y = 20
        }

        // Nom de la categorie et montant
        doc.setFontSize(11)
        doc.setFont('helvetica', 'bold')
        doc.text(printable(`  ${cat.categoryName}`), 25, y)
        doc.text(money(cat.amountRemaining), 190, y, { align: 'right' })
        y += 6

        // Transactions de cette categorie
        doc.setFontSize(9)
        doc.setFont('helvetica', 'normal')
        cat.reimbursements.forEach(r => {
          // Verifier si on a besoin d'une nouvelle page
          if (y > 265) {
            doc.addPage()
            y = 20
          }

          const description = r.transaction?.description || 'Transaction'
          const date = formatDate(r.transaction?.date)
          // Tronquer la description si trop longue
          const maxLength = 50
          const truncatedDesc =
            description.length > maxLength
              ? description.substring(0, maxLength) + '...'
              : description

          doc.setTextColor(100, 100, 100)
          doc.text(printable(`      - [${date}] ${truncatedDesc}`), 30, y)
          doc.text(money(r.amountRemaining), 190, y, {
            align: 'right',
          })
          y += 5

          // A debt paid in part: what was asked, so the rest makes sense
          if (r.amount - r.amountRemaining > 0.005) {
            doc.setFontSize(8)
            doc.setTextColor(130, 130, 130)
            doc.text(
              `        Reste sur ${money(r.amount)}, déjà réglé : ${money(round2(r.amount - r.amountRemaining))}`,
              35,
              y
            )
            y += 4
            doc.setFontSize(9)
          }

          // Afficher la note si elle existe
          if (r.note) {
            doc.setFontSize(8)
            doc.setFont('helvetica', 'italic')
            doc.setTextColor(130, 130, 130)
            const noteMaxLength = 70
            const truncatedNote =
              r.note.length > noteMaxLength
                ? r.note.substring(0, noteMaxLength) + '...'
                : r.note
            doc.text(printable(`        Note : ${truncatedNote}`), 35, y)
            y += 4
            doc.setFont('helvetica', 'normal')
            doc.setFontSize(9)
          }
        })

        doc.setTextColor(0, 0, 0)
        y += 3
      })

      y += 5
    })

    // Total general
    if (y > 260) {
      doc.addPage()
      y = 20
    }
    doc.setFontSize(14)
    doc.setFont('helvetica', 'bold')
    doc.line(20, y, 190, y)
    y += 8
    doc.text(totalLabel, 20, y)
    doc.text(money(totalDue), 190, y, { align: 'right' })

    return doc
  }

  /** Everyone's debts, for oneself. */
  function exportReimbursementsToPdf(
    summaryByPerson: PersonSummary[],
    totalDue: number
  ): void {
    buildPdf(
      'Récapitulatif des remboursements',
      summaryByPerson,
      totalDue,
      'Total général'
    ).save('remboursements.pdf')
  }

  /**
   * One person's debts, for them: nobody else's name or amounts in it.
   *
   * On a phone the share sheet takes the file straight to a message; a
   * device without one saves it. Resolves to what happened, so the caller
   * can say it — nothing at all when the sheet was closed.
   */
  async function sendPersonPdf(
    person: PersonSummary
  ): Promise<'shared' | 'saved' | 'cancelled'> {
    const doc = buildPdf(
      `Remboursements · ${person.personName}`,
      [person],
      person.totalRemaining,
      'Reste à rembourser'
    )
    const name = fileNameFor(person.personName)
    if (canShareFiles()) {
      const file = new File([doc.output('blob')], name, {
        type: 'application/pdf',
      })
      try {
        await navigator.share({ files: [file] })
        return 'shared'
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError')
          return 'cancelled'
        // Refused by the browser: the file is still worth having.
      }
    }
    doc.save(name)
    return 'saved'
  }

  return { exportReimbursementsToPdf, sendPersonPdf }
}
