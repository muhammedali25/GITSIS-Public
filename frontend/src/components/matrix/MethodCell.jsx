// ============================================================================
//  MethodCell.jsx — Matris / tablo hücresinde gereksinimin PLANLANAN doğrulama yöntem(ler)i.
//  Tek yazma yolu: PATCH …/requirements/:id/field { field: 'plannedVerificationMethod', value,
//  expectedVersion } (PUT ile aynı denetimler: sürüm, düzenleme kilidi 423, onay kilidi, yaşam döngüsü,
//  değişiklik talebi, izin — hepsi sunucuda). Değer kanonik virgüllü metindir ("T,A"); çoklu seçim
//  MethodChipEdit ile, okuma/yazma utils/plannedMethods.js ile yapılır (ham değer tek anahtarla
//  karşılaştırılmaz).
//  Düzenlenebilirlik görünür sayfa için TOPLU `/editability` yanıtından gelir (`editability` = o
//  satırın öğesi); `fieldEditable.plannedVerificationMethod === false` ya da engelleyici neden hücreyi
//  salt okunur yapar ve nedeni (ör. "Şu anda X düzenliyor.") ipucu olarak verir. Bilinmiyorsa iyimserdir.
//  Kayıt iyimserdir; hata olursa eski değer geri gelir ve hücrenin altında açık ileti çıkar.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import MethodChipEdit from '../spec/MethodChipEdit.jsx'
import { patchItemField } from '../../services/queryService.js'
import { getRequirementVersion } from '../../services/chainService.js'
import { chainErrorText } from '../chain/chainUtils.js'
import { cellReasonText, editabilityVerdict, failureKindOf } from '../../utils/cellEdit.js'
import {
  joinPlannedMethods,
  parsePlannedMethods,
  plannedMethodCodes,
  plannedMethodNames,
  plannedMethodOptions,
} from '../../utils/plannedMethods.js'

export const METHOD_FIELD = 'plannedVerificationMethod'

/** Yazma hatası -> hücre iletisi. 423 / ITEM_LOCKED kimin düzenlediğini söyler. */
export function methodErrorText(err, t) {
  const code = err?.status === 423 && !err?.code ? 'ITEM_LOCKED' : err?.code
  const holder = err?.data?.holder || err?.holder || null
  if (code === 'ITEM_LOCKED') return cellReasonText({ code, holder }, t)
  const kind = failureKindOf({ code })
  if (kind === 'locked' || kind === 'cr') {
    const text = cellReasonText({ ...(err?.data || {}), code, holder }, t)
    if (text) return text
  }
  return chainErrorText(err, t, t('form.saveError'))
}

/** Yöntemin tabloda yazımı: soluk kod, ardından ad. */
export function MethodText({ value }) {
  const { lang } = useLang()
  return (
    <>
      <span className="font-mono text-ui-text-3">{plannedMethodCodes(value, lang)}</span>{' '}
      <span>{plannedMethodNames(value, lang)}</span>
    </>
  )
}

export default function MethodCell({
  projectId,
  requirementId,
  code,
  value,
  version,
  editability,
  canWrite = true,
  disabled = false,
  onSaved,
  onConflict,
  testId = 'method-cell',
}) {
  const { t, lang } = useLang()
  const [shown, setShown] = useState(() => joinPlannedMethods(value))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  // Satır dışarıdan yenilenince (ör. sürüm çakışması sonrası) gösterilen değer izler; kayıt sürerken değil.
  // Yalnız `value` değiştiğinde çalışır (kayıt bitince eski değere geri dönmez).
  const busyRef = useRef(false)
  useEffect(() => {
    if (!busyRef.current) setShown(joinPlannedMethods(value))
  }, [value])

  const methods = useMemo(() => plannedMethodOptions(lang), [lang])
  const verdict = editabilityVerdict(editability, t, METHOD_FIELD)
  const editable = Boolean(canWrite && requirementId && verdict?.ok !== false)
  const keys = parsePlannedMethods(shown)
  const names = plannedMethodNames(keys, lang)

  const save = async (next) => {
    const nextValue = joinPlannedMethods(next)
    if (busy || !editable || nextValue === joinPlannedMethods(shown)) return
    const before = shown
    busyRef.current = true
    setBusy(true)
    setError('')
    setShown(nextValue)
    try {
      const expectedVersion = Number.isInteger(version)
        ? version
        : await getRequirementVersion(projectId, requirementId)
      if (!Number.isInteger(expectedVersion) || expectedVersion < 1)
        throw new Error(t('form.saveError'))
      const res = await patchItemField(projectId, 'requirement', requirementId, {
        field: METHOD_FIELD,
        value: nextValue,
        expectedVersion,
      })
      if (!alive.current) return
      const saved = res?.row ? joinPlannedMethods(res.row[METHOD_FIELD]) : nextValue
      setShown(saved)
      onSaved?.(res, saved)
    } catch (e) {
      if (!alive.current) return
      setShown(before)
      setError(methodErrorText(e, t))
      if (e?.code === 'VERSION_CONFLICT') onConflict?.(e)
    } finally {
      busyRef.current = false
      if (alive.current) setBusy(false)
    }
  }

  const label = `${t('spec.method.label')}${code ? ` (${code})` : ''}: ${names || t('spec.method.none')}`
  return (
    <div data-testid={testId} data-value={shown || ''} aria-busy={busy || undefined}>
      {editable ? (
        // Tabloda düğme kutusuz durur; yazısı sütun başlığıyla aynı çizgide başlar.
        <span className="-my-[5px] -ml-[7px] flex h-7 items-center [&>button:hover]:!bg-ui-surface-3 [&>button]:!border-transparent [&>button]:!bg-none [&>button]:!text-xs [&>button]:!shadow-none [&_.font-mono]:!text-ui-text-3">
          <MethodChipEdit
            method={shown}
            label={names}
            methods={methods}
            disabled={disabled || busy}
            onSelect={save}
            ariaLabel={label}
            testId={`${testId}-edit`}
          />
        </span>
      ) : (
        <span
          data-testid={`${testId}-ro`}
          title={verdict?.reason || undefined}
          aria-label={verdict?.reason ? `${label}. ${verdict.reason}` : label}
          className="text-[12px]"
        >
          {keys.length ? (
            <MethodText value={keys} />
          ) : (
            <span className="text-ui-text-3">{t('spec.method.none')}</span>
          )}
        </span>
      )}
      {error && (
        <p
          role="alert"
          data-testid={`${testId}-error`}
          className="mt-0.5 text-xs font-medium text-ui-err"
        >
          {error}
        </p>
      )}
    </div>
  )
}
