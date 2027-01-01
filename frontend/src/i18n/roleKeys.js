// Rol adları ve açıklamaları, kişiye rol verme, projeye rolle ekleme: role.*, rolesAdmin.*, roleMatrix.*, member.*

// Takım liderleri, müdürler ve direktörler: yetkileri ve açıklamaları aynıdır.
const OVERSEERS = {
  systems_team_lead: [
    'Sistem Tasarım Takım Lideri',
    'Systems Design Team Lead',
  ],
  simulation_team_lead: [
    'Simülasyon Takım Lideri',
    'Simulation Team Lead',
  ],
  hardware_team_lead: ['Donanım Tasarım Takım Lideri', 'Hardware Design Team Lead'],
  embedded_software_team_lead: ['Gömülü Yazılım Takım Lideri', 'Embedded Software Team Lead'],
  ui_software_team_lead: [
    'Kullanıcı Arayüz Yazılım Takım Lideri',
    'User Interface Software Team Lead',
  ],
  mechanical_team_lead: ['Mekanik Tasarım Takım Lideri', 'Mechanical Design Team Lead'],
  digital_team_lead: ['Sayısal Tasarım Takım Lideri', 'Digital Design Team Lead'],
  algorithm_team_lead: [
    'Algoritma Takım Lideri',
    'Algorithm Team Lead',
  ],
  platform_integration_team_lead: [
    'Platform Entegrasyon Takım Lideri',
    'Platform Integration Team Lead',
  ],
  system_test_team_lead: ['Sistem Test Takım Lideri', 'System Test Team Lead'],
  design_test_team_lead: ['Tasarım Test Takım Lideri', 'Design Test Team Lead'],
  quality_team_lead: ['Kalite Yönetimi Takım Lideri', 'Quality Management Team Lead'],
  production_team_lead: ['Üretim Takım Lideri', 'Production Team Lead'],
  systems_engineering_manager: ['Sistem Mühendisliği Müdürü', 'Systems Engineering Manager'],
  program_manager: [
    'Program Yönetim Müdürü',
    'Program Manager',
  ],
  portfolio_manager: [
    'Proje Portföy Müdürü',
    'Project Portfolio Manager',
  ],
  rf_design_manager: ['RF Tasarım Müdürü', 'RF Design Manager'],
  engineering_director: ['Mühendislik Direktörü', 'Engineering Director'],
  program_director: ['Program Yönetimi Direktörü', 'Program Management Director'],
  system_test_director: [
    'Sistem ve Test Mühendisliği Direktörü',
    'Systems and Test Engineering Director',
  ],
  production_logistics_director: ['Üretim ve Lojistik Destek Direktörü', 'Production and Logistics Support Director'],
}
const overseers = (lang, description) =>
  Object.fromEntries(
    Object.entries(OVERSEERS).flatMap(([key, names]) => [
      [`role.${key}`, names[lang]],
      [`role.${key}.desc`, description],
    ]),
  )

