// ============================================================================
//  DefectSuggestion.jsx — Kusur için dış durum önerisi (18 §5, §9): "OpenProject'te kapatıldı — kusuru çözüldü
//  yapmak ister misiniz?". Öneri KENDİLİĞİNDEN uygulanmaz: "Uygula" kullanıcıyı mevcut kusur durum geçişi
//  penceresine götürür (gerekçe / çözüm alanı orada istenir, normal `PATCH /defects/:id`). Yalnız mevcut durumdan
//  geçerli bir geçişse gösterilir; "Şimdilik yoksay" bu oturumda kartı gizler.
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { DEFECT_TRANSITIONS } from '../../services/verificationService.js'
import { usableSuggestion } from '../../utils/integrationUtils.js'

export default function DefectSuggestion({ links, defect, bindings = [], canExecute, onApply }) {
  const { t } = useLang()
  const [dismissed, setDismissed] = useState(() => new Set())
  const link = (links || []).find((l) => {
    const s = usableSuggestion(l, defect, DEFECT_TRANSITIONS)
    return s && !dismissed.has(`${l.id}:${s}`)
  })
  if (!link) return null
  const target = usableSuggestion(link, defect, DEFECT_TRANSITIONS)
  const system =
    bindings.find((b) => b.id === link.bindingId)?.endpoint?.name || t('int.sug.system')
  return (
    <div
      role="region"
      aria-label={t('int.sug.title')}
      className="rounded-lg border border-ui-info/40 bg-ui-info-bg p-3"
      data-testid="defect-suggestion"
      data-target={target}
    >
      <p className="text-[13px] font-semibold text-ui-text">
        <span aria-hidden="true">ℹ </span>
        {t('int.sug.text', {
          system,
          status: link.externalStatus || '?',
          target: t(`s10.def.status.${target}`),
        })}
      </p>
      <p className="mt-0.5 text-[12px] text-ui-text-2">{t('int.sug.hint')}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {canExecute ? (
          <Button
            size="sm"
            variant="primary"
            onClick={() => onApply(target)}
            data-testid="defect-suggestion-apply"
          >
            {t('int.sug.apply', { target: t(`s10.def.status.${target}`) })}
          </Button>
        ) : (
          <span className="text-[12px] text-ui-text-3">{t('int.sug.noRight')}</span>
        )}
        <Button
          size="sm"
          onClick={() => setDismissed((s) => new Set(s).add(`${link.id}:${target}`))}
          data-testid="defect-suggestion-dismiss"
        >
          {t('int.sug.dismiss')}
        </Button>
      </div>
    </div>
  )
}
