import Database from 'better-sqlite3'
import { v4 as uuidv4 } from 'uuid'
import type { CreatePersonInput, Person, UpdatePersonInput } from '@shared/nexus-api'
import { isHexColor, paletteColorFor } from '@shared/project-colors'
import { PeopleRepository } from './database/people-repository'
import { t } from '@shared/i18n'

const MAX_NAME = 80
const MAX_INITIALS = 3

/**
 * People you assign work to (D5): records, not accounts, shared by every
 * project. Every surface (IPC, the automation API) goes through here, so the
 * rules are the same everywhere: a name is required, initials follow the
 * name unless set, a colour comes from the project palette by a stable hash
 * of the id unless chosen, and at most one person is Me. Archiving keeps a
 * person's assignments and only hides them from pickers.
 */
export class PeopleService {
  private readonly db: Database.Database
  private readonly repository: PeopleRepository

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.repository = new PeopleRepository(this.db)
  }

  close(): void {
    this.db.close()
  }

  list(options: { includeArchived?: boolean } = {}): Person[] {
    return this.repository.list(Boolean(options.includeArchived))
  }

  get(id: string): Person {
    return this.require(id)
  }

  getMe(): Person | null {
    return this.repository.getMe()
  }

  create(input: CreatePersonInput): Person {
    const id = uuidv4()
    const now = Date.now()
    this.repository.insert({
      id,
      name: this.name(input?.name),
      initials: this.initials(input?.initials),
      color: input?.color === undefined ? paletteColorFor(id) : this.color(input.color),
      isMe: false,
      at: now
    })
    return this.require(id)
  }

  update(id: string, updates: UpdatePersonInput): Person {
    const current = this.require(id)
    this.repository.update(id, {
      name: updates?.name === undefined ? current.name : this.name(updates.name),
      initials:
        updates?.initials === undefined
          ? this.repository.storedInitials(id)
          : this.initials(updates.initials),
      color: updates?.color === undefined ? current.color : this.color(updates.color),
      at: Date.now()
    })
    return this.require(id)
  }

  /** Hides a person from pickers. Their tasks stay assigned to them. */
  archive(id: string): Person {
    const current = this.require(id)
    if (current.isMe) throw new Error(t('errors:peopleService.chooseSomeoneElseBefore'))
    if (current.archivedAt === null) this.repository.setArchivedAt(id, Date.now(), Date.now())
    return this.require(id)
  }

  unarchive(id: string): Person {
    this.require(id)
    this.repository.setArchivedAt(id, null, Date.now())
    return this.require(id)
  }

  /** Makes this person Me; whoever was Me before no longer is. */
  setMe(id: string): Person {
    const current = this.require(id)
    if (current.archivedAt !== null) throw new Error(t('errors:peopleService.unarchivePersonFirst'))
    this.repository.setMe(id, Date.now())
    return this.require(id)
  }

  /**
   * At start-up: makes sure someone is Me, named after the Windows user when
   * nobody is yet. P8.1 asks for a name on first run instead.
   */
  ensureMe(userName: string): Person {
    const existing = this.repository.getMe()
    if (existing) return existing
    const name = userName.trim().slice(0, MAX_NAME) || 'Me'
    const person = this.create({ name })
    return this.setMe(person.id)
  }

  /** Whether a live or archived person has this id: an assignee must exist. */
  exists(id: string): boolean {
    return this.repository.get(id) !== null
  }

  private require(id: string): Person {
    if (typeof id !== 'string' || !id) throw new Error(t('errors:peopleService.personNotFound'))
    const person = this.repository.get(id)
    if (!person) throw new Error(t('errors:peopleService.personNotFound'))
    return person
  }

  private name(value: unknown): string {
    if (typeof value !== 'string' || !value.trim())
      throw new Error(t('errors:peopleService.personNeedsName'))
    if (value.trim().length > MAX_NAME) {
      throw new Error(t('errors:peopleService.nameCanMostCharacters', { MAX_NAME }))
    }
    return value.trim()
  }

  /** '' means "follow the name". */
  private initials(value: unknown): string {
    if (value === undefined || value === null) return ''
    if (typeof value !== 'string') throw new Error('Initials must be text')
    const trimmed = value.trim().toUpperCase()
    if ([...trimmed].length > MAX_INITIALS) {
      throw new Error(t('errors:peopleService.initialsCanMostLetters', { MAX_INITIALS }))
    }
    return trimmed
  }

  private color(value: unknown): string {
    if (!isHexColor(value)) throw new Error(t('errors:peopleService.colourMustLookLike'))
    return value.toLowerCase()
  }
}
