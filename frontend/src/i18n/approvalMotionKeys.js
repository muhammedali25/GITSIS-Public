// Onay hareketleri ve toplu onay ön denetimi (dört göz, toplu işlem kimliği).
export const APPROVAL_MOTION_STRINGS = {
  tr: {
    'apm.bulk.blocked':
      '{n} kaydı siz yazdınız ya da son değiştirdiniz. Bunları başka biri onaylamalı, bu yüzden atlanacak.',
    'apm.bulk.blockedRow':
      'Yazdığınız ya da son değiştirdiğiniz kaydı siz onaylayamazsınız. Başka biri onaylamalı.',
    'apm.bulk.batch': 'Toplu işlem kimliği: {id}',
    'apm.fourEyes.lock': 'Dört göz kuralı kilidi',
    'apm.seal': 'İmza kabul edildi',
    'apm.steps': '{ok}/{n} onaylayan tamamlandı',
    'apm.unlock.done': 'Kilit açıldı',
  },
  en: {
    'apm.bulk.blocked':
      'Records you wrote or last changed: {n}. Someone else must approve them, so they will be skipped.',
    'apm.bulk.blockedRow':
      'You cannot approve a record you wrote or last changed. Someone else must approve it.',
    'apm.bulk.batch': 'Bulk operation ID: {id}',
    'apm.fourEyes.lock': 'Four-eyes rule lock',
    'apm.seal': 'Signature accepted',
    'apm.steps': '{ok} of {n} approvers done',
    'apm.unlock.done': 'Unlocked',
  },
}
