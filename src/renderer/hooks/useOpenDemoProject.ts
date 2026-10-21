import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useOstler } from '../context/OstlerContext'
import { projectPath } from '../navigation/paths'
import { useToast } from '../ui'
import { t } from '@shared/i18n'
import { DEMO_PROJECTS, isDemoProject, type DemoKind } from './sample-project'

/**
 * "Open the demo project" (P5.8): opens that demo if there is one, otherwise
 * creates it from its built-in package, with no folder, and opens it. It is
 * a project like any other, so it is removed like one. Left out, the kind is
 * the simple demo, the sample project.
 */
export function useOpenDemoProject(): (kind?: DemoKind) => Promise<void> {
  const { projects, refreshProjects } = useOstler()
  const navigate = useNavigate()
  const { toast } = useToast()
  return useCallback(
    async (kind: DemoKind = 'simple') => {
      const existing = projects.find((project) => isDemoProject(project, kind))
      if (existing) {
        navigate(projectPath(existing.id))
        return
      }
      const demo = DEMO_PROJECTS[kind]
      const result = await window.ostlerAPI.createProject({
        name: demo.name,
        color: '',
        tags: [],
        notes: '',
        folder: null,
        templateId: demo.templateId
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
    },
    [projects, refreshProjects, navigate, toast]
  )
}
