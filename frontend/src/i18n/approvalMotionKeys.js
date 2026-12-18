// Onay hareketleri ve toplu onay ön denetimi (dört göz, toplu işlem kimliği).
export const APPROVAL_MOTION_STRINGS = {
  tr: {
    'apm.bulk.blocked':
      '{n} kayıt dört göz kuralı nedeniyle atlanacak: bunları siz yazdınız ya da son değiştirdiniz.',
    'apm.bulk.blockedRow': 'Dört göz kuralı: bu kaydı siz yazdınız ya da son değiştirdiniz',
    'apm.bulk.batch': 'Toplu işlem kimliği: {id}',
    'apm.fourEyes.lock': 'Dört göz kuralı kilidi',
    'apm.seal': 'İmza kabul edildi',
    'apm.steps': '{ok}/{n} onaylayan tamamlandı',
    'apm.unlock.done': 'Kilit açıldı',
  },
  en: {
    'apm.bulk.blocked':
      '{n} record(s) will be skipped because of the four-eyes rule: you wrote or last modified them.',
    'apm.bulk.blockedRow': 'Four-eyes rule: you wrote or last modified this record',
    'apm.bulk.batch': 'Bulk operation ID: {id}',
    'apm.fourEyes.lock': 'Four-eyes rule lock',
    'apm.seal': 'Signature accepted',
    'apm.steps': '{ok} of {n} approvers done',
    'apm.unlock.done': 'Unlocked',
  },
}
