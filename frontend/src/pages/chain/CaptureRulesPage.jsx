// ============================================================================
//  CaptureRulesPage.jsx — "Yakalama kuralları" (sayfa anahtarı: capture-rules; İçe aktar merkezinden ve
//  müşteri belgesi sihirbazından erişilir). Kural setleri listesi (ad, sürüm, bağlı belgeler),
//  JSON içe aktarma, silme (gerekçeli) ve seçili kural seti için düzenle + dene çalışma alanı.
//  Yetki: ingest_document (okuma: her üye). Sözleşme: 13 §5.
// ============================================================================
import { FILL_PAGE, FILL_SCROLL } from '../../components/common/pageClasses.js'
import { BAR_ICONS } from '../../components/common/actionIcons.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Badge, Button, EmptyState } from '../../components/ui/index.js'
import ReasonModal from '../../components/common/ReasonModal.jsx'
import Modal from '../../components/common/Modal.jsx'
import ImportFlowBar from '../../components/importHub/ImportFlowBar.jsx'
import { ChainPageHeader, ErrorBanner } from '../../components/chain/ChainUi.jsx'
import CaptureRulesWorkbench from '../../components/capture/CaptureRulesWorkbench.jsx'
import * as svc from '../../services/templateService.js'
import { emitNotice } from '../../utils/notify.js'
import { formatDateTime } from '../../utils/format.js'
import { takeHandedFileOnce } from '../../utils/importHandoff.js'
import { attachedDocs, parseRuleExport, tplErrorText } from '../../utils/templateUtils.js'

