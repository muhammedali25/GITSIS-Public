// ============================================================================
//  testFlowKeys.js — Test akışı metinleri: "Test yaz", koşum (tek ve toplu) ve koşum dosyaları.
// ============================================================================
export const TEST_FLOW_STRINGS = {
  tr: {
    'tf.write': 'Test yaz',
    'tf.write.chip': 'Testi yok — Test yaz',
    'tf.noDocRight':
      'Test oluşturmak, doğrulama bağlantısı kurmak ve dokümana eklemek için yetki gerekir.',
    'tf.more': 'Diğer seçenekler',
    'tf.open': 'Testi aç',
    'tf.run': 'Koştur',
    'tf.files': 'Dosyalar',
    'tf.files.type': '{name}: bu dosya türü eklenemez.',
    'tf.files.size': '{name}: dosya boş ya da 20 MB sınırından büyük.',
    'tf.files.failed': 'Koşum kaydedildi, dosya eklenemedi.',
    'tf.files.retry': 'Dosyaları yeniden dene',
    'tf.batch.saveNext': 'Kaydet ve sonraki',
    'tf.batch.saveLast': 'Kaydet ve bitir',
    'tf.batch.skip': 'Atla',
    'tf.batch.continue': 'Dosyasız devam et',
    'tf.batch.done': '{saved} koşum kaydedildi, {skipped} atlandı.',
    'tf.batch.lockedSkipped':
      'Onaylı testler ({n}) yalnız koşturulur; diğer toplu işlemler onları atlar.',
  },
  en: {
    'tf.write': 'Write test',
    'tf.write.chip': 'No test — Write test',
    'tf.noDocRight': 'You need permission to create a test, link it and add it to a document.',
    'tf.more': 'More options',
    'tf.open': 'Open test',
    'tf.run': 'Run',
    'tf.files': 'Files',
    'tf.files.type': '{name}: this file type cannot be attached.',
    'tf.files.size': '{name}: the file is empty or larger than the 20 MB limit.',
    'tf.files.failed': 'The run was saved, but a file could not be attached.',
    'tf.files.retry': 'Try the files again',
    'tf.batch.saveNext': 'Save and next',
    'tf.batch.saveLast': 'Save and finish',
    'tf.batch.skip': 'Skip',
    'tf.batch.continue': 'Continue without files',
    'tf.batch.done': 'Runs saved: {saved}, skipped: {skipped}.',
    'tf.batch.lockedSkipped': 'Approved tests ({n}) can only be run; other bulk actions skip them.',
  },
}
