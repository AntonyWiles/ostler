// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { RendererConfig } from '@shared/nexus-api'
import {
  canPlanAndSplit,
  FeaturesProvider,
  featuresFromConfig,
  ProjectFeaturesProvider,
  StaticFeaturesProvider,
  useFeatures
} from '@renderer/navigation/features'
import { installNexusApi, RENDERER_DEFAULT_CONFIG } from '../fixtures/nexus-api'

function config(agents: boolean, ai: boolean): RendererConfig {
  return {
    ...RENDERER_DEFAULT_CONFIG,
    harness: { ...RENDERER_DEFAULT_CONFIG.harness, enabled: agents },
    ai: { ...RENDERER_DEFAULT_CONFIG.ai, model: 'gpt-4o', hasApiKey: ai }
  }
}

function Probe() {
  const features = useFeatures()
  return <p>{`agents=${features.agents} ai=${features.ai} loaded=${features.loaded}`}</p>
}

describe('useFeatures', () => {
  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true]
  ])('reads agents=%s and ai=%s from the config', async (agents, ai) => {
    expect(featuresFromConfig(config(agents, ai))).toEqual({ agents, ai, loaded: true })

    installNexusApi({ getConfig: async () => ({ ok: true, value: config(agents, ai) }) })
    render(
      <FeaturesProvider>
        <Probe />
      </FeaturesProvider>
    )
    expect(await screen.findByText(`agents=${agents} ai=${ai} loaded=true`)).toBeInTheDocument()
  })

  it('hides nothing for good before the config is read', () => {
    installNexusApi({ getConfig: () => new Promise(() => {}) })
    render(
      <FeaturesProvider>
        <Probe />
      </FeaturesProvider>
    )
    expect(screen.getByText('agents=false ai=false loaded=false')).toBeInTheDocument()
  })

  it('treats a fresh install as agents off and AI not set up', () => {
    expect(featuresFromConfig(RENDERER_DEFAULT_CONFIG)).toEqual({
      agents: false,
      ai: false,
      loaded: true
    })
  })
})

describe('ProjectFeaturesProvider', () => {
  function ProjectProbe() {
    const features = useFeatures()
    return (
      <p>{`ai=${features.ai} keptOut=${features.aiKeptOut} profile=${features.aiProfile} plan=${canPlanAndSplit(features)}`}</p>
    )
  }

  function renderProject(aiAccess: boolean, profile: 'software' | 'general', agents = true) {
    installNexusApi({
      getProjectAISettings: async () => ({
        ok: true,
        value: { projectId: 'p1', access: aiAccess, profileSetting: 'auto', profile }
      })
    })
    render(
      <StaticFeaturesProvider value={{ agents, ai: true }}>
        <ProjectFeaturesProvider project={{ id: 'p1', path: null, aiAccess, aiProfile: 'auto' }}>
          <ProjectProbe />
        </ProjectFeaturesProvider>
      </StaticFeaturesProvider>
    )
  }

  it('turns AI off inside a project kept out of it, so its AI controls hide', async () => {
    renderProject(false, 'general')
    expect(
      await screen.findByText('ai=false keptOut=true profile=general plan=false')
    ).toBeInTheDocument()
  })

  it('offers Plan and split only for a software project with agents on', async () => {
    renderProject(true, 'software')
    expect(
      await screen.findByText('ai=true keptOut=false profile=software plan=true')
    ).toBeInTheDocument()
  })

  it('keeps Plan and split away from general projects', async () => {
    renderProject(true, 'general')
    expect(await screen.findByText(/profile=general plan=false/)).toBeInTheDocument()
  })

  it('keeps Plan and split away while agents are off', async () => {
    renderProject(true, 'software', false)
    expect(await screen.findByText(/profile=software plan=false/)).toBeInTheDocument()
  })
})
