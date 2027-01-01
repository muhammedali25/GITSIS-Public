// ============================================================================
//  ProjectTemplatesPage.jsx — Yönetim konsolu "Proje şablonları" (Adım 10, 16 §3): kurum şablonlarının
//  listesi (pasifler dahil), özet sayıları, dışa aktarma (JSON), içe aktarma, pasifleştirme ve gerekçeli
//  silme. Şablon YALNIZ yapıyı taşır (öğe içeriği, kütüphane dosyası, üye ve kod öneki yok). İçerik
//  özeti kullanımda doğrulanır (409 TEMPLATE_INTEGRITY). Açılmış projeler şablon değişse de değişmez.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { ADMIN_ICONS } from '../components/common/actionIcons.js'
import { IconDownload, IconTrash, IconUpload } from '../components/common/Icons.jsx'
import { Badge, EmptyState } from '../components/ui/index.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import {
  deleteProjectTemplate,
  exportProjectTemplate,
  importProjectTemplate,
  listProjectTemplates,
  updateProjectTemplate,
} from '../services/adminService.js'
import { errorText } from '../utils/errors.js'
import { saveBlob } from '../utils/download.js'
import { formatDateTime } from '../utils/format.js'
import { clearanceDisplay } from '../utils/clearance.js'
import { AdminCount, AdminList, AdminLoading, AdminNote, RowButton } from './AdminParts.jsx'
import AdminSlot from './AdminSlot.jsx'
import { IconPower } from './adminGlyphs.jsx'
import OutcomeIcon from '../components/ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../components/ui/useOutcomeSignal.js'

const SUMMARY_KEYS = [
  'documentTypes',
  'itemTypes',
  'linkTypes',
  'linkRules',
  'workflows',
  'attributeDefinitions',
  'fields',
  'navItems',
  'captureRuleSets',
  'documents',
]

/** Şablonun sayıları tek sakin satırda; sıfır olanlar yazılmaz. */
function Summary({ summary, t }) {
  const keys = SUMMARY_KEYS.filter((k) => summary?.[k] > 0)
  return (
    <span className="text-xs text-ui-text-3" data-testid="template-summary">
      {keys.map((k, i) => (
        <span key={k}>
          {i > 0 && ' · '}
          <span className="whitespace-nowrap" data-summary={k}>
            {t(`s10.tpl.sum.${k}`)} {summary[k]}
          </span>
        </span>
      ))}
    </span>
  )
}

