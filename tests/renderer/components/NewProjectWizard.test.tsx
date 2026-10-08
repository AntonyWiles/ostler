// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { NewProjectWizard } from '@renderer/components/NewProjectWizard'
import type { NewProjectRequest, RendererProject } from '@shared/nexus-api'
import { installNexusApi } from '../fixtures/nexus-api'

function project(path: string | null): RendererProject {
  return {
    id: 'p1',
    name: 'Wedding',
    path,
    color: '#3b82f6',
    enabled: true,
    customIgnorePatterns: [],
    notes: '',
    tags: [],
    addedAt: 0,
    lastActivity: null,
    hasAutomationToken: false
  }
}

function setup() {
  const requests: NewProjectRequest[] = []
  installNexusApi({
    getNewProjectDefaults: async () => ({
      ok: true,
      value: {
        parentPath: 'C:\\projects',
        gitAvailable: true,
        gitIdentityConfigured: true,
        colors: ['#3b82f6', '#ec4899']
      }
    }),
    checkNewProjectLocation: async (parentPath, folderName) => ({
      ok: true,
      value: { projectPath: `${parentPath}\\${folderName}`, problem: null }
    }),
    browseForFolder: async () => ({ ok: true, value: 'C:\\projects\\site' }),
    createProject: async (request) => {
      requests.push(request)
      const folder =
        request.folder === null
          ? null
          : request.folder.kind === 'existing'
            ? request.folder.path
            : `${request.folder.parentPath}\\${request.folder.folderName}`
      return {
        ok: true,
        value: {
          project: { ...project(folder), name: request.name },
          createdFiles: [],
          gitInitialized: false,
          committed: false,
          warnings: []
        }
      }
    }
  })
  const onCreated = vi.fn()
  render(<NewProjectWizard onClose={vi.fn()} onCreated={onCreated} onOpen={vi.fn()} />)
  return { requests, onCreated }
}

describe('NewProjectWizard', () => {
  it('starts by asking where the project lives, with "Just in Nexus" chosen', () => {
    setup()
    expect(screen.getByRole('group', { name: 'Where does this project live?' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Just in Nexus' })).toHaveProperty('checked', true)
    expect(screen.getByText(/For most projects/)).toBeTruthy()
  })

  it('creates a project with no folder after the name and colour', async () => {
    const { requests, onCreated } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Wedding' } })
    await waitFor(() => screen.getByRole('radio', { name: 'Pink' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Pink' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(requests[0]).toMatchObject({ name: 'Wedding', color: '#ec4899', folder: null })
    expect(screen.getByText(/link a folder in Settings › Projects/)).toBeTruthy()
  })

  it('uses a picked existing folder, naming the project after it', async () => {
    const { requests } = setup()
    fireEvent.click(screen.getByRole('radio', { name: 'A folder on this PC' }))
    fireEvent.click(screen.getByRole('button', { name: 'Browse…' }))
    await waitFor(() =>
      expect(screen.getByLabelText('Folder')).toHaveProperty('value', 'C:\\projects\\site')
    )
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByLabelText('Project name')).toHaveProperty('value', 'site')
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    await waitFor(() => expect(requests).toHaveLength(1))
    expect(requests[0].folder).toEqual({ kind: 'existing', path: 'C:\\projects\\site' })
  })

  it('keeps the new-folder setup and review steps', async () => {
    const { requests } = setup()
    fireEvent.click(screen.getByRole('radio', { name: 'A new folder' }))
    fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: 'thesis' } })
    await waitFor(() => expect(screen.getByText(/Will be created at/)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('checkbox', { name: 'Initialize a Git repository' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))

    await waitFor(() => expect(requests).toHaveLength(1))
    expect(requests[0].folder).toMatchObject({
      kind: 'new',
      parentPath: 'C:\\projects',
      folderName: 'thesis',
      initGit: true
    })
  })
})