export default function CaptureRulesPage() {
  const { t } = useLang()
  const { can } = useAuth()
  const { activeProjectId: projectId } = useProject()
  const canEdit = Boolean(can('ingest_document'))
  const fileRef = useRef(null)
  const [list, setList] = useState(null)
  const [sel, setSel] = useState(null) // 'new' | id
  const [detail, setDetail] = useState(null)
  const [presets, setPresets] = useState(null)
  const [docs, setDocs] = useState([])
  const [error, setError] = useState('')
  const [del, setDel] = useState(null)
  const [rename, setRename] = useState(null) // { json, name } çakışmada ad değiştir

  const loadList = useCallback(async () => {
    try {
      const r = await svc.listRuleSets(projectId)
      setList(Array.isArray(r) ? r : r?.data || [])
    } catch (e) {
      setList([])
      setError(tplErrorText(e, t))
    }
  }, [projectId, t])
  useEffect(() => {
    loadList()
  }, [loadList])
  // İçe aktar merkezinden devredilen kural JSON'u bir kez içe aktarılır.
  const handedDone = useRef(false)
  useEffect(() => {
    if (handedDone.current) return
    handedDone.current = true
    const f = takeHandedFileOnce('captureRules')
    if (f && canEdit) doImport(f)
    // doImport her render yenilenir; devir yalnız ilk açılışta çalışır
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    let off = false
    Promise.resolve(svc.getRulePresets(projectId))
      .then((p) => !off && setPresets(p))
      .catch(() => {})
    Promise.resolve(svc.listDocuments(projectId))
      .then((r) => !off && setDocs(Array.isArray(r) ? r : r?.data || []))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [projectId])

  const open = useCallback(
    async (id) => {
      setSel(id)
      setError('')
      if (id === 'new') return setDetail(null)
      try {
        setDetail(await svc.getRuleSet(projectId, id))
      } catch (e) {
        setDetail(null)
        setError(tplErrorText(e, t))
      }
    },
    [projectId, t],
  )

  const onSaved = async (rs, meta = {}) => {
    await loadList()
    if (meta.refresh && rs?.id) return open(rs.id)
    if (rs?.id) await open(rs.id)
  }

  const doImport = async (file, nameOverride) => {
    if (!file && !rename) return
    setError('')
    try {
      const j = file ? parseRuleExport(await file.text()) : rename.json
      const body = nameOverride ? { ...j, name: nameOverride } : j
      const rs = await svc.importRuleSet(projectId, body)
      setRename(null)
      emitNotice('tpl.cap.imported', 'success')
      await loadList()
      await open(rs.id)
    } catch (e) {
      if (e?.code === 'RULE_SET_EXISTS' && file) {
        const j = parseRuleExport(await file.text())
        setRename({ json: j, name: `${j.name || ''} (2)` })
      } else if (e?.code === 'RULE_SET_EXISTS' && rename) {
        setError(tplErrorText(e, t))
      } else setError(tplErrorText(e, t))
    }
  }

  const doDelete = async (reason) => {
    await svc.deleteRuleSet(projectId, del.id, reason)
    setDel(null)
    if (sel === del.id) {
      setSel(null)
      setDetail(null)
    }
    emitNotice('tpl.cap.deleted', 'success')
    await loadList()
  }

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${FILL_PAGE}`} data-testid="capture-rules-page">
      <ImportFlowBar flow="captureRules" />
      <ChainPageHeader
        title={t('tpl.cap.title')}
        sub={t('tpl.cap.sub')}
        actions={
          canEdit && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                aria-label={t('tpl.cap.importJson')}
                data-testid="list-import-input"
                onChange={(e) => {
                  doImport(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              <Button
                size="sm"
                onClick={() => fileRef.current?.click()}
                data-testid="list-import"
                data-icon-only=""
              >
                <BAR_ICONS.import size={16} />
                {t('tpl.cap.importJson')}
              </Button>
              <Button
                variant="soft"
                size="sm"
                onClick={() => open('new')}
                data-testid="new-ruleset"
                data-icon-only=""
              >
                <BAR_ICONS.add size={16} />
                {t('tpl.cap.new')}
              </Button>
            </>
          )
        }
      />
      <ErrorBanner className="mb-3" onDismiss={() => setError('')}>
        {error}
      </ErrorBanner>
      <div className={FILL_SCROLL}>
        <section
          aria-labelledby="rs-list-h"
          className="mb-3 overflow-x-auto rounded-lg border border-ui-line bg-ui-surface"
        >
          <h2 id="rs-list-h" className="sr-only">
            {t('tpl.cap.list')}
          </h2>
          {list === null ? (
            <p className="p-3 text-[13px] text-ui-text-3">{t('chain.loading')}</p>
          ) : list.length === 0 ? (
            <EmptyState title={t('tpl.cap.empty')} hint={t('tpl.cap.emptyHint')} />
          ) : (
            <table
              className="w-full min-w-[720px] text-left text-[13px]"
              data-testid="ruleset-list"
            >
              <caption className="sr-only">{t('tpl.cap.list')}</caption>
              <thead className="bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                <tr>
                  <th scope="col" className="px-3 py-1.5">
                    {t('tpl.cap.name')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('tpl.cap.customer')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('tpl.cap.col.version')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('tpl.cap.col.docs')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('tpl.cap.col.updated')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    <span className="sr-only">{t('tpl.versions.col.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr
                    key={r.id}
                    data-testid="ruleset-row"
                    aria-selected={sel === r.id}
                    className={`border-t border-ui-line ${sel === r.id ? 'bg-ui-accent-soft' : ''}`}
                  >
                    <td className="px-3 py-1.5">
                      <button
                        type="button"
                        onClick={() => open(r.id)}
                        className="ui-focus rounded text-left font-semibold text-ui-accent-soft-fg hover:underline"
                        data-testid="ruleset-open"
                      >
                        {r.name}
                      </button>
                      {r.description && (
                        <p className="text-[12px] text-ui-text-3">{r.description}</p>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-ui-text-2">{r.customer || '—'}</td>
                    <td className="px-2 py-1.5">
                      <Badge tone="neutral">v{r.version}</Badge>
                    </td>
                    <td
                      className="px-2 py-1.5 text-[12px] text-ui-text-2"
                      data-testid="ruleset-docs"
                    >
                      {attachedDocs(r).join(', ') || '—'}
                    </td>
                    <td className="px-2 py-1.5 text-[12px] text-ui-text-3">
                      {formatDateTime(r.updatedAt)}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {canEdit && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDel(r)}
                          data-testid="ruleset-delete"
                        >
                          {t('chain.dt.delete')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {sel ? (
          <CaptureRulesWorkbench
            key={sel === 'new' ? 'new' : detail?.id || sel}
            projectId={projectId}
            ruleSet={sel === 'new' ? null : detail}
            canEdit={canEdit}
            documents={docs}
            presets={presets}
            onSaved={onSaved}
          />
        ) : (
          <p className="rounded-lg border border-dashed border-ui-field p-6 text-center text-[13px] text-ui-text-3">
            {t('tpl.cap.selectHint')}
          </p>
        )}
      </div>

      <ReasonModal
        open={Boolean(del)}
        onClose={() => setDel(null)}
        onConfirm={doDelete}
        title={t('tpl.cap.deleteTitle')}
        itemLabel={del?.name}
        warning={t('tpl.cap.deleteWarn')}
      />
      <Modal
        open={Boolean(rename)}
        onClose={() => setRename(null)}
        title={t('tpl.cap.renameTitle')}
        footer={
          <>
            <Button
              variant="primary"
              disabled={!rename?.name?.trim()}
              onClick={() => doImport(null, rename.name.trim())}
              data-testid="rename-import"
            >
              {t('tpl.cap.importJson')}
            </Button>
            <Button onClick={() => setRename(null)}>{t('chain.cmp.cancel')}</Button>
          </>
        }
      >
        <p className="mb-2 text-[13px] text-ui-text-2">{t('tpl.err.RULE_SET_EXISTS')}</p>
        <label htmlFor="rename-name" className="mb-1 block text-xs font-semibold text-ui-text-2">
          {t('tpl.cap.name')}
        </label>
        <input
          id="rename-name"
          value={rename?.name || ''}
          onChange={(e) => setRename((r) => ({ ...r, name: e.target.value }))}
          className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px]"
        />
      </Modal>
    </div>
  )
}
