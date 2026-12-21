import { MODULE_OF_SETTINGS_TAB } from '../../utils/expertModules.js'

/**
 * Sekme tanımları: key, labelKey, görünürlük (izin) ve devre dışı mı.
 * `modules`: { <modül>: boolean } — verilmezse (yalıtılmış kullanım) hiçbir sekme modüle göre gizlenmez.
 * `requested`: adreste açıkça istenen sekme; modülü kapalı olsa da listede kalır.
 */
export function settingsTabs({ isProjectLead, can, modules = null, requested = null }) {
  const lead = Boolean(isProjectLead)
  const fields = Boolean(can('manage_fields'))
  const docs = Boolean(can('manage_documents'))
  const any = lead || fields || docs || Boolean(can('manage_data_model'))
  const moduleOn = (key) => {
    const mod = MODULE_OF_SETTINGS_TAB[key]
    return !mod || !modules || modules[mod] === true || key === requested
  }
  return [
    { key: 'general', visible: any },
    { key: 'members', visible: lead },
    { key: 'doctypes', labelKey: 'sn.set.tab.doctypes', visible: docs },
    { key: 'approval', labelKey: 'sn.set.tab.approval', visible: lead },
    // Uzman modüller: aç / kapa kullanıcının kendi görünümüdür (tarayıcıda saklanır); her üye görür.
    { key: 'modules', labelKey: 'sn.set.tab.modules', visible: true },
    { key: 'attrs', visible: fields },
    { key: 'fields', visible: fields },
    { key: 'menu', visible: lead },
    { key: 'consistency', visible: any },
    // Veri modeli: her proje üyesi okuyabilir (salt okunur); değiştirmek manage_data_model ister.
    { key: 'datamodel', visible: true },
    // Adım 10 / 5b: yaşam döngüsü; her üye okur (salt okunur), değiştirmek manage_data_model ister.
    { key: 'lifecycle', visible: true },
    // Aşama 6: yazım kalitesi kuralları; her üye okur, değiştirmek proje yürütücüsüne aittir.
    { key: 'quality', visible: true },
    // Adım 10 (İP-9.7): tehlike / risk modülü; her üye okur, açma / kapama / ayar proje lideri ya da manage_data_model.
    { key: 'hazards', visible: true },
    // Adım 11: dış sistem bağlamaları (OpenProject); her üye okur (salt okunur), yönetmek proje liderine aittir.
    { key: 'integrations', visible: true },
    { key: 'audit-objectives', labelKey: 'auditPackage.catalog', visible: Boolean(can('read')) },
    { key: 'danger', visible: lead },
  ].filter((x) => x.visible && moduleOn(x.key))
}
