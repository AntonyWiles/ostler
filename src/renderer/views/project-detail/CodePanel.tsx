import React from 'react'
import { CodeWorkspace } from '../../components/CodeWorkspace'
import { CodeWorkspaceRoot } from './types'

interface CodePanelProps {
  projectId: string
  roots: CodeWorkspaceRoot[]
  selectedRoot: CodeWorkspaceRoot | null
  onSelectRoot: (root: CodeWorkspaceRoot) => void
}

export function CodePanel({ projectId, roots, selectedRoot, onSelectRoot }: CodePanelProps) {
  return (
    <CodeWorkspace
      projectId={projectId}
      roots={roots}
      selectedRoot={selectedRoot ?? roots[0]}
      onSelectRoot={onSelectRoot}
    />
  )
}
