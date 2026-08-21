import * as fs from 'fs'
import * as path from 'path'
import { v4 as uuidv4 } from 'uuid'
import { NexusConfig, WatchedProject, DEFAULT_CONFIG } from '@shared/nexus-api'
import { encryptApiKey, decryptApiKey } from './safe-storage'

const PROJECT_COLORS = [
  '#3b82f6', // blue
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#f59e0b', // amber
  '#10b981', // emerald
  '#ef4444', // red
  '#06b6d4', // cyan
  '#f97316', // orange
  '#84cc16', // lime
  '#6366f1' // indigo
]

/**
 * Deeply merges source into target.
 * Arrays in source overwrite arrays in target.
 * @param target The target object.
 * @param source The source object.
 * @returns A new merged object.
 */
function deepMerge<T = unknown>(target: unknown, source: unknown): T {
  if (target === null || target === undefined) return source as T
  if (source === null || source === undefined) return target as T

  if (typeof target !== 'object' || typeof source !== 'object') {
    return (source !== undefined ? source : target) as T
  }

  if (Array.isArray(target) && Array.isArray(source)) {
    return source as unknown as T // Replace arrays
  }

  const targetObj = target as Record<string, unknown>
  const sourceObj = source as Record<string, unknown>
  const result: Record<string, unknown> = { ...targetObj }
  for (const key of Object.keys(sourceObj)) {
    if (
      sourceObj[key] instanceof Object &&
      !Array.isArray(sourceObj[key]) &&
      targetObj[key] !== undefined
    ) {
      result[key] = deepMerge(targetObj[key], sourceObj[key])
    } else {
      result[key] = sourceObj[key]
    }
  }
  return result as T
}

/**
 * A JSON-based configuration store for Nexus Dashboard.
 */
export class ConfigStore {
  private configPath: string
  private config: NexusConfig

  /**
   * Initializes the ConfigStore.
   * @param configPath The absolute path where the config JSON should be stored.
   */
  constructor(configPath: string) {
    this.configPath = configPath
    this.config = this.load()
  }

  /**
   * Loads the configuration from disk, applying defaults and decrypting API keys.
   * @returns The loaded NexusConfig.
   */
  private load(): NexusConfig {
    if (!fs.existsSync(this.configPath)) {
      this.config = deepMerge<NexusConfig>({}, DEFAULT_CONFIG)
      this.save()
      return this.config
    }

    try {
      const data = fs.readFileSync(this.configPath, 'utf-8')
      const parsed = JSON.parse(data) as Partial<NexusConfig>

      // Decrypt API key if present
      if (parsed.ai?.apiKey) {
        parsed.ai.apiKey = decryptApiKey(parsed.ai.apiKey)
      }

      // Merge with defaults to ensure all fields exist
      return deepMerge<NexusConfig>(DEFAULT_CONFIG, parsed)
    } catch (error) {
      console.error('Failed to load config, falling back to default:', error)
      return deepMerge<NexusConfig>({}, DEFAULT_CONFIG)
    }
  }

  /**
   * Saves the configuration to disk atomically, encrypting the API key.
   */
  private save(config: NexusConfig = this.config): void {
    try {
      const configToSave = deepMerge<NexusConfig>({}, config)

      // Encrypt API key before saving
      if (configToSave.ai?.apiKey) {
        configToSave.ai.apiKey = encryptApiKey(configToSave.ai.apiKey)
      }

      const tempPath = `${this.configPath}.tmp`
      const dir = path.dirname(this.configPath)

      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }

      fs.writeFileSync(tempPath, JSON.stringify(configToSave, null, 2), 'utf-8')
      fs.renameSync(tempPath, this.configPath)
    } catch (error) {
      console.error('Failed to save config:', error)
      throw error
    }
  }

  /**
   * Retrieves the current configuration.
   * @returns The current NexusConfig.
   */
  public get(): NexusConfig {
    return this.config
  }

  /**
   * Updates the configuration with the given partial updates.
   * @param updates The updates to apply.
   * @returns The newly updated NexusConfig.
   */
  public update(updates: Partial<NexusConfig>): NexusConfig {
    const nextConfig = deepMerge<NexusConfig>(this.config, updates)
    this.save(nextConfig)
    this.config = nextConfig
    return nextConfig
  }

  /**
   * Retrieves the list of watched projects.
   * @returns An array of WatchedProject.
   */
  public getProjects(): WatchedProject[] {
    return this.config.projects
  }

  /**
   * Adds a new project to watch.
   * @param projectPath The absolute path of the project.
   * @param name The name of the project.
   * @returns The created WatchedProject.
   */
  public addProject(projectPath: string, name: string): WatchedProject {
    if (!fs.existsSync(projectPath)) {
      throw new Error(`Project path does not exist: ${projectPath}`)
    }

    const color = PROJECT_COLORS[Math.floor(Math.random() * PROJECT_COLORS.length)]

    const newProject: WatchedProject = {
      id: uuidv4(),
      name,
      path: projectPath,
      color,
      enabled: true,
      customIgnorePatterns: [],
      notes: '',
      tags: [],
      addedAt: Date.now(),
      lastActivity: null
    }

    this.config.projects.push(newProject)
    this.save()
    return newProject
  }

  /**
   * Removes a project by its ID.
   * @param id The ID of the project to remove.
   */
  public removeProject(id: string): void {
    const index = this.config.projects.findIndex((p) => p.id === id)
    if (index !== -1) {
      this.config.projects.splice(index, 1)
      this.save()
    }
  }

  /**
   * Updates a specific project.
   * @param id The ID of the project to update.
   * @param updates The fields to update on the project.
   * @returns The updated WatchedProject.
   */
  public updateProject(id: string, updates: Partial<WatchedProject>): WatchedProject {
    const project = this.config.projects.find((p) => p.id === id)
    if (!project) {
      throw new Error(`Project with ID ${id} not found`)
    }

    Object.assign(project, updates)
    this.save()
    return project
  }
}
