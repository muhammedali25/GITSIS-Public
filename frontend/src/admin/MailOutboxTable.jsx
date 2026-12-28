// ============================================================================
//  MailOutboxTable.jsx — SMTP sayfasında giden kutusu satırları (durum süzgeçli).
//  Uç: GET /api/admin/mail-outbox?status=… (en çok 100 satır). Yeniden deneme uç
//  noktası arka yüzde yoktur; bu yüzden "Yeniden dene" düğmesi bilerek yoktur.
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { formatDateTime } from '../utils/format.js'
import ListCard from '../components/common/ListCard.jsx'
import { Select } from '../components/ui/index.js'
import { AdminLoading, AdminNote } from './AdminParts.jsx'
import { listMailOutbox } from '../services/notificationService.js'

export const OUTBOX_STATUSES = ['pending', 'sent', 'dead']

const fmt = (iso) => (iso ? formatDateTime(iso) || '—' : '—')

export default function MailOutboxTable({ status, onStatusChange }) {
  const { t } = useLang()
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
    <ListCard
      id="outbox-title"
      title={t('adp.smtp.outbox')}
      data-testid="outbox-table"
      tools={
        <Select
          aria-label={t('eke.outbox.status')}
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
      }
    >
      {st.error ? (
        <AdminNote tone="err" inline role="alert" className="min-h-11 px-4">
          {st.error}
        </AdminNote>
      ) : st.loading && !st.rows.length ? (
        <div className="py-3">
          <AdminLoading />
        </div>
      ) : st.rows.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-ui-text-2">{t('eke.outbox.empty')}</p>
      ) : (
        <table className="gx-admin-table">
          <thead>
            <tr>
              <th className="w-[20%]">{t('eke.outbox.to')}</th>
              <th>{t('eke.outbox.subject')}</th>
              <th className="w-28">{t('eke.outbox.status')}</th>
              <th className="w-24 text-right">{t('eke.outbox.attempts')}</th>
              <th className="w-40">{t('eke.outbox.created')}</th>
              <th className="w-[24%]">{t('eke.outbox.lastError')}</th>
            </tr>
          </thead>
          <tbody>
            {st.rows.map((r) => (
              <tr key={r.id} className="text-ui-text-2">
                <td className="text-ui-text">{r.toAddress}</td>
                <td>{r.subject}</td>
                <td>
                  {t(`eke.outbox.s.${r.status}`) === `eke.outbox.s.${r.status}`
                    ? r.status
                    : t(`eke.outbox.s.${r.status}`)}
                </td>
                <td className="tabular-nums lg:text-right">{r.attempts}</td>
                <td className="whitespace-nowrap tabular-nums">{fmt(r.createdAt)}</td>
                <td>{r.lastError || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ListCard>
  )
}
