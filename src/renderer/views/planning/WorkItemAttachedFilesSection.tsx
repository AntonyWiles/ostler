import type { PlanningWorkItem } from '@shared/ostler-api'
import { KIND_LABEL, libraryFileUrl } from '../project-detail/library/libraryUi'
import { useWorkItemAttachments } from './useWorkItemAttachments'
import { IconButton } from '../../ui'
import { X } from '../../ui/icons'
import { TaskDrawerSection } from './TaskDrawerSection'
import { MarkUpCopyButton } from '../../components/markup/MarkUpCopyButton'
import { t } from '@shared/i18n'

/**
 * "Attachments" while AI agents are off (N4.2a): the Library items attached
 * to a task, such as a picture from Snip to task or a kept photo, with the
 * picture's thumbnail. Shown only when there is one. With agents on, "For
 * the agent" (`WorkItemAttachmentsSection`) lists the same items instead.
 */
export function WorkItemAttachedFilesSection({ workItem }: { workItem: PlanningWorkItem }) {
  const { attachments, detach } = useWorkItemAttachments(workItem.projectId, workItem.id)
  if (attachments.length === 0) return null
  return (
    <TaskDrawerSection title={t('tasks:workItemAttachedFiles.title')}>
      <ul className="task-library-list">
        {attachments.map(({ item }) => (
          <li key={item.id} className="task-library-list__row">
            {item.kind === 'image' && item.file && (
              <img
                className="task-library-list__thumb"
                src={libraryFileUrl(item, 'thumb')}
                alt=""
              />
            )}
            <span className="task-library-list__open">
              <span className="task-library-list__kind">{KIND_LABEL[item.kind]}</span>
              <span className="task-library-list__title">{item.title}</span>
            </span>
            <MarkUpCopyButton item={item} workItemId={workItem.id} compact />
            <IconButton
              size="sm"
              icon={X}
              label={t('tasks:workItemAttachedFiles.remove', { title: item.title })}
              onClick={() => void detach(item.id)}
            />
          </li>
        ))}
      </ul>
    </TaskDrawerSection>
  )
}
