import { BRAND } from '@shared/brand'
import { CopyDiagnosticsButton } from '../../../components/CopyDiagnosticsButton'
import { SettingsGroup } from '../settings-form'

/** Settings › About: version, what the app promises, and Copy diagnostics (P1.2). */
export function AboutSection() {
  return (
    <>
      <SettingsGroup title={BRAND.fullName}>
        <dl className="nexus-settings-stats">
          <div className="nexus-settings-stat">
            <dt>Version</dt>
            <dd className="tabular-nums">0.1.0</dd>
          </div>
        </dl>
        <p className="nexus-settings-text">
          A project manager that keeps your data on this computer: no account, no cloud and no
          tracking. {BRAND.name} only reads your project folders. It changes one only when you
          accept an agent&apos;s changes or ask it to create a new project folder.
        </p>
      </SettingsGroup>

      <SettingsGroup
        title="Diagnostics"
        description="Copies versions, counts and the end of the log for a bug report. Your name, keys and tokens are removed, and project names are never included. Nothing is sent anywhere."
      >
        <div>
          <CopyDiagnosticsButton className="ui-button ui-button--secondary ui-button--md" />
        </div>
      </SettingsGroup>
    </>
  )
}
