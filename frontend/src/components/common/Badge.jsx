// ============================================================================
//  Badge.jsx  —  Durum / Oncelik / Tip / DAL rozetleri.
//  constants.js icindeki stil eslemelerinden beslenir.
// ============================================================================
import {
  STATUS_STYLES,
  PRIORITY_STYLES,
  DAL_STYLES,
  CATEGORY_STYLES,
} from '../../utils/constants.js'
import { clearanceDisplay } from '../../utils/clearance.js'
import useDataModel from '../../hooks/useDataModel.js'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { valueLabel, normalizeField } from '../../utils/valueLabels.js'
import { tadSummary } from '../spec/tadText.js'
import {
  TEST_VERIFICATION_STYLES,
  TEST_VERIFICATION_LABEL_KEY,
  TEST_VERIFICATION_HINT_KEY,
  testVerificationOf,
  definitionApprovalOf,
} from '../../utils/testVerification.js'
import {
  VERIFICATION,
  VERIFICATION_STYLES,
  VERIFICATION_LABEL_KEY,
  VERIFICATION_HINT_KEY,
  requirementStatusState,
} from '../../utils/verification.js'

// `durum`: durum bildiren rozet; Modern temada önünde renkli nokta görünür.
function Pill({ children, className = '', durum = false }) {
  return (
    <span
      data-durum={durum ? '' : undefined}
      data-ot-rozet=""
      className={
        'inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ' +
        className
      }
    >
      {children}
    </span>
  )
}

// Gizlilik (clearance) seviyesi rozeti: etiketler utils/clearance.js + i18n'den.
const CLEARANCE_STYLES = {
  1: 'bg-slate-100 text-slate-600 ring-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600',
  2: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-800',
  3: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-800',
  4: 'bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-800',
  5: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800',
}

export function ClearanceBadge({ level, t }) {
  const n = Number(level) || 1
  return (
    <span data-testid="clearance-badge" data-level={n}>
      <Pill className={CLEARANCE_STYLES[n] || CLEARANCE_STYLES[1]}>{clearanceDisplay(n, t)}</Pill>
    </span>
  )
}

// Rozet etiketleri cevirili gosterilir (depolanan deger degismez). Dil baglami
// yoksa (yalniz test/izole kullanim) deger oldugu gibi yazilir.
function useValueLabel() {
  const lang = useLangOptional()
  return (kind, value) => (lang ? valueLabel(kind, value, lang.t) : value)
}

export function StatusBadge({ value }) {
  const label = useValueLabel()
  return (
    <Pill durum className={STATUS_STYLES[value] || ''}>
      {label('status', value)}
    </Pill>
  )
}

/**
 * Issue #105: Gereksinim DOGRULAMA rozeti. Gereksinimler kendi baslarina
 * onaylanmaz; durum onlari dogrulayan test senaryolarindan turetilir
 * (bkz. utils/verification.js). `info` = buildVerificationIndex ciktisi.
 */
export function VerificationBadge({ info, t, showCount = true }) {
  const state = info?.state || VERIFICATION.UNVERIFIABLE
  const label = t(VERIFICATION_LABEL_KEY[state])
  const hint = t(VERIFICATION_HINT_KEY[state])
  const total = info?.total || 0
  // Faaliyet yontemli maddede sonuc yalniz testlerden gelmez: sayac ve teste ozgu ipucu yoktur.
  const activity = Boolean(info?.activity)
  // Sayac rozet uzerinde: "2/3" = 3 bagli testin 2'si onayli.
  const counter = showCount && !activity && total > 0 ? ` ${info.approved}/${total}` : ''
  // Gectigi halde bagi supheli oldugu icin sayilmayan sonuc varsa ipucu NEDENI soyler.
  const suspect = state === VERIFICATION.PENDING ? info?.suspect || 0 : 0
  const title =
    suspect > 0
      ? t('ver.suspect.hint', { n: suspect })
      : activity
        ? t('verificationActivity.statusHint')
        : total > 0
          ? `${hint} (${t('ver.counterHint', { ok: info.approved, n: total })})`
          : hint
  return (
    <span
      data-testid="verification-badge"
      data-durum=""
      data-state={state}
      title={title}
      data-ot-rozet=""
      className={
        'inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ' +
        (VERIFICATION_STYLES[state] || '')
      }
    >
      {label}
      {counter && <span className="ml-1 tabular-nums opacity-70">{counter}</span>}
    </span>
  )
}

