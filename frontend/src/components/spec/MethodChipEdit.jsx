// ============================================================================
//  MethodChipEdit.jsx — 2b-2: şartname bloğundaki özellik çipinin (planlanan doğrulama yöntemi)
//  YERİNDE düzenlenmesi. Çip bir menü düğmesidir; bir yöntem seçmek o yöntemi EKLER / ÇIKARIR (çoklu seçim)
//  ve NORMAL güncelleme yolundan kaydeder (sürüm, düzenleme kilidi, onay kilidi, izin sunucuda).
//  Yöntem yoksa "+ Yöntem" gösterilir. `onSelect` kanonik virgüllü metin ("T,A") ya da null alır.
// ============================================================================
import { useState } from 'react'
import { Menu } from '../ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  joinPlannedMethods,
  parsePlannedMethods,
  plannedMethodCode,
  plannedMethodCodes,
  plannedMethodNames,
  togglePlannedMethod,
} from '../../utils/plannedMethods.js'

export default function MethodChipEdit({
  method,
  label,
  methods = [],
  onSelect,
  testId,
  disabled = false,
  ariaLabel,
}) {
  const { t, lang } = useLang()
  const [busy, setBusy] = useState(false)
  const selected = parsePlannedMethods(method)
  const current = joinPlannedMethods(selected)
  const save = async (next) => {
    if ((next || null) === current || busy || disabled) return
    setBusy(true)
    try {
      await onSelect(next || null)
    } finally {
      setBusy(false)
    }
  }
  const items = [
    ...methods.map((m) => {
      const on = selected.includes(m.key)
      return {
        key: m.key,
        label: `${on ? '✓ ' : ''}${m.code || plannedMethodCode(m.key, lang)} — ${m.label}`,
        disabled,
        onSelect: () => save(togglePlannedMethod(selected, m.key, !on)),
      }
    }),
    {
      key: 'none',
      label: t('spec.method.none'),
      separatorBefore: true,
      disabled: disabled || !current,
      onSelect: () => save(null),
    },
  ]
  const names = label || plannedMethodNames(selected, lang) || method
  return (
    <Menu
      label={ariaLabel || `${t('spec.method.label')}: ${names || t('spec.method.none')}`}
      align="start"
      items={items}
      buttonProps={{
        'data-testid': testId || 'method-chip-edit',
        'data-value': current || '',
      }}
      triggerClassName={`ui-focus inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[11px] font-semibold ${
        current
          ? 'border-ui-field/60 text-ui-text-2 hover:border-ui-accent'
          : 'border-dashed border-ui-field/70 text-ui-text-3 hover:border-ui-accent hover:text-ui-accent-soft-fg'
      } ${busy ? 'opacity-60' : ''}`}
      trigger={
        current ? (
          <>
            <span className="font-mono text-ui-accent-soft-fg">
              {plannedMethodCodes(selected, lang)}
            </span>
            <span>{names}</span>
          </>
        ) : (
          <>+ {t('tbl2.chip.addMethod')}</>
        )
      }
    />
  )
}
