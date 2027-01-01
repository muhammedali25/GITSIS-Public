// T2-B — Word gidiş-dönüşünde seçili uygulama: satır onay kutuları, açık onay, plan değişti akışı.
export const roundTripSelectKeys = {
  tr: {
    'rtSelect.row': 'İçe al: {label}',
    'rtSelect.all': 'Tümünü seç',
    'rtSelect.none': 'Hiçbirini seçme',
    'rtSelect.count': '{n} / {total} seçili',
    'rtSelect.import': 'Seçilen {n} değişikliği içe al',
    'rtSelect.import.empty': 'İçe almak için en az bir değişiklik seçin.',
    'rtSelect.confirm.title': 'İçe almayı onaylayın',
    'rtSelect.confirm.selected': 'Seçili: {n}',
    'rtSelect.confirm.notSelected': 'Seçilmeyen (yazılmaz): {n}',
    'rtSelect.confirm.stale': 'Güncel olmayan veya atlanan (yazılmaz): {n}',
    'rtSelect.confirm.mode.propose':
      'Seçili değişiklikler değişiklik önerisi olarak açılır; kayıtlar doğrudan değişmez.',
    'rtSelect.confirm.mode.apply':
      'Seçili değişiklikler normal güncelleme yolundan doğrudan uygulanır; kilitli ya da engelli satır atlanır ve raporlanır.',
    'rtSelect.confirm.ok': 'Onayla ve içe al',
    'rtSelect.confirm.cancel': 'Vazgeç',
    'rtSelect.planChanged':
      'Plan değişti: dosya ya da kayıtlar kuru çalıştırmadan sonra değişmiş. Hiçbir şey yazılmadı. Kuru çalıştırmayı yenileyin ve seçimi yeniden yapın.',
    'rtSelect.planChanged.refresh': 'Kuru çalıştırmayı yenile',
    'tpl.rt.status.not_selected': 'seçilmedi',
    'tpl.err.ROUNDTRIP_PLAN_CHANGED':
      'Plan değişti; hiçbir şey yazılmadı. Kuru çalıştırmayı yenileyin.',
    'tpl.err.ROUNDTRIP_UNKNOWN_OP':
      'Seçimde bu plana ait olmayan bir işlem var; kuru çalıştırmayı yenileyin.',
    'tpl.err.ROUNDTRIP_EMPTY_SELECTION': 'İçe alınacak en az bir değişiklik seçin.',
    'tpl.err.ROUNDTRIP_PLAN_HASH_REQUIRED': 'Seçili uygulama için plan özeti gerekir.',
    'tpl.err.ROUNDTRIP_BAD_SELECTION': 'Seçim listesi okunamadı.',
    'tpl.err.ROUNDTRIP_NO_COMMENT_TEXT': 'Word yorumunun metni bulunamadı.',
  },
  en: {
    'rtSelect.row': 'Import: {label}',
    'rtSelect.all': 'Select all',
    'rtSelect.none': 'Select none',
    'rtSelect.count': '{n} of {total} selected',
    'rtSelect.import': 'Import the {n} selected changes',
    'rtSelect.import.empty': 'Select at least one change to import.',
    'rtSelect.confirm.title': 'Confirm the import',
    'rtSelect.confirm.selected': 'Selected: {n}',
    'rtSelect.confirm.notSelected': 'Not selected (not written): {n}',
    'rtSelect.confirm.stale': 'Out of date or skipped (not written): {n}',
    'rtSelect.confirm.mode.propose':
      'The selected changes are opened as change proposals; records are not changed directly.',
    'rtSelect.confirm.mode.apply':
      'The selected changes are applied directly through the normal update path; a locked or blocked row is skipped and reported.',
    'rtSelect.confirm.ok': 'Confirm and import',
    'rtSelect.confirm.cancel': 'Cancel',
    'rtSelect.planChanged':
      'The plan changed: the file or the records changed after the dry run. Nothing was written. Refresh the dry run and select again.',
    'rtSelect.planChanged.refresh': 'Refresh the dry run',
    'tpl.rt.status.not_selected': 'not selected',
    'tpl.err.ROUNDTRIP_PLAN_CHANGED': 'The plan changed; nothing was written. Refresh the dry run.',
    'tpl.err.ROUNDTRIP_UNKNOWN_OP':
      'The selection holds an operation that is not part of this plan; refresh the dry run.',
    'tpl.err.ROUNDTRIP_EMPTY_SELECTION': 'Select at least one change to import.',
    'tpl.err.ROUNDTRIP_PLAN_HASH_REQUIRED': 'A selective import needs the plan hash.',
    'tpl.err.ROUNDTRIP_BAD_SELECTION': 'The selection list could not be read.',
    'tpl.err.ROUNDTRIP_NO_COMMENT_TEXT': 'The text of the Word comment was not found.',
  },
}
