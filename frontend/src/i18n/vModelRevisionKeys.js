// ============================================================================
//  vModelRevisionKeys.js — V modeli sadeleştirme, ikinci tur sahip kararları 5 / 7 / 8 / 9
//  (görev tanımı 26, Bölüm 13; dilim V4): belgenin gösterilen sürümü (taslak / Baseline),
//  görevli listesi (proje görevleri), ana test planının diyagramdaki yeri ve belge içi
//  "gereksinim başına doğrulama yöntemi" tablosu, birden çok müşteri belgesi.
//  Belge / belge tipi ADLARI burada yoktur: onlar sunucudan gelir.
// ============================================================================
const ROLE_NAMES = [
  ['project_technical_lead', 'Proje Teknik Yürütücüsü', 'Project Technical Lead'],
  ['configuration_manager', 'Konfigürasyon Sorumlusu', 'Configuration Manager'],
  ['quality_assurance_lead', 'Kalite Güvence Sorumlusu', 'Quality Assurance Lead'],
  ['system_test_lead', 'Sistem Test Sorumlusu', 'System Test Lead'],
  ['design_test_lead', 'Tasarım Test Sorumlusu', 'Design Test Lead'],
  ['hardware_designer', 'Donanım Tasarımcısı', 'Hardware Designer'],
  ['embedded_software_designer', 'Gömülü Yazılım Tasarımcısı', 'Embedded Software Designer'],
  ['desktop_software_designer', 'Masaüstü Yazılım Tasarımcısı', 'Desktop Software Designer'],
  ['rf_designer', 'RF Tasarımcısı', 'RF Designer'],
  ['digital_designer', 'Sayısal Tasarımcısı', 'Digital Designer'],
  ['mechanical_designer', 'Mekanik Tasarımcısı', 'Mechanical Designer'],
  ['platform_integration_lead', 'Platform Entegrasyon Sorumlusu', 'Platform Integration Lead'],
  ['eld_lead', 'ELD Sorumlusu', 'ILS Lead'],
]
const roleNames = (i) => Object.fromEntries(ROLE_NAMES.map((r) => [`role.${r[0]}`, r[i]]))