/**
 * Kayitli gereksinim durumunun DOGRULAMA rozeti (dogrulama faaliyetli maddeler).
 * VerificationBadge'den farki: sonuc yalniz bagli testlerden degil, faaliyetlerden
 * de gelir; sayac ve teste ozgu ipucu yoktur.
 */
export function RequirementStatusBadge({ status, t }) {
  const state = requirementStatusState(status)
  return (
    <span
      data-testid="requirement-status-badge"
      data-durum=""
      data-state={state}
      title={t('verificationActivity.statusHint')}
      data-ot-rozet=""
      className={
        'inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ' +
        VERIFICATION_STYLES[state]
      }
    >
      {t(VERIFICATION_LABEL_KEY[state])}
    </span>
  )
}

/**
 * Test DOGRULAMA SONUCU rozeti (Not Run / Passed / Failed / Blocked / Stale).
 * `value` verilmezse `tc` kaydindan okunur. Tanim onayindan BAGIMSIZDIR.
 */
export function TestVerificationBadge({ tc, value, t }) {
  const state = value || testVerificationOf(tc)
  return (
    <span
      data-testid="test-verification-badge"
      data-durum=""
      data-state={state}
      title={t(TEST_VERIFICATION_HINT_KEY[state])}
      data-ot-rozet=""
      className={
        'inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ' +
        (TEST_VERIFICATION_STYLES[state] || '')
      }
    >
      {t(TEST_VERIFICATION_LABEL_KEY[state])}
    </span>
  )
}

const DEFINITION_STYLES = {
  approved:
    'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60',
  pending:
    'bg-amber-100 text-amber-800 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60',
  rejected:
    'bg-rose-100 text-rose-800 ring-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/60',
}

/** Test TANIM onayi rozeti (approvalStatus); sonuctan BAGIMSIZDIR. */
export function DefinitionApprovalBadge({ tc, t }) {
  const state = definitionApprovalOf(tc)
  return (
    <span
      data-testid="definition-approval-badge"
      data-durum=""
      data-state={state}
      title={t(`tv.def.${state}.hint`)}
      data-ot-rozet=""
      className={
        'inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ' +
        DEFINITION_STYLES[state]
      }
    >
      {t(`tv.def.${state}`)}
    </span>
  )
}

export function PriorityBadge({ value }) {
  const label = useValueLabel()
  return <Pill className={PRIORITY_STYLES[value] || ''}>{label('priority', value)}</Pill>
}

export function TypeBadge({ value }) {
  const label = useValueLabel()
  // Veri modeli (1b): ad ve renk modelden (ozel / pasif tipler dahil); yerlesikler bugunku gorunumde.
  const { model } = useDataModel()
  return <Pill className={value ? model.styleOf(value) : ''}>{label('type', value)}</Pill>
}

export function CategoryBadge({ value }) {
  if (!value) return null
  const shown = normalizeField(value)
  return <Pill className={CATEGORY_STYLES[shown] || CATEGORY_STYLES['Genel'] || ''}>{shown}</Pill>
}

export function DalBadge({ value }) {
  const lang = useLangOptional()
  return (
    <span
      data-ot-rozet=""
      className={
        'inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-bold ring-1 ring-inset ' +
        (DAL_STYLES[value] || '')
      }
      title={lang ? lang.t('dal.title') : 'DO-178C DAL'}
    >
      {value}
    </span>
  )
}

// Herhangi bir modular oznitelik degeri icin genel amacli rozet. `def.key`
// 'priority'/'dal_level' ise gorsel surekliligi korumak icin mevcut ozel
// stilleri (PRIORITY_STYLES/DAL_STYLES) kullanir; digerlerinde notr bir
// rozet gosterir. Boolean/diger tipler duz metin olarak yazilir.
export function AttrBadge({ def, value }) {
  if (value === null || value === undefined || value === '') return null
  if (Array.isArray(value))
    return (
      <span className="inline-flex flex-wrap gap-1">
        {value.map((v) => (
          <AttrBadge key={v} def={def} value={v} />
        ))}
      </span>
    )
  if (def.dataType === 'boolean') {
    return <Pill>{value ? '✓' : '—'}</Pill>
  }
  if (def.key === 'priority') return <PriorityBadge value={value} />
  if (def.key === 'dal_level') return <DalBadge value={value} />
  if (def.dataType === 'select') return <Pill>{value}</Pill>
  return (
    <span className="text-xs text-slate-600 dark:text-slate-300">{String(tadSummary(value))}</span>
  )
}

export default Pill
