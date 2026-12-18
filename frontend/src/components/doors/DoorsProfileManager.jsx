// ============================================================================
//  DoorsProfileManager.jsx — Klasik DOORS eşleme profili yöneticisi (18 §7.1): profil listesi; oluştur /
//  düzenle; JSON içe / dışa aktar (`gitsis-doors-profile-v1`); pasifleştir; gerekçeli sil (kimlik eşlemeleri
//  silinmez). Yetki: proje lideri ya da `ingest_document` (sunucu esastır).
// ============================================================================
import { useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, EmptyState } from '../ui/index.js'
import FileField from '../common/FileField.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import DoorsProfileEditor from './DoorsProfileEditor.jsx'
import DoorsProfileImportModal from './DoorsProfileImportModal.jsx'
import {
  deleteDoorsProfile,
  exportDoorsProfileJson,
  updateDoorsProfile,
} from '../../services/integrationService.js'
import { parseProfileJson } from '../../utils/doorsUtils.js'
import { integrationErrorText } from '../../utils/integrationUtils.js'
import { saveBlob } from '../../utils/download.js'
import { formatDateTime } from '../../utils/format.js'

export default function DoorsProfileManager({
  projectId,
  profiles,
  builtinAttributes,
  onChanged,
  canManage = true,
}) {
  const { t } = useLang()
  const [edit, setEdit] = useState(null) // null | 'new' | profile | { initial }
  const [del, setDel] = useState(null)
  const [toggle, setToggle] = useState(null)
  const [pending, setPending] = useState(null) // içe aktarılacak JSON (anahtar çakışması için ad / anahtar pencerede düzenlenir)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const fileRef = useRef(null)

  const doExport = async (p) => {
    setError('')
    try {
      const f = await exportDoorsProfileJson(projectId, p.id)
      saveBlob(f.blob, f.filename || `doors-profil-${p.key}.json`)
    } catch (e) {
      setError(integrationErrorText(e, t, t('int.doors.profile.exportError')))
    }
  }
  const onFile = async (e) => {
    const file = e.target.files?.[0]
    if (fileRef.current) fileRef.current.value = ''
    if (!file) return
    setError('')
    setNotice('')
    const r = parseProfileJson(await file.text())
    if (r.error) return setError(t(`int.doors.profile.json.${r.error}`))
    setPending(r.profile)
  }

  return (
    <div className="space-y-3" data-testid="doors-profiles">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-bold text-ui-text">{t('int.doors.profile.title')}</h2>
        {canManage && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <FileField
              inputRef={fileRef}
              accept="application/json,.json"
              onChange={onFile}
              testId="doors-profile-import-file"
              ariaLabel={t('int.doors.profile.import')}
            />
            <Button
              variant="primary"
              onClick={() => setEdit('new')}
              data-testid="doors-profile-add"
            >
              {t('int.doors.profile.add')}
            </Button>
          </div>
        )}
      </div>
      <p className="text-[13px] text-ui-text-3">{t('int.doors.profile.intro')}</p>
      {notice && (
        <p
          role="status"
          className="text-[13px] font-medium text-ui-ok"
          data-testid="doors-profile-notice"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="text-[13px] font-medium text-ui-err"
          data-testid="doors-profile-op-error"
        >
          {error}
        </p>
      )}

      {profiles.length === 0 ? (
        <EmptyState title={t('int.doors.profile.empty')} hint={t('int.doors.profile.emptyHint')} />
      ) : (
        <ul className="space-y-2" aria-label={t('int.doors.profile.title')}>
          {profiles.map((p) => {
            const c = p.content || {}
            return (
              <li
                key={p.id}
                className="space-y-1.5 rounded-lg border border-ui-line bg-ui-surface p-3"
                data-testid="doors-profile-row"
                data-key={p.key}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-ui-text">{p.name}</h3>
                  <span className="font-mono text-[12px] text-ui-text-3">{p.key}</span>
                  <Badge tone={p.isActive ? 'ok' : 'neutral'} glyph={p.isActive ? '●' : '○'}>
                    {p.isActive ? t('int.ep.stateActive') : t('int.ep.statePassive')}
                  </Badge>
                </div>
                <p className="flex flex-wrap gap-1 text-[12px]" data-testid="doors-profile-summary">
                  <Badge tone="neutral">
                    {t('int.doors.profile.nModules', { n: (c.modules || []).length })}
                  </Badge>
                  <Badge tone="neutral">
                    {t('int.doors.profile.nAttrs', { n: (c.attributes || []).length })}
                  </Badge>
                  <Badge tone="neutral">
                    {t('int.doors.profile.nRels', { n: (c.relations || []).length })}
                  </Badge>
                  <span className="self-center text-ui-text-3">{formatDateTime(p.updatedAt)}</span>
                </p>
                {canManage && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => setEdit(p)} data-testid="doors-profile-edit">
                      {t('int.ep.edit')}
                    </Button>
                    <Button size="sm" onClick={() => doExport(p)} data-testid="doors-profile-json">
                      {t('int.doors.profile.exportJson')}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => setToggle(p)}
                      data-testid="doors-profile-toggle"
                    >
                      {p.isActive ? t('int.ep.deactivate') : t('int.ep.activate')}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setDel(p)}
                      data-testid="doors-profile-delete"
                    >
                      {t('int.ep.delete')}
                    </Button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {edit && (
        <DoorsProfileEditor
          projectId={projectId}
          profile={edit === 'new' ? null : edit}
          builtinAttributes={builtinAttributes}
          onClose={() => setEdit(null)}
          onSaved={(saved, info) => {
            if (info?.conflict) {
              // Profil başka biri tarafından değişti: bayat sürümle yeniden denememek için form kapanır, liste yenilenir.
              setEdit(null)
              setNotice('')
              setError(t('int.doors.profile.conflictReloaded'))
            }
            if (!info?.conflict) {
              setNotice(
                edit === 'new' ? t('int.doors.profile.created') : t('int.doors.profile.saved'),
              )
              setEdit(null)
            }
            onChanged?.(saved)
          }}
        />
      )}
      {pending && (
        <DoorsProfileImportModal
          projectId={projectId}
          profile={pending}
          onClose={() => setPending(null)}
          onImported={(saved) => {
            setNotice(t('int.doors.profile.imported', { name: saved.name }))
            setPending(null)
            onChanged?.(saved)
          }}
        />
      )}
      <ReasonModal
        open={Boolean(toggle)}
        onClose={() => setToggle(null)}
        onConfirm={async (reason) => {
          try {
            await updateDoorsProfile(projectId, toggle.id, {
              version: toggle.version,
              isActive: !toggle.isActive,
              reason,
            })
          } catch (e) {
            if (e?.code === 'VERSION_CONFLICT') onChanged?.()
            throw e
          }
          setToggle(null)
          onChanged?.()
        }}
        title={
          toggle?.isActive
            ? t('int.doors.profile.deactivateTitle')
            : t('int.doors.profile.activateTitle')
        }
        itemLabel={toggle?.name}
        hint={t('int.doors.profile.toggleHint')}
        confirmLabel={toggle?.isActive ? t('int.ep.deactivate') : t('int.ep.activate')}
        tone="primary"
      />
      <ReasonModal
        open={Boolean(del)}
        onClose={() => setDel(null)}
        onConfirm={async (reason) => {
          await deleteDoorsProfile(projectId, del.id, reason)
          setNotice(t('int.doors.profile.deleted'))
          setDel(null)
          onChanged?.()
        }}
        title={t('int.doors.profile.deleteTitle')}
        itemLabel={del?.name}
        warning={t('int.doors.profile.deleteWarning')}
        confirmLabel={t('int.ep.delete')}
      />
    </div>
  )
}
