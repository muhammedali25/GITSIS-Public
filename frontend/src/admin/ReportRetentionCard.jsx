import { useEffect, useRef, useState } from 'react'
import { Button, Field, Input } from '../components/ui/index.js'
import { useLang } from '../context/LanguageContext.jsx'
import useUnsavedGuard from '../hooks/useUnsavedGuard.jsx'
import { getReportRetention, saveReportRetention } from '../services/reportRetentionService.js'
import { useSessionClock } from '../utils/sessionClock.js'

const fields = ['generatedReportDays', 'auditPackageDays']
const toForm = (policy) => Object.fromEntries(fields.map((key) => [key, String(policy[key] ?? '')]))
const validDays = (value) =>
  value.trim() === '' || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 36500)
const toDays = (value) => (value.trim() === '' ? null : Number(value))

export default function ReportRetentionCard({ viewerId }) {
  const { t } = useLang()
  const { notice: sessionNotice } = useSessionClock()
  const otherAccount = sessionNotice?.kind === 'locked' && sessionNotice.otherAccount
  const [version, setVersion] = useState(0)
  const [view, setView] = useState(null)
  const [form, setForm] = useState(null)
  const [notice, setNotice] = useState(null)
  const [saving, setSaving] = useState(false)
  const action = useRef(null)

  useEffect(() => {
    if (!viewerId) return
    const controller = new AbortController()
    getReportRetention({ signal: controller.signal, expectedActorId: viewerId }).then(
      (policy) => {
        if (controller.signal.aborted) return
        setView({ policy })
        setForm(toForm(policy))
      },
      () => {
        if (!controller.signal.aborted) setView({ failed: true })
      },
    )
    return () => controller.abort()
  }, [viewerId, version])

  useEffect(() => () => action.current?.abort(), [viewerId])

  // Hesap değişince eski isteği iptal et. Taslak, ilk yönetici yeniden girene kadar bellekte kalır.
  useEffect(() => {
    if (!otherAccount || !action.current) return
    action.current.abort()
    action.current = null
    setSaving(false)
  }, [otherAccount])

  const reload = () => {
    setView(null)
    setNotice(null)
    setVersion((previous) => previous + 1)
  }
  const save = async () => {
    if (
      !viewerId ||
      !view?.policy ||
      action.current ||
      !fields.every((key) => validDays(form[key]))
    )
      return
    const controller = new AbortController()
    action.current = controller
    setSaving(true)
    setNotice(null)
    try {
      const policy = await saveReportRetention(
        {
          expectedVersion: view.policy.version,
          ...Object.fromEntries(fields.map((key) => [key, toDays(form[key])])),
        },
        { signal: controller.signal, expectedActorId: viewerId },
      )
      if (controller.signal.aborted) return
      setView({ policy })
      setForm(toForm(policy))
      setNotice('saved')
    } catch (error) {
      if (!controller.signal.aborted)
        setNotice(error.code === 'REPORT_RETENTION_CONFLICT' ? 'conflict' : 'saveError')
    } finally {
      if (!controller.signal.aborted) {
        action.current = null
        setSaving(false)
      }
    }
  }

  const ready = Boolean(view?.policy && form)
  const invalid = ready && fields.some((key) => !validDays(form[key]))
  const changed = ready && fields.some((key) => toDays(form[key]) !== view.policy[key])
  useUnsavedGuard({ open: true, dirty: invalid || changed })
  if (otherAccount) return null
  return (
    <section className="card mx-auto max-w-3xl space-y-4" aria-labelledby="report-retention-title">
      <h2 id="report-retention-title" className="text-sm font-bold text-ui-text">
        {t('retention.title')}
      </h2>
      <p className="text-sm text-ui-text-2">{t('retention.description')}</p>
      {!view && (
        <p role="status" className="text-sm text-ui-text-2">
          {t('app.loading')}
        </p>
      )}
      {view?.failed && (
        <p role="alert" className="text-sm text-ui-err">
          {t('retention.loadError')}
        </p>
      )}
      {ready && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
          className="space-y-4"
        >
          <p className="text-sm text-ui-text-2">{t('retention.daysHelp')}</p>
          <div className="grid gap-3 md:grid-cols-2">
            {fields.map((key) => (
              <Field
                key={key}
                label={t(`retention.${key}`)}
                error={!validDays(form[key]) ? t('retention.invalid') : null}
              >
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  placeholder={t('retention.unlimited')}
                  value={form[key]}
                  disabled={saving}
                  onChange={(event) =>
                    setForm((prior) => ({ ...prior, [key]: event.target.value }))
                  }
                />
              </Field>
            ))}
          </div>
          <p className="rounded-md bg-ui-warn-bg px-3 py-2 text-sm text-ui-text">
            {t('retention.dueNotice')}
          </p>
          <Button
            type="submit"
            variant="primary"
            disabled={saving || invalid || !changed || notice === 'conflict'}
          >
            {t('retention.save')}
          </Button>
        </form>
      )}
      {notice && (
        <p
          role={notice === 'saved' ? 'status' : 'alert'}
          className={`text-sm ${notice === 'saved' ? 'text-ui-ok' : 'text-ui-err'}`}
        >
          {t(`retention.${notice}`)}
        </p>
      )}
      {(notice === 'conflict' || view?.failed) && (
        <Button onClick={reload}>{t('retention.reload')}</Button>
      )}
    </section>
  )
}