export default function ProjectTemplatesPage() {
  const { t } = useLang()
  const [st, setSt] = useState({ loading: true, rows: [], error: '' })
  const [del, setDel] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)

  const load = useCallback(async () => {
    try {
      const r = await listProjectTemplates({ includeInactive: 1 })
      setSt({ loading: false, rows: r?.data || [], error: '' })
    } catch (err) {
      setSt({ loading: false, rows: [], error: errorText(err, t, t('s10.tpl.loadError')) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const toggle = async (row) => {
    setError('')
    try {
      await updateProjectTemplate(row.id, { isActive: !row.isActive })
      await load()
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    }
  }
  const [exportedId, setExportedId] = useState(null)
  const [exported, fireExported] = useOutcomeSignal()
  const doExport = async (row) => {
    setError('')
    try {
      const f = await exportProjectTemplate(row.id)
      saveBlob(f.blob, f.filename || `${row.key}.json`)
      setExportedId(row.id)
      fireExported()
    } catch (err) {
      setError(errorText(err, t, t('s10.tpl.exportError')))
    }
  }
  const onFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      let body
      try {
        body = JSON.parse(await file.text())
      } catch {
        throw Object.assign(new Error(t('s10.tpl.notJson')), { code: 'CLIENT' })
      }
      await importProjectTemplate({
        key: body.key,
        name: body.name,
        description: body.description,
        content: body.content,
      })
      setNotice(t('s10.tpl.imported', { name: body.name || body.key }))
      await load()
    } catch (err) {
      if (err?.code === 'INVALID_TEMPLATE')
        setError(t('s10.err.INVALID_TEMPLATE') + (err.data?.field ? ` (${err.data.field})` : ''))
      else setError(errorText(err, t, t('s10.tpl.importError')))
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="gx-admin-page" data-testid="project-templates-page">
      <AdminCount unit="adp.count.templates" total={st.rows.length} />
      <AdminSlot name="action">
        <label
          data-icon-only=""
          className="btn-primary cursor-pointer has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ui-accent has-[:focus-visible]:ring-offset-2"
        >
          <IconUpload size={17} />
          {t('s10.tpl.import')}
          <input
            ref={fileRef}
            type="file"
            className="sr-only"
            accept="application/json,.json"
            onChange={onFile}
            disabled={busy}
            data-testid="template-import-file"
            aria-label={t('s10.tpl.import')}
          />
        </label>
      </AdminSlot>
      {notice && (
        <AdminNote tone="ok" role="status" data-testid="template-notice">
          {notice}
        </AdminNote>
      )}
      {(error || st.error) && (
        <AdminNote tone="err" role="alert" data-testid="template-error">
          {error || st.error}
        </AdminNote>
      )}
      {st.loading ? (
        <AdminLoading />
      ) : st.rows.length === 0 ? (
        !st.error && (
          <div className="card flex flex-1 items-center justify-center">
            <EmptyState
              icon={<ADMIN_ICONS.templates size={32} />}
              title={t('s10.tpl.empty')}
              hint={t('s10.tpl.emptyHint')}
            />
          </div>
        )
      ) : (
        <AdminList>
          <table className="gx-admin-table">
            <caption className="sr-only">{t('s10.tpl.title')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('s10.tpl.name')}</th>
                <th scope="col" className="w-28">
                  {t('adp.tpl.profile')}
                </th>
                <th scope="col" className="w-32">
                  {t('adp.tpl.clearance')}
                </th>
                <th scope="col" className="w-[17%]">
                  {t('adp.tpl.source')}
                </th>
                <th scope="col" className="w-40">
                  {t('admin.leads.created')}
                </th>
                <th scope="col" className="gx-actions-3">
                  <span className="sr-only">{t('admin.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {st.rows.map((r) => (
                <tr
                  key={r.id}
                  data-testid="template-row"
                  data-active={r.isActive ? 'true' : 'false'}
                >
                  <td className="!py-2">
                    <span className="flex flex-wrap items-center gap-2 text-ui-text">
                      <span title={r.key}>{r.name}</span>
                      {!r.isActive && (
                        <Badge tone="neutral" data-testid="template-inactive">
                          {t('s10.tpl.inactive')}
                        </Badge>
                      )}
                    </span>
                    {r.description && <span className="block text-ui-text-2">{r.description}</span>}
                    <Summary summary={r.summary} t={t} />
                  </td>
                  <td className="text-ui-text-2">{t(`s10.tpl.profile.${r.profile}`)}</td>
                  <td className="text-ui-text-2">{clearanceDisplay(r.clearanceLevel, t)}</td>
                  <td className="text-ui-text-2">{r.sourceProjectName || '—'}</td>
                  <td className="tabular-nums text-ui-text-2">
                    <span title={r.createdByName || undefined}>{formatDateTime(r.createdAt)}</span>
                  </td>
                  <td data-side="">
                    <div className="flex items-center justify-end gap-1">
                      <RowButton
                        icon={IconDownload}
                        mark={
                          <OutcomeIcon an="indir" signal={exportedId === r.id ? exported : null} />
                        }
                        label={t('s10.tpl.export')}
                        name={r.name}
                        onClick={() => doExport(r)}
                        data-testid="template-export"
                      />
                      <RowButton
                        icon={IconPower}
                        label={r.isActive ? t('s10.tpl.deactivate') : t('s10.tpl.activate')}
                        name={r.name}
                        onClick={() => toggle(r)}
                        data-testid="template-toggle"
                      />
                      <RowButton
                        icon={IconTrash}
                        label={t('s10.tpl.delete')}
                        name={r.name}
                        onClick={() => setDel(r)}
                        data-testid="template-delete"
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </AdminList>
      )}
      <ReasonModal
        open={Boolean(del)}
        onClose={() => setDel(null)}
        onConfirm={async (reason) => {
          await deleteProjectTemplate(del.id, reason)
          setDel(null)
          await load()
        }}
        title={t('s10.tpl.deleteTitle')}
        itemLabel={del ? `${del.key} — ${del.name}` : ''}
        warning={t('s10.tpl.deleteWarn')}
        confirmLabel={t('s10.tpl.delete')}
      />
    </div>
  )
}
