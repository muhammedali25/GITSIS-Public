import HeadingHelp from '../components/common/HeadingHelp.jsx'
// ============================================================================
//  ProjectTemplatesPage.jsx — Yönetim konsolu "Proje şablonları" (Adım 10, 16 §3): kurum şablonlarının
//  listesi (pasifler dahil), özet sayıları, dışa aktarma (JSON), içe aktarma, pasifleştirme ve gerekçeli
//  silme. Şablon YALNIZ yapıyı taşır (öğe içeriği, kütüphane dosyası, üye ve kod öneki yok). İçerik
//  özeti kullanımda doğrulanır (409 TEMPLATE_INTEGRITY). Açılmış projeler şablon değişse de değişmez.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { Badge, Button, EmptyState } from '../components/ui/index.js'
import { SummaryBadges } from '../components/common/TemplateSummary.jsx'
import FileField from '../components/common/FileField.jsx'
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
  const doExport = async (row) => {
    setError('')
    try {
      const f = await exportProjectTemplate(row.id)
      saveBlob(f.blob, f.filename || `${row.key}.json`)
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
    <div className="mx-auto max-w-5xl space-y-4" data-testid="project-templates-page">
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <HeadingHelp title={t('s10.tpl.title')} help={t('s10.tpl.intro')}>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('s10.tpl.title')}
            </h2>
          </HeadingHelp>
          <div className="ml-auto">
            <FileField
              inputRef={fileRef}
              accept="application/json,.json"
              onChange={onFile}
              disabled={busy}
              testId="template-import-file"
              ariaLabel={t('s10.tpl.import')}
            />
          </div>
        </div>
        {notice && (
          <p
            role="status"
            className="text-[13px] font-medium text-emerald-700 dark:text-emerald-300"
            data-testid="template-notice"
          >
            {notice}
          </p>
        )}
        {(error || st.error) && (
          <p
            role="alert"
            className="text-[13px] font-medium text-rose-600"
            data-testid="template-error"
          >
            {error || st.error}
          </p>
        )}
        {!st.loading && st.rows.length === 0 ? (
          <EmptyState title={t('s10.tpl.empty')} hint={t('s10.tpl.emptyHint')} />
        ) : (
          <ul className="space-y-2">
            {st.rows.map((r) => (
              <li
                key={r.id}
                data-testid="template-row"
                data-active={r.isActive ? 'true' : 'false'}
                className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-slate-500">{r.key}</span>
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    {r.name}
                  </span>
                  <Badge tone="info">{t(`s10.tpl.profile.${r.profile}`)}</Badge>
                  <Badge tone="neutral">{clearanceDisplay(r.clearanceLevel, t)}</Badge>
                  {!r.isActive && (
                    <Badge tone="neutral" data-testid="template-inactive">
                      {t('s10.tpl.inactive')}
                    </Badge>
                  )}
                  <span className="ml-auto text-xs text-slate-400">
                    {r.createdByName || '—'} · {formatDateTime(r.createdAt)}
                  </span>
                </div>
                {r.description && (
                  <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-300">
                    {r.description}
                  </p>
                )}
                <div className="mt-1.5">
                  <SummaryBadges summary={r.summary} t={t} />
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {t('s10.tpl.source', { name: r.sourceProjectName || '—' })} · v{r.version}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => doExport(r)} data-testid="template-export">
                    {t('s10.tpl.export')}
                  </Button>
                  <Button size="sm" onClick={() => toggle(r)} data-testid="template-toggle">
                    {r.isActive ? t('s10.tpl.deactivate') : t('s10.tpl.activate')}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setDel(r)}
                    data-testid="template-delete"
                  >
                    {t('s10.tpl.delete')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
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
