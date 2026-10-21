import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { BRAND } from '@shared/brand'
import { SAMPLE_TEMPLATE_ID } from '@shared/ostler-api'
import { useOstler } from '../context/OstlerContext'
import { projectPath } from '../navigation/paths'
import { useToast } from '../ui'
import { t } from '@shared/i18n'
import { isSampleProject } from './sample-project'

/**
 * "Open the sample project" (P5.8): opens the sample project if there is one,
 * otherwise creates it from its built-in package, with no folder, and opens
 * it. It is a project like any other, so it is removed like one.
 */
export function useOpenSampleProject(): () => Promise<void> {
  const { projects, refreshProjects } = useOstler()
  const navigate = useNavigate()
  const { toast } = useToast()
  return useCallback(async () => {
    const existing = projects.find(isSampleProject)
    if (existing) {
      navigate(projectPath(existing.id))
      return
    }
    const result = await window.ostlerAPI.createProject({
      name: BRAND.sampleProjectName,
      color: '',
      tags: [],
      notes: '',
      folder: null,
      templateId: SAMPLE_TEMPLATE_ID
    })
    if (!result.ok) {
      toast({
        title: t('views:useOpenSampleProject.couldntOpenSampleProject'),
        body: result.error,
        tone: 'danger'
      })
      return
    }
    await refreshProjects()
    navigate(projectPath(result.value.project.id))
  }, [projects, refreshProjects, navigate, toast])
}
