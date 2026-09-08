import React from 'react'
import { useNexus } from '../context/NexusContext'
import './StatusBar.css'

export function StatusBar() {
  const { projects, watcherStatus } = useNexus()

  const isWatching = watcherStatus?.running ?? false

  return (
    <footer className="nexus-statusbar">
      <div className="statusbar-left">
        <span>{projects.length} projects connected</span>
        {/* The palette is the app's only global shortcut; nothing else
            advertises it. */}
        <span className="statusbar-hint">Ctrl+K commands</span>
      </div>
      <div className="statusbar-right">
        <span>Watcher: {isWatching ? '● active' : '○ paused'}</span>
        <span>AI: ● ready</span>
        <span>DB: 5 MB</span>
      </div>
    </footer>
  )
}
