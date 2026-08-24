import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { PDFParse } from 'pdf-parse'
import type {
  ProjectKnowledgeDocument,
  ProjectKnowledgeScanResult,
  WatchedProject
} from '@shared/nexus-api'
import type { EventDatabase } from './event-database'

const TEXT_EXTENSIONS = new Set([
  '.md',
  '.mdx',
  '.txt',
  '.csv',
  '.tsv',
  '.rst',
  '.adoc',
])
const DOCUMENT_EXTENSIONS = new Set([...TEXT_EXTENSIONS, '.pdf'])
const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  'coverage',
  '.cache'
])
const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_CONTENT_CHARS = 120_000

export class ProjectKnowledgeService {
  constructor(private readonly database: EventDatabase) {}

  async scan(project: WatchedProject): Promise<ProjectKnowledgeScanResult> {
    const root = fs.realpathSync.native(project.path)
    const result: ProjectKnowledgeScanResult = { scanned: 0, indexed: 0, skipped: 0, errors: [] }
    const documents: ProjectKnowledgeDocument[] = []
    const ignoredPaths = new Set(
      this.database.getProjectKnowledgeIgnores(project.id).map((item) => item.relativePath)
    )
    const scanFolder = async (directory: string): Promise<void> => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.isSymbolicLink() || IGNORED_DIRS.has(entry.name)) {
          result.skipped++
          continue
        }
        const absolute = path.join(directory, entry.name)
        const resolved = path.resolve(absolute)
        if (resolved !== root && !resolved.startsWith(root + path.sep)) continue
        if (entry.isDirectory()) continue
        result.scanned++
        const extension = path.extname(entry.name).toLowerCase()
        if (!DOCUMENT_EXTENSIONS.has(extension)) {
          result.skipped++
          continue
        }
        try {
          const relativePath = path.relative(root, absolute).replace(/\\/g, '/')
          if (ignoredPaths.has(relativePath)) {
            result.skipped++
            continue
          }
          const stat = fs.statSync(absolute)
          if (stat.size > MAX_FILE_BYTES) {
            result.skipped++
            continue
          }
          const existing = this.database
            .getProjectKnowledge(project.id)
            .find((item) => item.relativePath === relativePath)
          const unchanged =
            existing?.modifiedAt === stat.mtimeMs && existing.sizeBytes === stat.size
          let content = existing?.content ?? ''
          if (!unchanged && extension === '.pdf') {
            const parser = new PDFParse({ data: fs.readFileSync(absolute) })
            try {
              content = (await parser.getText()).text
            } finally {
              await parser.destroy()
            }
          } else if (!unchanged) content = fs.readFileSync(absolute, 'utf8')
          documents.push({
            id:
              existing?.id ??
              createHash('sha256')
                .update(`${project.id}:${relativePath}`)
                .digest('hex')
                .slice(0, 32),
            projectId: project.id,
            relativePath,
            extension: extension.slice(1),
            title: path.basename(relativePath),
            content: content.trim().slice(0, MAX_CONTENT_CHARS),
            sizeBytes: stat.size,
            modifiedAt: stat.mtimeMs,
            indexedAt: Date.now(),
            status: existing?.status ?? 'needs-review',
            feedback: existing?.feedback ?? ''
          })
          result.indexed++
        } catch (error) {
          result.errors.push(`${entry.name}: ${String(error)}`)
        }
      }
    }
    for (const folder of this.database.getProjectKnowledgeFolders(project.id)) {
      try {
        const directory = fs.realpathSync.native(folder.path)
        if (directory !== root && !directory.startsWith(root + path.sep)) {
          result.errors.push(`${folder.path}: folder is outside the project`)
          continue
        }
        await scanFolder(directory)
      } catch (error) {
        result.errors.push(`${folder.path}: ${String(error)}`)
      }
    }
    this.database.replaceProjectKnowledge(project.id, documents)
    return result
  }
}
