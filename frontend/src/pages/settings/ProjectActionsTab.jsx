// ============================================================================
//  ProjectActionsTab.jsx — Proje ayarları › "Proje işlemleri" (L31). Arşivle, Kopyala,
//  Şablon olarak kaydet ve Sil TEK dikey listede; her satır: ad + açıklama + tek eylem.
//  Silme, ad yazdırma ve "Arşivle" seçeneğiyle aynı kutuda yapılır (L30).
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Button } from '../../components/ui/index.js'
import Modal from '../../components/common/Modal.jsx'
import ReasonModal from '../../components/common/ReasonModal.jsx'
import { useConfirm } from '../../hooks/useDialogs.jsx'
import SaveAsTemplateCard from '../../components/projects/SaveAsTemplateCard.jsx'
import CloneProjectModal from '../../admin/CloneProjectModal.jsx'
import ProjectDeleteDialog from '../../admin/ProjectDeleteDialog.jsx'
import { archiveProject, unarchiveProject, plusErrorText } from '../../admin/adminPlusService.js'

function ActionRow({ id, title, desc, actionLabel, onAction, danger = false }) {
  return (
    <li
      data-testid={`project-action-${id}`}
      className="flex flex-wrap items-center justify-between gap-3 py-3"
    >
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-ui-text">{title}</h3>
        <p className="text-[13px] text-ui-text-3">{desc}</p>
      </div>
      <Button
        variant={danger ? 'danger' : 'secondary'}
        onClick={onAction}
        data-testid={`project-action-${id}-btn`}
      >
        {actionLabel}
      </Button>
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
    <section
      data-testid="setting-danger"
      aria-labelledby="set-project-actions"
      className="rounded-lg border border-ui-line bg-ui-surface p-4"
    >
      <h2 id="set-project-actions" className="text-sm font-bold text-ui-text">
        {t('eke.actions.title')}
      </h2>
      <p className="text-[13px] text-ui-text-3">{t('eke.actions.desc')}</p>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-ui-err">
          {error}
        </p>
      )}
      <ul className="mt-2 divide-y divide-ui-line" data-testid="project-actions-list">
        <ActionRow
          id="archive"
          title={archived ? t('adp.archive.unarchive') : t('adp.archive.archive')}
          desc={archived ? t('eke.actions.unarchiveDesc') : t('eke.actions.archiveDesc')}
          actionLabel={archived ? t('adp.archive.unarchive') : t('adp.archive.archive')}
          onAction={toggleArchive}
        />
        <ActionRow
          id="clone"
          title={t('eke.actions.clone')}
          desc={t('eke.actions.cloneDesc')}
          actionLabel={t('eke.actions.cloneBtn')}
          onAction={() => setCloneOpen(true)}
        />
        <ActionRow
          id="template"
          title={t('eke.actions.template')}
          desc={t('eke.actions.templateDesc')}
          actionLabel={t('eke.actions.templateBtn')}
          onAction={() => setTplOpen(true)}
        />
        <ActionRow
          id="delete"
          danger
          title={t('nav2.set.danger.delete')}
          desc={t('eke.actions.deleteDesc')}
          actionLabel={t('nav2.set.danger.delete')}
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
      <Modal open={tplOpen} onClose={() => setTplOpen(false)} title={t('eke.actions.template')}>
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
    </section>
  )
}
