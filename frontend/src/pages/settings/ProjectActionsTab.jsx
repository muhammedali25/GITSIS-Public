import { HoldButton } from '../../components/common/ButtonMotions.jsx'
// ============================================================================
//  ProjectActionsTab.jsx — Proje ayarları › "Proje işlemleri" (L31). Arşivle, Kopyala,
//  Şablon olarak kaydet ve Sil TEK dikey listede; satırın kendisi düğmedir (ad + açıklama).
//  Silme, ad yazdırma ve "Arşivle" seçeneğiyle aynı kutuda yapılır (L30).
// ============================================================================
import { useState } from 'react'
import { windowTitle } from '../../utils/uiHeading.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { IconChevron } from '../../components/common/Icons.jsx'
import ListCard from '../../components/common/ListCard.jsx'
import Modal from '../../components/common/Modal.jsx'
import ReasonModal from '../../components/common/ReasonModal.jsx'
import { useConfirm } from '../../hooks/useDialogs.jsx'
import SaveAsTemplateCard from '../../components/projects/SaveAsTemplateCard.jsx'
import CloneProjectModal from '../../admin/CloneProjectModal.jsx'
import ProjectDeleteDialog from '../../admin/ProjectDeleteDialog.jsx'
import { archiveProject, unarchiveProject, plusErrorText } from '../../admin/adminPlusService.js'

function ActionRow({ id, title, desc, onAction, hold = false, danger = false }) {
  const en = useLang().lang === 'en'
  const Control = hold ? HoldButton : 'button'
  return (
    <li data-testid={`project-action-${id}`}>
      <Control
        type="button"
        {...(hold ? { onConfirm: onAction } : { onClick: onAction })}
        aria-labelledby={`pa-${id}`}
        aria-describedby={`pa-${id}-desc`}
        data-testid={`project-action-${id}-btn`}
        className="ui-focus group flex w-full items-center justify-between gap-6 px-4 py-3 text-left hover:bg-ui-surface-2"
      >
        <span className="min-w-0">
          <span
            id={`pa-${id}`}
            className={`block text-[13px] font-semibold leading-5 text-ui-text ${danger ? 'group-hover:text-ui-err' : ''}`}
          >
            {title}
          </span>
          <span id={`pa-${id}-desc`} className="block text-xs text-ui-text-2">
            {desc}
            {hold && (
              <span className="block mt-1">
                {en
                  ? 'Hold for 0.9 s to open confirmation.'
                  : 'Onay penceresi için 0,9 saniye basılı tutun.'}
              </span>
            )}
          </span>
        </span>
        <IconChevron size={16} className="shrink-0 text-ui-text-3" />
      </Control>
      {hold && (
        <button
          type="button"
          className="ui-focus mx-4 mb-3 text-[13px] underline"
          onClick={onAction}
        >
          {en ? 'Open confirmation without holding' : 'Basılı tutmadan onay penceresini aç'}
        </button>
      )}
    </li>
  )
}

export default function ProjectActionsTab({ project }) {
  const { t } = useLang()
  const { removeProject, refreshProjects, openProject } = useProject()
  const { ask: askConfirm, dialog: confirmDialog } = useConfirm()
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [cloneOpen, setCloneOpen] = useState(false)
  const [tplOpen, setTplOpen] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const [error, setError] = useState('')
  const archived = Boolean(project?.archivedAt)

  const toggleArchive = async () => {
    setError('')
    if (!archived) return setArchiveOpen(true)
    const ok = await askConfirm({
      title: t('adp.archive.unTitle'),
      message: t('adp.archive.unConfirm', { name: project.name }),
      confirmLabel: t('adp.archive.unarchive'),
      tone: 'primary',
    })
    if (!ok) return
    try {
      await unarchiveProject(project.id)
      await refreshProjects()
    } catch (err) {
      setError(plusErrorText(err, t, err?.message))
    }
  }

  return (
    <ListCard
      id="set-project-actions"
      data-testid="setting-danger"
      title={t('eke.actions.title')}
      help={t('eke.actions.desc')}
    >
      {error && (
        <p role="alert" className="border-b border-ui-line px-4 py-3 text-[13px] text-ui-err">
          {error}
        </p>
      )}
      <ul className="divide-y divide-ui-line" data-testid="project-actions-list">
        <ActionRow
          id="archive"
          key={project?.id}
          hold={!archived}
          title={archived ? t('adp.archive.unarchive') : t('adp.archive.archive')}
          desc={archived ? t('eke.actions.unarchiveDesc') : t('eke.actions.archiveDesc')}

          onAction={toggleArchive}
        />
        <ActionRow
          id="clone"
          title={t('eke.actions.clone')}
          desc={t('eke.actions.cloneDesc')}

          onAction={() => setCloneOpen(true)}
        />
        <ActionRow
          id="template"
          title={t('eke.actions.template')}
          desc={t('eke.actions.templateDesc')}

          onAction={() => setTplOpen(true)}
        />
        <ActionRow
          id="delete"
          danger
          title={t('eke.del.title')}
          desc={t('eke.actions.deleteDesc')}
          onAction={() => setDelOpen(true)}
        />
      </ul>

      <ReasonModal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title={t('adp.archive.title')}
        itemLabel={project?.name}
        hint={t('adp.archive.hint')}
        confirmLabel={t('adp.archive.archive')}
        tone="primary"
        onConfirm={async (reason) => {
          try {
            await archiveProject(project.id, reason)
          } catch (err) {
            throw Object.assign(new Error(plusErrorText(err, t, err?.message)), { code: null })
          }
          setArchiveOpen(false)
          await refreshProjects()
        }}
      />
      {cloneOpen && (
        <CloneProjectModal
          project={project}
          onClose={() => setCloneOpen(false)}
          onCloned={() => refreshProjects()}
          onOpen={(np) => {
            setCloneOpen(false)
            openProject(np.id)
          }}
        />
      )}
      <Modal
        open={tplOpen}
        onClose={() => setTplOpen(false)}
        title={windowTitle(t('eke.actions.template'))}
      >
        <SaveAsTemplateCard projectId={project?.id} projectName={project?.name} />
      </Modal>
      <ProjectDeleteDialog
        open={delOpen}
        project={project}
        onClose={() => setDelOpen(false)}
        onArchive={
          archived
            ? undefined
            : () => {
                setDelOpen(false)
                setArchiveOpen(true)
              }
        }
        onDelete={async (reason) => {
          await removeProject(project.id, reason)
          setDelOpen(false)
        }}
      />
      {confirmDialog}
    </ListCard>
  )
}
