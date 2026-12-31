import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { usePdfExport } from './usePdfExport'

// Mock jsPDF
const mockText = vi.fn()
const mockSetFontSize = vi.fn()
const mockSetFont = vi.fn()
const mockSetTextColor = vi.fn()
const mockLine = vi.fn()
const mockAddPage = vi.fn()
const mockSave = vi.fn()
const mockOutput = vi.fn(() => new Blob(['pdf']))

vi.mock('jspdf', () => {
  return {
    // `new jsPDF()` needs a constructible implementation: vitest calls it
    // with `new`, and an arrow function cannot be.
    default: vi.fn(function () {
      return {
        text: mockText,
        setFontSize: mockSetFontSize,
        setFont: mockSetFont,
        setTextColor: mockSetTextColor,
        line: mockLine,
        addPage: mockAddPage,
        save: mockSave,
        output: mockOutput,
      }
    }),
  }
})

describe('usePdfExport', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('exportReimbursementsToPdf', () => {
    it('should create PDF with title and date', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      exportReimbursementsToPdf([], 0)

      // Verify title
      expect(mockSetFontSize).toHaveBeenCalledWith(18)
      expect(mockText).toHaveBeenCalledWith(
        'Récapitulatif des remboursements',
        20,
        20
      )

      // Verify date generation text
      expect(mockSetFontSize).toHaveBeenCalledWith(10)
      expect(mockText).toHaveBeenCalledWith(
        expect.stringContaining('Généré le'),
        20,
        30
      )
    })

    it('should display person name and total', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Jean Dupont',
          totalRemaining: 150.5,
          byCategory: [],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 150.5)

      expect(mockSetFontSize).toHaveBeenCalledWith(14)
      expect(mockSetFont).toHaveBeenCalledWith('helvetica', 'bold')
      expect(mockText).toHaveBeenCalledWith(
        'Jean Dupont',
        20,
        expect.any(Number)
      )
      // Currency uses non-breaking space (\\u00A0)
      expect(mockText).toHaveBeenCalledWith(
        expect.stringMatching(/150,50\s?€/),
        190,
        expect.any(Number),
        { align: 'right' }
      )
    })

    it('should display categories with amounts', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Jean Dupont',
          totalRemaining: 100,
          byCategory: [
            {
              categoryId: 'cat-1',
              categoryName: 'Alimentation',
              amountRemaining: 60,
              reimbursements: [],
            },
            {
              categoryId: 'cat-2',
              categoryName: 'Transport',
              amountRemaining: 40,
              reimbursements: [],
            },
          ],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 100)

      expect(mockText).toHaveBeenCalledWith(
        '  Alimentation',
        25,
        expect.any(Number)
      )
      expect(mockText).toHaveBeenCalledWith(
        expect.stringMatching(/60,00\s?€/),
        190,
        expect.any(Number),
        { align: 'right' }
      )
      expect(mockText).toHaveBeenCalledWith(
        '  Transport',
        25,
        expect.any(Number)
      )
      expect(mockText).toHaveBeenCalledWith(
        expect.stringMatching(/40,00\s?€/),
        190,
        expect.any(Number),
        { align: 'right' }
      )
    })

    it('should display transaction details with date and description', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Jean Dupont',
          totalRemaining: 50,
          byCategory: [
            {
              categoryId: 'cat-1',
              categoryName: 'Alimentation',
              amountRemaining: 50,
              reimbursements: [
                {
                  id: 'reimb-1',
                  transactionId: 'tx-1',
                  amount: 50,
                  amountRemaining: 50,
                  note: null,
                  transaction: {
                    id: 'tx-1',
                    date: '2024-01-15T10:00:00.000Z',
                    description: 'Restaurant Le Petit Bistro',
                    amount: 50,
                  },
                },
              ],
            },
          ],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 50)

      expect(mockText).toHaveBeenCalledWith(
        '      - [15/01/2024] Restaurant Le Petit Bistro',
        30,
        expect.any(Number)
      )
    })

    it('should truncate long descriptions', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const longDescription =
        'This is a very long description that exceeds the maximum length of fifty characters and should be truncated'

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Jean Dupont',
          totalRemaining: 50,
          byCategory: [
            {
              categoryId: 'cat-1',
              categoryName: 'Alimentation',
              amountRemaining: 50,
              reimbursements: [
                {
                  id: 'reimb-1',
                  transactionId: 'tx-1',
                  amount: 50,
                  amountRemaining: 50,
                  note: null,
                  transaction: {
                    id: 'tx-1',
                    date: '2024-01-15T10:00:00.000Z',
                    description: longDescription,
                    amount: 50,
                  },
                },
              ],
            },
          ],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 50)

      // Check that description is truncated to 50 chars + "..."
      expect(mockText).toHaveBeenCalledWith(
        expect.stringMatching(/^\s+- \[15\/01\/2024\] .{50}\.\.\.$/),
        30,
        expect.any(Number)
      )
    })

    it('should display note in italics when present', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Jean Dupont',
          totalRemaining: 50,
          byCategory: [
            {
              categoryId: 'cat-1',
              categoryName: 'Alimentation',
              amountRemaining: 50,
              reimbursements: [
                {
                  id: 'reimb-1',
                  transactionId: 'tx-1',
                  amount: 50,
                  amountRemaining: 50,
                  note: 'Repas equipe',
                  transaction: {
                    id: 'tx-1',
                    date: '2024-01-15T10:00:00.000Z',
                    description: 'Restaurant',
                    amount: 50,
                  },
                },
              ],
            },
          ],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 50)

      expect(mockSetFont).toHaveBeenCalledWith('helvetica', 'italic')
      expect(mockText).toHaveBeenCalledWith(
        '        Note : Repas equipe',
        35,
        expect.any(Number)
      )
    })

    it('should truncate long notes', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const longNote =
        'This is a very long note that exceeds seventy characters and should be truncated to fit on the page properly'

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Jean Dupont',
          totalRemaining: 50,
          byCategory: [
            {
              categoryId: 'cat-1',
              categoryName: 'Alimentation',
              amountRemaining: 50,
              reimbursements: [
                {
                  id: 'reimb-1',
                  transactionId: 'tx-1',
                  amount: 50,
                  amountRemaining: 50,
                  note: longNote,
                  transaction: {
                    id: 'tx-1',
                    date: '2024-01-15T10:00:00.000Z',
                    description: 'Restaurant',
                    amount: 50,
                  },
                },
              ],
            },
          ],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 50)

      // Note should be truncated to 70 chars + "..."
      expect(mockText).toHaveBeenCalledWith(
        expect.stringMatching(/^\s+Note : .{70}\.\.\.$/),
        35,
        expect.any(Number)
      )
    })

    it('should display total general with line separator', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Jean Dupont',
          totalRemaining: 250.75,
          byCategory: [],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 250.75)

      expect(mockLine).toHaveBeenCalledWith(
        20,
        expect.any(Number),
        190,
        expect.any(Number)
      )
      expect(mockText).toHaveBeenCalledWith(
        'Total général',
        20,
        expect.any(Number)
      )
      expect(mockText).toHaveBeenCalledWith(
        expect.stringMatching(/250,75\s?€/),
        190,
        expect.any(Number),
        { align: 'right' }
      )
    })

    it('should save PDF with correct filename', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      exportReimbursementsToPdf([], 0)

      expect(mockSave).toHaveBeenCalledWith('remboursements.pdf')
    })

    it('should handle multiple persons', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Jean Dupont',
          totalRemaining: 100,
          byCategory: [],
        },
        {
          personId: 'person-2',
          personName: 'Marie Martin',
          totalRemaining: 200,
          byCategory: [],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 300)

      expect(mockText).toHaveBeenCalledWith(
        'Jean Dupont',
        20,
        expect.any(Number)
      )
      expect(mockText).toHaveBeenCalledWith(
        'Marie Martin',
        20,
        expect.any(Number)
      )
      expect(mockText).toHaveBeenCalledWith(
        expect.stringMatching(/300,00\s?€/),
        190,
        expect.any(Number),
        { align: 'right' }
      )
    })

    it('should not display note section when note is null', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Jean Dupont',
          totalRemaining: 50,
          byCategory: [
            {
              categoryId: 'cat-1',
              categoryName: 'Alimentation',
              amountRemaining: 50,
              reimbursements: [
                {
                  id: 'reimb-1',
                  transactionId: 'tx-1',
                  amount: 50,
                  amountRemaining: 50,
                  note: null,
                  transaction: {
                    id: 'tx-1',
                    date: '2024-01-15T10:00:00.000Z',
                    description: 'Restaurant',
                    amount: 50,
                  },
                },
              ],
            },
          ],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 50)

      // Should not have called text with "Note:" prefix
      const noteCallFound = mockText.mock.calls.some(
        call => typeof call[0] === 'string' && call[0].includes('Note:')
      )
      expect(noteCallFound).toBe(false)
    })

    it('should format currency in French locale', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Test',
          totalRemaining: 1234.56,
          byCategory: [],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 1234.56)

      // French format: spaces as thousand separators, comma as decimal
      expect(mockText).toHaveBeenCalledWith(
        expect.stringMatching(/1[\s\u00A0]?234,56\s?€/),
        190,
        expect.any(Number),
        { align: 'right' }
      )
    })

    it('should fallback to default values when transaction is missing', () => {
      const { exportReimbursementsToPdf } = usePdfExport()

      const summaryByPerson = [
        {
          personId: 'person-1',
          personName: 'Jean Dupont',
          totalRemaining: 50,
          byCategory: [
            {
              categoryId: 'cat-1',
              categoryName: 'Alimentation',
              amountRemaining: 50,
              reimbursements: [
                {
                  id: 'reimb-1',
                  transactionId: 'tx-1',
                  amount: 50,
                  amountRemaining: 50,
                  note: null,
                  // No transaction object
                },
              ],
            },
          ],
        },
      ]

      exportReimbursementsToPdf(summaryByPerson, 50)

      // Should use default values
      expect(mockText).toHaveBeenCalledWith(
        '      - [—] Transaction',
        30,
        expect.any(Number)
      )
    })
  })

  const printed = () => mockText.mock.calls.map(call => String(call[0]))

  /** 1 536 € owed, 200 € of it already settled. */
  const sophie = {
    personId: 'p1',
    personName: 'Sophie Léa',
    totalRemaining: 1336,
    byCategory: [
      {
        categoryName: 'Logement',
        amountRemaining: 1336,
        reimbursements: [
          {
            id: 'r1',
            transactionId: 't1',
            amount: 1536,
            amountRemaining: 1336,
            note: 'Merci 🙏',
            transaction: {
              id: 't1',
              date: '2026-12-10T10:00:00.000Z',
              description: 'Gîte',
              amount: -1840,
            },
          },
        ],
      },
    ],
  }

  it('writes only what the PDF font can print', () => {
    usePdfExport().exportReimbursementsToPdf([sophie], 1336)

    expect(printed()).toContain('1 336,00 €')
    for (const text of printed()) {
      expect(text).toMatch(/^[\u0020-\u007e\u00a1-\u00ff€]*$/)
    }
  })

  it('says what was asked when a debt is settled in part', () => {
    usePdfExport().exportReimbursementsToPdf([sophie], 1336)

    expect(printed().map(t => t.trim())).toContain(
      'Reste sur 1 536,00 €, déjà réglé : 200,00 €'
    )
  })

  describe('sendPersonPdf', () => {
    const share = vi.fn()

    function onPhone(canShare: boolean) {
      vi.stubGlobal('matchMedia', () => ({ matches: true }))
      Object.assign(navigator, { share, canShare: () => canShare })
    }

    afterEach(() => {
      vi.unstubAllGlobals()
      Object.assign(navigator, { share: undefined, canShare: undefined })
      share.mockReset()
    })

    it("saves one person's file on a desk, under their name", async () => {
      await expect(usePdfExport().sendPersonPdf(sophie)).resolves.toBe('saved')

      expect(mockSave).toHaveBeenCalledWith('remboursements-sophie-lea.pdf')
      expect(printed()).toContain('Remboursements · Sophie Léa')
      expect(printed()).toContain('Reste à rembourser')
    })

    it('opens the share sheet with the file on a phone', async () => {
      onPhone(true)
      share.mockResolvedValue(undefined)

      await expect(usePdfExport().sendPersonPdf(sophie)).resolves.toBe('shared')

      const { files } = share.mock.calls.at(-1)?.[0] as { files: File[] }
      expect(files.map(f => f.name)).toEqual(['remboursements-sophie-lea.pdf'])
      expect(mockSave).not.toHaveBeenCalled()
    })

    it('does nothing more when the sheet is closed', async () => {
      onPhone(true)
      share.mockRejectedValue(new DOMException('closed', 'AbortError'))

      await expect(usePdfExport().sendPersonPdf(sophie)).resolves.toBe(
        'cancelled'
      )
      expect(mockSave).not.toHaveBeenCalled()
    })

    it('falls back to the file when sharing is refused', async () => {
      onPhone(true)
      share.mockRejectedValue(new DOMException('no', 'NotAllowedError'))

      await expect(usePdfExport().sendPersonPdf(sophie)).resolves.toBe('saved')
      expect(mockSave).toHaveBeenCalled()
    })
  })
})
