import { describe, it, expect, afterEach } from 'vitest'
import { createE2eDatabase } from './e2e-database'
import type { E2eDatabase } from './e2e-database'

/** Dropping the e-mail takes the column, and nothing else of the person. */
describe('Drop person e-mail migration (e2e)', () => {
  let db: E2eDatabase | undefined

  afterEach(async () => {
    await db?.close()
    db = undefined
  })

  it('keeps the persons, with or without an e-mail', async () => {
    db = await createE2eDatabase({
      stopBefore: '20261231130000_drop_person_email',
    })
    await db.query(
      `INSERT INTO app.users (id, supabase_id, email, updated_at) VALUES ('u1', 's1', 'u1@e2e.invalid', now())`
    )
    await db.query(
      `INSERT INTO app.persons (id, user_id, name, email, updated_at)
       VALUES ('p1', 'u1', 'Alice', 'alice@e2e.invalid', now()),
              ('p2', 'u1', 'Bob', NULL, now())`
    )

    // The server that goes live before the migration reads them already.
    expect(await db.prisma.person.count()).toBe(2)

    await db.applyRemainingMigrations()

    const persons = await db.prisma.person.findMany({
      orderBy: { name: 'asc' },
    })
    expect(persons.map(p => [p.id, p.name, p.userId])).toEqual([
      ['p1', 'Alice', 'u1'],
      ['p2', 'Bob', 'u1'],
    ])
    expect(persons[0]).not.toHaveProperty('email')
    const columns = await db.prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'app' AND table_name = 'persons'`
    expect(columns.map(c => c.column_name)).not.toContain('email')
    // The account's own e-mail is another column, untouched.
    expect((await db.prisma.user.findFirstOrThrow()).email).toBe(
      'u1@e2e.invalid'
    )
  })
})