export const ROLE_STRINGS = {
  tr: {
    'role.admin.desc':
      'Yönetim konsolunu kullanır: hesaplar, roller ve sistem ayarları. Proje içeriğini açamaz.',
    'role.yonetici.desc': 'Üyesi olmasa da bütün projeleri görür ve düzenler. Yeni proje açamaz.',
    'role.system_engineer.desc': 'Gereksinimleri ve testleri yazar, bağlar ve onaylar.',
    'role.project_technical_lead.desc':
      'Gereksinimleri ve testleri yazar, bağlar ve onaylar. Doküman Baseline’ı alır, değişiklik taleplerini yönetir.',
    'role.configuration_manager.desc':
      'Doküman yapısını ve türlerini, Baseline’ı ve değişiklik taleplerini yönetir. Madde içeriğine yazmaz.',
    'role.quality_assurance_lead.desc':
      'Bütün kayıtları okur, gözden geçirmeyi yönetir ve onaylar. Madde içeriğine yazmaz.',
    'role.system_test_lead.desc':
      'Sistem seviyesi test tanımlarını, doğrulama bağlantılarını ve koşum kayıtlarını yönetir. Gözden geçirir ve onaylar.',
    'role.design_test_lead.desc':
      'Tasarım (alt sistem) testlerini, doğrulama bağlantılarını ve koşum kayıtlarını yönetir. Gözden geçirir ve onaylar.',
    'role.hardware_designer.desc':
      'Donanım alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    'role.embedded_software_designer.desc':
      'Gömülü yazılım alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    'role.desktop_software_designer.desc':
      'Masaüstü yazılım alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    'role.rf_designer.desc':
      'RF alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    'role.digital_designer.desc':
      'Sayısal tasarım alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    'role.mechanical_designer.desc':
      'Mekanik alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    'role.algorithm_designer': 'Algoritma Tasarımcısı',
    'role.algorithm_designer.desc':
      'Algoritma alt sistem gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    'role.platform_integration_lead.desc':
      'Platform entegrasyonundan sorumludur. Alt sistem gereksinimlerini yazar ve test koşumu kaydeder.',
    'role.eld_lead.desc':
      'Entegre lojistik destekten sorumludur. Alt sistem gereksinimlerini yazar ve test koşumu kaydeder.',
    'role.reader': 'Okuyucu',
    'role.reader.desc': 'Dokümanları okur. İçeriği değiştirmez, onay vermez.',
    'role.developer.desc':
      'Kayıtları okur ve düzenler. Ekleme, silme, bağlama ve onay yetkisi yoktur.',
    'role.designer.desc':
      'Alt sistem (yazılım, donanım) gereksinimlerinin sahibidir. Gözden geçirir ve onaylar.',
    'role.test_engineer.desc':
      'Test tanımlarını, doğrulama bağlantılarını ve koşum kayıtlarını yönetir. Gözden geçirir ve onaylar.',
    'role.group.project': 'Proje rolleri',
    'role.group.team': 'Takım liderleri',
    'role.group.manager': 'Müdürler',
    'role.group.director': 'Direktörler',
    'role.group.system': 'Sistem',
    'role.group.other': 'Diğer roller',
    'role.group.legacy': 'Eski roller',
    'role.search': 'Rol ara',
    'role.noMatch': 'Aramayla eşleşen rol yok.',

    'member.roleOption': '{role} ({n})',
    'member.roleNobody':
      '“{role}” rolünde kimse yok. Rolü Admin, Yönetim konsolu > Kullanıcılar bölümünden verir.',
    'member.roleAllAdded': 'Bu roldeki herkes projede.',
    'member.noMatch': 'Aramayla eşleşen kişi yok.',
    'member.inProjectAs': 'Projede: {role}. Rolünü üye listesinden değiştirin.',
    'member.added': '{name} projeye eklendi.',
    'member.saved': 'Kaydedildi',
    'member.undo': 'Geri al',
    'member.undoFor': 'Rol değişikliğini geri al: {name}',
    'member.raiseTitle': 'Yetki artıyor',
    'member.raiseBody': '{name} şu yetkileri de alacak:',
    'member.raiseConfirm': 'Rolü değiştir',
    'member.removed': '{name} projeden çıkarıldı.',
    'member.work.title': 'Bu kişinin açık işleri var',
    'member.work.body': '{name} projeden çıkarılırsa şu işler sahipsiz kalır:',
    'member.work.documentsOwned': 'Sahibi olduğu doküman',
    'member.work.documentTasks': 'Görevli olduğu doküman',
    'member.work.approvals': 'Bekleyen onay',
    'member.work.reviews': 'Bekleyen gözden geçirme',
    'member.work.items': 'Sorumlu olduğu madde',
    'member.work.defects': 'Açık hata',
    'member.work.changeRequests': 'Açık değişiklik talebi',
    'member.work.hazards': 'Açık tehlike kaydı',
    'member.work.heir': 'Maddeleri ve hataları devralacak kişi (isteğe bağlı)',
    'member.work.noHeir': 'Kimse devralmasın',
    'member.work.loadError': 'Devralabilecek kişiler yüklenemedi. Devretmeden çıkarabilirsiniz.',
    'member.work.byHand':
      'Doküman görevleri, onaylar ve öteki işler devredilmez. Yeni kişiyi o kaydın kendi ekranından seçin.',
    'member.work.confirm': 'Projeden çıkar',
    'member.work.moved': 'Devredilen iş: {n}.',
    'member.work.left': 'Sahipsiz kalan iş: {n}.',
    'member.err.INVALID_REPLACEMENT': 'Bu kişi işleri devralamaz. Başka birini seçin.',

    'rolesAdmin.explain': 'Kişiye rol, Kullanıcılar bölümünde verilir. Yetkiler burada düzenlenir.',
    'rolesAdmin.peopleColumn': 'Kişi',
    'rolesAdmin.people': '{n} kişi',
    'rolesAdmin.people.one': '{n} kişi',
    'rolesAdmin.showPeople': '{role} rolündeki {n} kişiyi göster',
    'rolesAdmin.empty': 'Görüntülenecek rol yok.',
    'rolesAdmin.edit': 'Düzenle',
    'rolesAdmin.editRole': '{role} rolünü düzenle',
    'rolesAdmin.saveNote': 'Kaydettiğiniz değişiklik bu roldeki herkesi etkiler.',
    'rolesAdmin.nameRequired': 'Rol adını yazın.',
    'rolesAdmin.nameTaken': 'Bu adda bir rol var. Başka bir ad yazın.',
    'rolesAdmin.manageTitle': 'Rolün durumu',
    'rolesAdmin.open': 'Rol etkin, kişilere verilebilir.',
    'rolesAdmin.closed': 'Rol devre dışı. Taşıyan kişiler yetkilerini kullanamaz.',
    'rolesAdmin.deletable': 'Bu rol hiç kullanılmıyorsa silinebilir.',
    'rolesAdmin.legacyTitle': 'Eski roller',
    'rolesAdmin.legacyNote': 'Yeni kişilere verilmez, taşıyanlarda çalışmaya devam eder.',
    'rolesAdmin.closeTitle': 'Rol kullanılıyor',
    'rolesAdmin.closeInUse':
      'Bu rol {people} kişide ve {projects} projede kullanılıyor. Devre dışı bırakırsanız bu kişiler rolün yetkilerini kullanamaz. Rolü yeniden açınca yetkiler geri gelir.',
    'rolesAdmin.start': 'Başlangıç yetkileri',
    'rolesAdmin.start.read': 'Yalnızca okuma',
    'rolesAdmin.start.copy': 'Şu rolden kopyala',
    'rolesAdmin.created':
      '{name} rolü oluşturuldu. Yetkilerini aşağıdan değiştirebilirsiniz. Kişilere Kullanıcılar bölümünden verin.',

    'ldap.legacyRole': 'Bu eski rol. Yeni kişiler için Okuyucu seçmeniz önerilir.',

    'roleMatrix.intro':
      'Her satır bir yetkidir. Kısmi, yetkinin yalnız gereksinimlerde veya yalnız testlerde açık olduğunu gösterir.',
    'roleMatrix.closing':
      'Dışa aktarma ve gözden geçirme ayrı yetki istemez, dokümana erişime bağlıdır.',
    'roleMatrix.na': 'Uygulanmaz',
    'roleMatrix.noScope': 'Gereksinim veya test seçin',
    ...overseers(
      0,
      'Eklendiği projeyi okur, yorum yazar ve kendisine gelen onayı verir. İçeriği değiştirmez.',
    ),
  },
  en: {
    'role.admin.desc':
      'Uses the admin console: accounts, roles and system settings. Cannot open project content.',
    'role.yonetici.desc':
      'Sees and edits every project, even without membership. Cannot create projects.',
    'role.system_engineer.desc': 'Writes, links and approves requirements and tests.',
    'role.project_technical_lead.desc':
      'Writes, links and approves requirements and tests. Creates document baselines and manages change requests.',
    'role.configuration_manager.desc':
      'Manages document structure and types, baselines and change requests. Does not edit item content.',
    'role.quality_assurance_lead.desc':
      'Reads all records, manages reviews and approves. Does not edit item content.',
    'role.system_test_lead.desc':
      'Manages system-level tests, verification links and run records. Reviews and approves.',
    'role.design_test_lead.desc':
      'Manages design (subsystem) tests, verification links and run records. Reviews and approves.',
    'role.hardware_designer.desc':
      'Owns the hardware subsystem requirements. Reviews and approves.',
    'role.embedded_software_designer.desc':
      'Owns the embedded software subsystem requirements. Reviews and approves.',
    'role.desktop_software_designer.desc':
      'Owns the desktop software subsystem requirements. Reviews and approves.',
    'role.rf_designer.desc': 'Owns the RF subsystem requirements. Reviews and approves.',
    'role.digital_designer.desc':
      'Owns the digital design subsystem requirements. Reviews and approves.',
    'role.mechanical_designer.desc':
      'Owns the mechanical subsystem requirements. Reviews and approves.',
    'role.algorithm_designer': 'Algorithm Designer',
    'role.algorithm_designer.desc':
      'Owns the algorithm subsystem requirements. Reviews and approves.',
    'role.platform_integration_lead.desc':
      'Responsible for platform integration. Writes subsystem requirements and records test runs.',
    'role.eld_lead.desc':
      'Responsible for integrated logistics support. Writes subsystem requirements and records test runs.',
    'role.reader': 'Reader',
    'role.reader.desc': 'Reads documents. Does not change content or approve.',
    'role.developer.desc': 'Reads and edits records. Cannot add, delete, link or approve.',
    'role.designer.desc': 'Owns subsystem (software, hardware) requirements. Reviews and approves.',
    'role.test_engineer.desc':
      'Manages tests, verification links and run records. Reviews and approves.',
    'role.group.project': 'Project roles',
    'role.group.team': 'Team leads',
    'role.group.manager': 'Managers',
    'role.group.director': 'Directors',
    'role.group.system': 'System',
    'role.group.other': 'Other roles',
    'role.group.legacy': 'Older roles',
    'role.search': 'Search roles',
    'role.noMatch': 'No role matches the search.',

    'member.roleOption': '{role} ({n})',
    'member.roleNobody':
      'No one has the role “{role}”. An Admin assigns it under Admin console > Users.',
    'member.roleAllAdded': 'Everyone with this role is already in the project.',
    'member.noMatch': 'No one matches the search.',
    'member.inProjectAs': 'In the project as {role}. Change the role in the member list.',
    'member.added': '{name} was added to the project.',
    'member.saved': 'Saved',
    'member.undo': 'Undo',
    'member.undoFor': 'Undo role change: {name}',
    'member.raiseTitle': 'More permissions',
    'member.raiseBody': '{name} will also get these permissions:',
    'member.raiseConfirm': 'Change role',
    'member.removed': '{name} was removed from the project.',
    'member.work.title': 'This person has open work',
    'member.work.body': 'If {name} is removed, this work will have no one in charge:',
    'member.work.documentsOwned': 'Documents they own',
    'member.work.documentTasks': 'Documents they work on',
    'member.work.approvals': 'Pending approvals',
    'member.work.reviews': 'Pending reviews',
    'member.work.items': 'Items they are responsible for',
    'member.work.defects': 'Open defects',
    'member.work.changeRequests': 'Open change requests',
    'member.work.hazards': 'Open hazard records',
    'member.work.heir': 'Person who takes over items and defects (optional)',
    'member.work.noHeir': 'No one takes over',
    'member.work.loadError':
      'The people who could take over could not be loaded. You can still remove this person.',
    'member.work.byHand':
      'Document tasks, approvals and other work are not handed over. Choose the new person on the screen of that record.',
    'member.work.confirm': 'Remove from project',
    'member.work.moved': 'Work handed over: {n}.',
    'member.work.left': 'Work with no one in charge: {n}.',
    'member.err.INVALID_REPLACEMENT': 'This person cannot take over the work. Choose someone else.',

    'rolesAdmin.explain': 'People get roles under Users. Permissions are edited here.',
    'rolesAdmin.peopleColumn': 'People',
    'rolesAdmin.people': '{n} people',
    'rolesAdmin.people.one': '{n} person',
    'rolesAdmin.showPeople': 'Show people with the role {role} ({n})',
    'rolesAdmin.empty': 'No roles to display.',
    'rolesAdmin.edit': 'Edit',
    'rolesAdmin.editRole': 'Edit the role {role}',
    'rolesAdmin.saveNote': 'Saved changes affect everyone with this role.',
    'rolesAdmin.nameRequired': 'Enter the role name.',
    'rolesAdmin.nameTaken': 'A role with this name already exists. Enter another name.',
    'rolesAdmin.manageTitle': 'Role status',
    'rolesAdmin.open': 'The role is active and can be assigned to people.',
    'rolesAdmin.closed': 'The role is disabled. People who have it cannot use its permissions.',
    'rolesAdmin.deletable': 'This role can be deleted if no one uses it.',
    'rolesAdmin.legacyTitle': 'Older roles',
    'rolesAdmin.legacyNote': 'Not assigned to new people. Still works for people who have it.',
    'rolesAdmin.closeTitle': 'The role is in use',
    'rolesAdmin.closeInUse':
      'This role is used by {people} people in {projects} projects. If you disable it, they lose its permissions until you enable it again.',
    'rolesAdmin.start': 'Starting permissions',
    'rolesAdmin.start.read': 'Read only',
    'rolesAdmin.start.copy': 'Copy from this role',
    'rolesAdmin.created':
      'The role {name} was created. You can change its permissions below. Assign it to people under Users.',

    'ldap.legacyRole': 'This is an older role. Reader is recommended for new people.',

    'roleMatrix.intro':
      'Each row is a permission. Partial means it is on for requirements only or tests only.',
    'roleMatrix.closing':
      'Export and review follow access to the document and have no separate permission.',
    'roleMatrix.na': 'Not applicable',
    'roleMatrix.noScope': 'Choose requirements or tests',
    ...overseers(
      1,
      'Reads the projects they are added to, comments, and gives requested approvals. Does not change content.',
    ),
  },
}
