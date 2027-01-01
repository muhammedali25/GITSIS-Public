// ============================================================================
//  CrExportMenu.jsx — Talep formu (DOCX) ve değişiklik günlüğü (XLSX, baseline aralığı seçicili).
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Select } from '../ui/index.js'
import { BAR_ICONS } from '../common/actionIcons.js'
import { exportChangeLog, exportChangeRequestForm } from '../../services/changeService.js'
import { listSnapshots } from '../../services/dataService.js'
import { saveBlob } from '../../utils/download.js'
import useOutcome from '../ui/useOutcome.js'
import { emitApiError } from '../../utils/notify.js'

export function ChangeLogDialog({ open, onClose, projectId }) {
  const { t } = useLang()
  const [baselines, setBaselines] = useState([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('live')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    listSnapshots(projectId, { take: 100 })
      .then((r) => setBaselines((r?.data || r || []).filter((s) => s.isBaseline)))
      .catch(() => setBaselines([]))
  }, [open, projectId])
  const go = async () => {
    setBusy(true)
    try {
      const { blob, filename } = await exportChangeLog(projectId, {
        fromBaselineId: from || undefined,
        toBaselineId: to === 'live' ? undefined : to,
        format: 'xlsx',
      })
      saveBlob(blob, filename)
      onClose()
    } catch (e) {
      emitApiError(e)
    } finally {
      setBusy(false)
    }
  }
  const opt = (b) => (
    <option key={b.id} value={b.id}>
      {b.name}
      {b.label ? ` · ${b.label}` : ''}
    </option>
  )
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('cr.log.title')}
      help={t('cr.log.sub')}
      maxWidth="max-w-md"
      footer={
        <>
          <Button variant="primary" loading={busy} onClick={go} data-testid="cr-log-export">
            {t('ie.export.xlsx')}
          </Button>
          <Button onClick={onClose}>{t('form.cancel')}</Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="cr-log-dialog">
        <label className="block text-xs font-semibold text-ui-text-2">
          {t('cr.log.from')}
          <Select
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            data-testid="cr-log-from"
            className="mt-1"
          >
            <option value="">{t('cr.log.fromStart')}</option>
            {baselines.map(opt)}
          </Select>
        </label>
        <label className="block text-xs font-semibold text-ui-text-2">
          {t('cr.log.to')}
          <Select
            value={to}
            onChange={(e) => setTo(e.target.value)}
            data-testid="cr-log-to"
            className="mt-1"
          >
            <option value="live">{t('cr.log.toLive')}</option>
            {baselines.map(opt)}
          </Select>
        </label>
      </div>
    </Modal>
  )
}

export function FormExportButton({ projectId, cr }) {
  const { t } = useLang()
  const [busy, setBusy] = useState(false)
  const [outcome, mark] = useOutcome()
  return (
    <Button
      loading={busy}
      actionIcon={<BAR_ICONS.export size={16} />}
      actionState={outcome()}
      data-testid="cr-export-form"
      data-icon-only=""
      onClick={async () => {
        setBusy(true)
        try {
          const { blob, filename } = await exportChangeRequestForm(projectId, cr.id)
          saveBlob(blob, filename)
          mark('success')
        } catch (e) {
          emitApiError(e)
          mark('error')
        } finally {
          setBusy(false)
        }
      }}
    >
      {t('cr.export.form')}
    </Button>
  )
}
