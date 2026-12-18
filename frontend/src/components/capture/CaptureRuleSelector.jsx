// ============================================================================
//  CaptureRuleSelector.jsx — Müşteri belgesi sihirbazının kaynak adımındaki "Yakalama kuralları"
//  seçicisi: varsayılan = yerleşik sezgiler; kayıtlı kural setleri listelenir. "Kuralları düzenle ve dene"
//  aynı çalışma alanını (düzenleyici + canlı deneme) bir pencerede açar; kaydedilen set seçilir.
//  Revizyonda önceki belgenin kural seti otomatik önerilir (13 §5.4).
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Select } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import * as svc from '../../services/templateService.js'
import CaptureRulesWorkbench from './CaptureRulesWorkbench.jsx'

export default function CaptureRuleSelector({
  projectId,
  value,
  onChange,
  sourceDocumentId = '',
  previousRuleSetId = '',
  previousDocumentId = '',
  documents = [],
  canEdit = false,
  // Kural seti listesi çağıran tarafından (sayfa) yüklenir; kayıttan sonra `onReload` ile tazelenir.
  ruleSets = [],
  onReload,
}) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState(null)
  const [presets, setPresets] = useState(null)
  const [source, setSource] = useState(sourceDocumentId)

  // Önceki belgenin kural seti, seçim boşken önerilir.
  useEffect(() => {
    if (previousRuleSetId && !value) onChange(previousRuleSetId, { auto: true })
    // yalnız önceki belge değişince
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previousRuleSetId])

  const openEditor = async () => {
    setSource(sourceDocumentId)
    setDetail(null)
    setOpen(true)
    try {
      if (!presets) setPresets(await svc.getRulePresets(projectId))
    } catch {
      /* ön ayarlar olmadan da çalışır */
    }
    if (value) {
      try {
        setDetail(await svc.getRuleSet(projectId, value))
      } catch {
        setDetail(null)
      }
    }
  }

  const list = ruleSets
  const picked = list.find((x) => x.id === value)
  return (
    <section
      className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2.5"
      data-testid="rule-selector"
      aria-labelledby="rule-sel-h"
    >
      <h2 id="rule-sel-h" className="text-[13px] font-bold text-ui-text">
        {t('tpl.cap.select.title')}
      </h2>
      <p className="mt-0.5 text-[12px] text-ui-text-3">{t('tpl.cap.select.hint')}</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <div className="min-w-[280px]">
          <label htmlFor="rule-select" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.cap.select.label')}
          </label>
          <Select
            id="rule-select"
            value={value || ''}
            onChange={(e) => onChange(e.target.value)}
            data-testid="rule-select"
          >
            <option value="">{t('tpl.cap.select.builtin')}</option>
            {list.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} (v{r.version}){r.customer ? ` — ${r.customer}` : ''}
              </option>
            ))}
          </Select>
        </div>
        <Button onClick={openEditor} data-testid="rule-edit">
          {t('tpl.cap.select.edit')}
        </Button>
      </div>
      {previousDocumentId && previousRuleSetId && value === previousRuleSetId && (
        <p className="mt-1.5 text-[12px] text-ui-info" data-testid="rule-auto-note">
          {t('tpl.cap.select.fromPrevious', { name: picked?.name || '' })}
        </p>
      )}
      {open && (
        <Modal
          open
          onClose={() => setOpen(false)}
          persistent
          maxWidth="max-w-[1280px]"
          title={t('tpl.cap.select.modalTitle')}
          help={t('tpl.cap.sub')}
        >
          <CaptureRulesWorkbench
            key={detail?.id || 'new'}
            projectId={projectId}
            ruleSet={detail}
            canEdit={canEdit}
            documents={documents}
            sourceDocumentId={source}
            onSourceChange={setSource}
            previousDocumentId={previousDocumentId}
            presets={presets}
            onSaved={async (rs) => {
              await onReload?.()
              if (rs?.id) {
                onChange(rs.id)
                try {
                  setDetail(await svc.getRuleSet(projectId, rs.id))
                } catch {
                  /* liste yenilendi */
                }
              }
            }}
          />
        </Modal>
      )}
    </section>
  )
}
