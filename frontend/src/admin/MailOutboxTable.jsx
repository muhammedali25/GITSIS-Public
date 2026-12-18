// ============================================================================
//  MailOutboxTable.jsx — SMTP sayfasında giden kutusu satırları (durum süzgeçli).
//  Uç: GET /api/admin/mail-outbox?status=… (en çok 100 satır). Yeniden deneme uç
//  noktası arka yüzde yoktur; bu yüzden "Yeniden dene" düğmesi bilerek yoktur.
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { formatDateTime } from '../utils/format.js'
import { Select } from '../components/ui/index.js'
import { listMailOutbox } from '../services/notificationService.js'

export const OUTBOX_STATUSES = ['pending', 'sent', 'dead']

const fmt = (iso) => (iso ? formatDateTime(iso) || '—' : '—')

export default function MailOutboxTable({ status, onStatusChange }) {
  const { t, lang } = useLang()
  const [st, setSt] = useState({ loading: true, rows: [], error: null })

  useEffect(() => {
    let alive = true
    setSt((p) => ({ ...p, loading: true, error: null }))
    listMailOutbox(status ? { status } : {})
      .then((res) => {
        if (alive)
          setSt({ loading: false, rows: Array.isArray(res) ? res : res?.data || [], error: null })
      })
      .catch((err) => {
        if (alive)
          setSt({ loading: false, rows: [], error: err?.message || t('eke.outbox.loadError') })
      })
    return () => {
      alive = false
    }
  }, [status, t])

  return (
    <div className="card space-y-3 p-5" data-testid="outbox-table">
      <div className="flex items-center gap-2">
        <label htmlFor="outbox-status" className="text-sm font-semibold">
          {t('eke.outbox.status')}
        </label>
        <Select
          id="outbox-status"
          value={status || ''}
          onChange={(e) => onStatusChange(e.target.value)}
          data-testid="outbox-status"
        >
          <option value="">{t('eke.outbox.all')}</option>
          {OUTBOX_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`eke.outbox.s.${s}`)}
            </option>
          ))}
        </Select>
      </div>
      {st.error && (
        <p role="alert" className="text-sm text-rose-600">
          {st.error}
        </p>
      )}
      {!st.error && !st.loading && st.rows.length === 0 && (
        <p className="text-sm text-slate-500">{t('eke.outbox.empty')}</p>
      )}
      {st.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-slate-500">
                <th className="py-1 pr-3">{t('eke.outbox.to')}</th>
                <th className="py-1 pr-3">{t('eke.outbox.subject')}</th>
                <th className="py-1 pr-3">{t('eke.outbox.status')}</th>
                <th className="py-1 pr-3">{t('eke.outbox.attempts')}</th>
                <th className="py-1 pr-3">{t('eke.outbox.created')}</th>
                <th className="py-1">{t('eke.outbox.lastError')}</th>
              </tr>
            </thead>
            <tbody>
              {st.rows.map((r) => (
                <tr
                  key={r.id}
                  className="border-t border-slate-200 align-top dark:border-slate-700"
                >
                  <td className="py-1 pr-3">{r.toAddress}</td>
                  <td className="py-1 pr-3">{r.subject}</td>
                  <td className="py-1 pr-3">
                    {t(`eke.outbox.s.${r.status}`) === `eke.outbox.s.${r.status}`
                      ? r.status
                      : t(`eke.outbox.s.${r.status}`)}
                  </td>
                  <td className="py-1 pr-3">{r.attempts}</td>
                  <td className="py-1 pr-3">{fmt(r.createdAt, lang)}</td>
                  <td className="py-1 text-rose-700 dark:text-rose-300">{r.lastError || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
