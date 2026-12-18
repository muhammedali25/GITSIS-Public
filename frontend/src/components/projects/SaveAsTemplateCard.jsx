// ============================================================================
//  SaveAsTemplateCard.jsx — Proje ayarları › Genel: "Bu projenin yapısını şablon olarak kaydet"
//  (Adım 10, 16 §3). Yapı = ayarlar, belge tipleri + çıktı profilleri, veri modeli, yaşam döngüleri,
//  öznitelikler, alanlar, menü, yakalama kuralları, boş belge kapları. ÖĞE İÇERİĞİ, kütüphane dosyaları,
//  üyeler ve kod öneki ASLA kopyalanmaz. Yalnız proje lideri ya da `manage_projects` kaydeder (sunucu denetler);
//  şablonun gizlilik etiketi kaydedenin gördüğü en gizli belge kabıdır.
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Field, Input } from '../ui/index.js'
import { saveProjectAsTemplate } from '../../services/adminService.js'
import { errorText } from '../../utils/errors.js'
import { SummaryBadges } from '../common/TemplateSummary.jsx'

const KEY_RE = /^[a-z][a-z0-9_-]{1,59}$/

/** Ada göre anahtar önerisi (küçük harf, tire; geçersizse boş). */
export function suggestTemplateKey(name) {
  const k = String(name || '')
    .toLowerCase()
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 59)
  return KEY_RE.test(k) ? k : ''
}

export default function SaveAsTemplateCard({ projectId, projectName }) {
  const { t } = useLang()
  const [name, setName] = useState(projectName ? `${projectName} ${t('s10.tpl.nameSuffix')}` : '')
  const [key, setKey] = useState('')
  const [keyTouched, setKeyTouched] = useState(false)
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(null)
  const effKey = keyTouched ? key : suggestTemplateKey(name)
  const valid = KEY_RE.test(effKey) && name.trim().length > 0

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    setSaved(null)
    try {
      const tpl = await saveProjectAsTemplate(projectId, {
        key: effKey,
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
      })
      setSaved(tpl)
    } catch (err) {
      setError(
        err?.code === 'TEMPLATE_EXISTS'
          ? t('s10.err.TEMPLATE_EXISTS')
          : errorText(err, t, t('form.saveError')),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      data-testid="setting-save-template"
      aria-labelledby="set-save-template"
      className="rounded-lg border border-ui-line bg-ui-surface p-4"
    >
      <h2 id="set-save-template" className="text-sm font-bold text-ui-text">
        {t('s10.tpl.saveTitle')}
      </h2>
      <p className="text-[13px] text-ui-text-3">{t('s10.tpl.saveDesc')}</p>
      <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label={t('s10.tpl.name')}>
          <Input
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            data-testid="template-name"
          />
        </Field>
        <Field
          label={t('s10.tpl.key')}
          help={t('s10.tpl.keyHint')}
          error={keyTouched && key && !KEY_RE.test(key) ? t('s10.tpl.keyInvalid') : null}
        >
          <Input
            className="font-mono"
            value={keyTouched ? key : effKey}
            maxLength={60}
            onChange={(e) => {
              setKeyTouched(true)
              setKey(e.target.value)
            }}
            data-testid="template-key"
          />
        </Field>
        <Field label={t('s10.tpl.description')} className="sm:col-span-2">
          <Input
            value={description}
            maxLength={500}
            onChange={(e) => setDescription(e.target.value)}
            data-testid="template-description"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={!valid}
            data-testid="template-save"
          >
            {t('s10.tpl.save')}
          </Button>
          {error && (
            <span
              role="alert"
              className="text-[13px] text-ui-err"
              data-testid="template-save-error"
            >
              {error}
            </span>
          )}
        </div>
      </form>
      {saved && (
        <div role="status" className="mt-3 space-y-1" data-testid="template-saved">
          <p className="text-[13px] text-ui-ok">{t('s10.tpl.saved', { name: saved.name })}</p>
          <SummaryBadges summary={saved.summary} t={t} />
        </div>
      )}
    </section>
  )
}