export const V_MODEL_REVISION_STRINGS = {
  tr: {
    // --- Belgenin sürümü (karar 7) ---
    'docrev.draft': '{v}',
    'docrev.draftAfter': '{v}',
    'docrev.baselined': '{v}',
    'docrev.plain': '{v}',
    'docrev.tag.draft': '(taslak)',
    'docrev.hint.draft': 'Bu sürüm henüz yayımlanmadı.',
    'docrev.hint.draftAfter': 'Yeni taslak. Önceki sürüm ({b}) korunuyor.',
    'docrev.hint.baselined':
      'Bu sürüm kayıtlıdır. Yeni sürümde yapılan düzenlemeler bu kaydı değiştirmez.',

    // --- Görevli listesi (karar 5) ---
    ...roleNames(1),
    'duty.pm': 'Proje Yürütücüsü',
    'member.roleGroup.duties': 'Proje görevleri',
    'member.roleGroup.other': 'Diğer roller',
    'perm.manage_baselines.label': "Doküman sürümünü ve proje Baseline'ını kaydeder",
    'perm.manage_baselines.desc':
      'Doküman Baseline’ı alabilir ve imzacı atayabilir. Baseline silme ve dokümanı Baseline’dan geri yükleme Proje Yürütücüsüne özeldir.',

    // --- Ana test planı diyagramın üstünde (karar 8) ---
    'vdg.plan.label': 'Doğrulamanın genel planı',
    'vdg.plan.tagline': 'Doğrulamanın genel planı: her gereksinim hangi yöntemle doğrulanacak',
    'vdg.plan.scope': 'Tüm seviyeleri kapsar',
    'vdg.plan.purpose':
      'Her gereksinimin hangi yöntemle (Test, Gösterim, Analiz, Uygunluk Belgesi, Muayene) doğrulanacağı ve genel yaklaşım bu dokümanda planlanır.',
    'vdg.plan.st.noMethod': 'yöntemi seçilmemiş gereksinim: {n} · toplam {total}',
    'vdg.plan.st.allSet': '{total} gereksinimin hepsinin yöntemi seçili',
    'vdg.plan.st.none': 'Dokümanlarda henüz gereksinim yok',
    'vdg.plan.step.method': '{n} gereksinime doğrulama yöntemi seç',
    'vdg.purpose.test-description.customer':
      'Müşteri isterlerini doğrulayan kabul testlerinin adımları bu dokümanda yazılır.',
    'vdg.step.create.acceptance': 'Kabul testleri dokümanını oluştur',
    'vdg.needLeft': 'Önce bu seviyenin gereksinim dokümanı oluşturulmalı.',
    'vdg.level.customer.n': 'Seviye 1 · Müşteri ({i} / {n})',
    'vdg.intro.plan':
      'Sol kol ne istendiğini, sağ kol nasıl doğrulanacağını gösterir; üstteki kutu tüm seviyelerin doğrulama planıdır. Vurgulu kutu önerilen sıradaki adımdır; istediğiniz adımdan başlayabilirsiniz.',

    // --- Ana test planı belgesinde yöntem tablosu ---
    'planm.title': 'Gereksinim başına doğrulama yöntemi',
    'planm.desc': 'Yöntemi hücreden seçin. Bir gereksinim için birden fazla yöntem seçebilirsiniz.',
    'planm.show': 'Yöntem tablosunu göster',
    'planm.hide': 'Yöntem tablosunu gizle',
    'planm.col.id': 'ID',
    'planm.col.text': 'Gereksinim',
    'planm.col.doc': 'Doküman',
    'planm.col.method': 'Planlanan yöntem',
    'planm.col.tests': 'Doğrulayan test',
    'planm.filter.doc': 'Doküman',
    'planm.filter.all': 'Tüm gereksinim dokümanları',
    'planm.filter.missing': 'Yalnız yöntemi seçilmemişler',
    'planm.summary': '{total} gereksinim · yöntemi seçilmemiş: {n}',
    'planm.empty': 'Dokümanlarda henüz gereksinim yok.',
    'planm.empty.filtered': 'Bu süzgece uyan gereksinim yok.',
    'planm.more': 'Daha fazla göster ({n} kaldı)',
    'planm.loading': 'Gereksinimler okunuyor…',
    'planm.tests.n': '{n} test',
    'planm.tests.none': 'test yok',
    'planm.methodOf': '{id} planlanan doğrulama yöntemi',
    'planm.none': 'seçilmemiş',
    'planm.open': '{id} gereksinimini dokümanında aç',

    // --- Birden çok müşteri belgesi (karar 9) ---
    'chain.ing.src.multi.title': 'Bu projede kaynak dosyadan alınmış dokümanlar var: {docs}',
    'chain.ing.src.multi.body':
      'Dosyayı ayrı bir müşteri dokümanı olarak veya mevcut dokümanın yeni sürümü olarak aktarın. Yeni sürümde maddeler önceki sürümle karşılaştırılır ve aynı doküman güncellenir.',
    'chain.ing.src.single.warn':
      'Bu türde yalnızca bir müşteri dokümanı oluşturabilirsiniz. Ayrı bir doküman aktarmak için önce Doküman türleri ayarlarında tekrara izin verin.',
  },
  en: {
    'docrev.draft': '{v}',
    'docrev.draftAfter': '{v}',
    'docrev.baselined': '{v}',
    'docrev.plain': '{v}',
    'docrev.tag.draft': '(draft)',
    'docrev.hint.draft': 'This version is not published yet.',
    'docrev.hint.draftAfter': 'New draft. The previous version ({b}) is preserved.',
    'docrev.hint.baselined':
      'This version is saved. Edits made in a new version do not change this record.',

    ...roleNames(2),
    'duty.pm': 'Project Manager',
    'member.roleGroup.duties': 'Project duties',
    'member.roleGroup.other': 'Other roles',
    'perm.manage_baselines.label': 'Saves document versions and project baselines',
    'perm.manage_baselines.desc':
      'May take document Baselines and assign signatories. Deleting a Baseline and restoring a document from one stay with the project manager.',

    'vdg.plan.label': 'Overall verification plan',
    'vdg.plan.tagline': 'Overall verification plan: which method verifies each requirement',
    'vdg.plan.scope': 'Covers every level',
    'vdg.plan.purpose':
      'The method (Test, Demonstration, Analysis, Certificate of Conformance, Inspection) used to verify each requirement and the overall approach are planned in this document.',
    'vdg.plan.st.noMethod': 'requirements without a method: {n} · {total} in total',
    'vdg.plan.st.allSet': 'all {total} requirements have a method',
    'vdg.plan.st.none': 'No requirements in the documents yet',
    'vdg.plan.step.method': 'Choose a verification method for {n} requirements',
    'vdg.purpose.test-description.customer':
      'The steps of the acceptance tests that verify the customer requirements are written in this document.',
    'vdg.step.create.acceptance': 'Create the acceptance test document',
    'vdg.needLeft': 'The requirement document of this level must be created first.',
    'vdg.level.customer.n': 'Level 1 · Customer ({i} / {n})',
    'vdg.intro.plan':
      'The left arm shows what is required, the right arm how it will be verified; the box on top is the verification plan of every level. The highlighted box is the suggested next step; you may start from any step.',

    'planm.title': 'Verification method per requirement',
    'planm.desc':
      'The requirements of every requirement document. Choose the method in the cell; a requirement may have several methods.',
    'planm.show': 'Show the method table',
    'planm.hide': 'Hide the method table',
    'planm.col.id': 'ID',
    'planm.col.text': 'Requirement',
    'planm.col.doc': 'Document',
    'planm.col.method': 'Planned method',
    'planm.col.tests': 'Verifying tests',
    'planm.filter.doc': 'Document',
    'planm.filter.all': 'All requirement documents',
    'planm.filter.missing': 'Only those without a method',
    'planm.summary': '{total} requirements · without a method: {n}',
    'planm.empty': 'No requirements in the documents yet.',
    'planm.empty.filtered': 'No requirement matches this filter.',
    'planm.more': 'Show more ({n} left)',
    'planm.loading': 'Reading requirements…',
    'planm.tests.n': '{n} tests',
    'planm.tests.none': 'no test',
    'planm.methodOf': 'Planned verification method of {id}',
    'planm.none': 'not chosen',
    'planm.open': 'Open requirement {id} in its document',

    'chain.ing.src.multi.title': 'This project already has documents from source files: {docs}',
    'chain.ing.src.multi.body':
      'You can take the new file as a separate customer document (additional requirements, a standard) or as a new revision of one of these documents. With a revision the clauses are compared with the previous version and the same document is updated.',
    'chain.ing.src.single.warn':
      'You can create only one customer document of this type. To import a separate document, first allow repeats in the Document types settings.',
  },
}
