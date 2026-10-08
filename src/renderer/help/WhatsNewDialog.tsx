import { BRAND } from '@shared/brand'
import { Button, Dialog } from '../ui'
import { GuideMarkdown } from './GuideMarkdown'
import { whatsNew } from './guide'
import './WhatsNewDialog.css'

/** What's new (P8.1): this version's section of the bundled CHANGELOG.md. */
export function WhatsNewDialog({
  open,
  version,
  onClose
}: {
  open: boolean
  version: string
  onClose: () => void
}) {
  const section = whatsNew(version)
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`What's new in ${BRAND.name}`}
      description={section?.heading ?? (version ? `Version ${version}` : undefined)}
      size="lg"
      footer={
        <Button variant="primary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="nexus-whats-new">
        {section ? (
          <GuideMarkdown>{section.body}</GuideMarkdown>
        ) : (
          <p>There are no notes for this version.</p>
        )}
      </div>
    </Dialog>
  )
}
