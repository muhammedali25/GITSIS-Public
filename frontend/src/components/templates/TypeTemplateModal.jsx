// ============================================================================
//  TypeTemplateModal.jsx — Belge tipi için "Word şablonu" ve "Çıktı profili" sekmeleri (13 §1, §4).
//  Belge tipleri sayfasındaki satırdan açılır. Şablon yükleme / sürüm değiştirme proje lideri +
//  manage_documents; profil kaydı manage_documents ister (sunucu yine denetler).
// ============================================================================
import { useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Tabs, tabPanelProps } from '../ui/index.js'
import TemplatePanel from './TemplatePanel.jsx'
import ExportProfileForm from './ExportProfileForm.jsx'

export default function TypeTemplateModal({
  open,
  onClose,
  projectId,
  type,
  canManage,
  isProjectLead,
  initialTab = 'template',
  onProfileSaved,
}) {
  const { t } = useLang()
  const [tab, setTab] = useState(initialTab)
  return (
    <Modal
      open={open}
      onClose={onClose}
      maxWidth="max-w-5xl"
      title={t('tpl.modal.title', { name: type.name })}
      help={t('tpl.modal.sub')}
    >
      <div data-testid="type-template-modal">
        <Tabs
          idPrefix="tt"
          className="flex-wrap"
          ariaLabel={t('tpl.modal.title', { name: type.name })}
          value={tab}
          onChange={setTab}
          testIdPrefix="tt-tab"
          tabs={[
            { key: 'template', label: t('tpl.modal.tab.template') },
            { key: 'profile', label: t('tpl.modal.tab.profile') },
          ]}
        />
        <div className="pt-4" {...tabPanelProps('tt', tab)}>
          <p className="mb-3 text-[13px] text-ui-text-2">
            {t(tab === 'template' ? 'tpl.modal.templateGuide' : 'tpl.modal.profileGuide')}
          </p>
          {tab === 'template' ? (
            <TemplatePanel
              projectId={projectId}
              typeKey={type.key}
              typeName={type.name}
              canUpload={Boolean(canManage && isProjectLead)}
            />
          ) : (
            <ExportProfileForm
              projectId={projectId}
              typeKey={type.key}
              canManage={canManage}
              onSaved={onProfileSaved}
            />
          )}
        </div>
      </div>
    </Modal>
  )
}
