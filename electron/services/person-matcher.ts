import type Database from 'better-sqlite3'
import { v4 as uuidv4 } from 'uuid'
import { paletteColorFor } from '@shared/project-colors'
import { DEFAULT_WORKING_DAYS } from '@shared/ostler-api'
import { PeopleRepository } from './database/people-repository'

/**
 * Finds the person a package or an import names, or creates them (people
 * are global, D5). Archived people count, so an import never makes a second
 * "Alex Chen". Packages match names exactly; imports ignore case, since
 * other tools write names however they like. `created` lists the people
 * added, so a failed project creation can take them away again.
 */
export class PersonMatcher {
  readonly created: string[] = []
  private readonly repository: PeopleRepository
  private readonly known: { id: string; name: string }[]

  constructor(
    db: Database.Database,
    private readonly ignoreCase: boolean
  ) {
    this.repository = new PeopleRepository(db)
    this.known = this.repository.list(true).map(({ id, name }) => ({ id, name }))
  }

  private same(a: string, b: string): boolean {
    return this.ignoreCase ? a.toLowerCase() === b.toLowerCase() : a === b
  }

  resolve(name: string, initials = '', color: string | null = null): string {
    const match = this.known.find((person) => this.same(person.name, name))
    if (match) return match.id
    const id = uuidv4()
    this.repository.insert({
      id,
      name,
      initials,
      color: color ?? paletteColorFor(id),
      isMe: false,
      weeklyCapacityHours: null,
      workingDays: [...DEFAULT_WORKING_DAYS],
      at: Date.now()
    })
    this.known.push({ id, name })
    this.created.push(id)
    return id
  }
}
