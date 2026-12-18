// ============================================================================
//  ModuleOffNotice.jsx — Kapalı bir uzman modülün sayfası adresle (derin bağ) açıldığında tek satırlık
//  öneri. Modülü burada AÇMAZ: tek aç/kapa yeri Proje ayarları › Uzman modüller sekmesidir; düğme
//  yalnız oraya götürür. Modül açıkken (ve kabuk kapsamı yokken) hiçbir şey çizilmez.
//  Tehlike sayfasında sunucu modülü kapalıysa da çizilmez: sayfanın kendi
//  "modül kapalı" boş durumu tek uyarıdır.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import useExpertModules from '../../hooks/useExpertModules.js'
import useHazardModule from '../../hooks/useHazardModule.js'
import { IconSettings } from '../common/Icons.jsx'
import { Button } from '../ui/index.js'

export default function ModuleOffNotice({ moduleKey, projectId, onNavigate }) {
  const { t } = useLang()
  const { isOn } = useExpertModules(projectId)
  const hazards = useHazardModule()
  if (isOn(moduleKey) || (moduleKey === 'hazards' && !hazards.enabled)) return null
  return (
    <div
      role="status"
      data-testid="module-off-notice"
      className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ui-line bg-ui-surface-2 px-3 py-2"
    >
      <p className="min-w-0 text-[13px] text-ui-text-2">
        {t('sn.mod.offNotice', { name: t(`sn.mod.${moduleKey}.name`) })}
      </p>
      <Button
        size="sm"
        onClick={() => onNavigate('project-settings', 'tab=modules')}
        data-testid={`module-settings-${moduleKey}`}
      >
        <IconSettings size={14} /> {t('sn.mod.settings')}
      </Button>
    </div>
  )
}
