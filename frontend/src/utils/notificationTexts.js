// ============================================================================
//  notificationTexts.js — Bildirimin sabit Türkçe başlığı ve gövdesi, İngilizce ekranda İngilizce.
//  Sunucu başlığı Türkçe kaydeder. Kalıplar sabit cümlelere çapalıdır: kod, ad, başlık, yorum ve
//  gerekçe kullanıcının yazdığı gibi kalır. Tanınmayan sabit başlık yerine genel bir başlık yazılır.
// ============================================================================
import { fieldLabel } from '../components/baselines/baselineUtils.js'

const lower = (text) => text.toLocaleLowerCase('en-US')
const known = (prefix, map) => (raw, t) => (map[raw] ? lower(t(`${prefix}.${map[raw]}`)) : raw)
const same = (...keys) => Object.fromEntries(keys.map((k) => [k, k]))
const severity = known('review.severity', {
  engelleyici: 'blocking',
  önemli: 'major',
  küçük: 'minor',
  ...same('blocking', 'major', 'minor'),
})
const disposition = known('review.disposition', {
  kabul: 'accepted',
  'kısmen kabul': 'partially_accepted',
  ret: 'rejected',
  ...same('accepted', 'partially_accepted', 'rejected'),
})
const decision = known('cr.decision', {
  onaylandı: 'approved',
  reddedildi: 'rejected',
  ertelendi: 'deferred',
  ...same('approved', 'rejected', 'deferred'),
})
const field = (raw, t) => fieldLabel(raw, t, 'change-proposal')

const code = (m) => ({ code: m[1] })
const codeName = (m) => ({ code: m[1], name: m[2] })
const review = (m) => ({ review: m[1], title: m[2] })

/** Sıra önemlidir: aynı ekle biten başlıklarda dar kalıp önce gelir. */
const TITLES = [
  [/^Hatırlatma: (\S+) için onayınız bekleniyor$/, 'approvalReminder', code],
  [
    /^Hatırlatma: (\S+) gözden geçirmesi sizi bekliyor$/,
    'reviewReminder',
    (m) => ({ review: m[1] }),
  ],
  [/^(\S+) için onayınız istendi(?: \(.*\))?$/, 'approvalAsked', code],
  [/^(\S+) dokümanının onayı tamamlandı$/, 'approvalDone', code],
  [/^(\S+) için onay size devredildi(?: \(.*\))?$/, 'approvalDelegated', code],
  [
    /^(\S+): onay devredildi — (.+) → (.+)$/,
    'approvalPassed',
    (m) => ({ code: m[1], from: m[2], to: m[3] }),
  ],
  [/^(\S+) onayının son tarihi yaklaşıyor(?:: .*)?$/, 'approvalDueSoon', code],
  [/^(\S+) onayının son tarihi geçti(?:: .*)?$/, 'approvalOverdue', code],
  [/^(\S+) yeniden açıldı; yeniden onay gerekecek$/, 'reopened', code],
  [/^(\S+): düzeltmeler yapıldı, yeniden bakın$/, 'fixed', code],
  [/^(\S+) · (?:Değişikliklere yeniden bakın|Değişiklikleri İnceleyin)$/, 'lookAgain', code],
  [/^(\S+) onay turu geri çekildi$/, 'withdrawn', code],
  [/^(\S+): onayınızdan sonra doküman değişti$/, 'changedAfter', code],
  [/^(\S+): (.+) (?:düzeltme|düzenleme) istedi$/, 'itemChanges', codeName],
  [/^(\S+): (.+) reddetti$/, 'itemRejected', codeName],
  [/^(\S+) üzerindeki düzenleme kilidiniz kaldırıldı(?: \(.*\))?$/, 'lockRemoved', code],
  [/^(\S+)(?: · .+?)? · (.+) hata bildirdi$/, 'errorReported', codeName],
  [/^(\S+) · (.+) dokümanı size devretti$/, 'ownerAssigned', codeName],
  [/^(\S+)(?: · .+?)? · (.+) yorum yaptı$/, 'ownerComment', codeName],
  [/^(\S+)(?: · .+?)? · (.+) yanıt verdi$/, 'ownerReply', codeName],
  [/^(.+) sizi (.+) üzerinde andı$/, 'mentioned', (m) => ({ name: m[1], code: m[2] })],
  [/^(.+) tartışmasına yanıt \((.+)\)$/, 'threadReply', codeName],
  [/^(.+) üzerinde yanıt \((.+)\)$/, 'watchedReply', codeName],
  [/^(.+) üzerinde yorum \((.+)\)$/, 'watchedComment', codeName],
  [/^(.+) tartışması çözüldü \((.+)\)$/, 'threadResolved', codeName],
  [
    /^(\S+) için değişiklik önerisi \((.+)\)$/,
    'proposalMade',
    (m, t) => ({ code: m[1], field: field(m[2], t) }),
  ],
  [/^(\S+) geçersizleşti \((.+)\)$/, 'proposalOut', (m) => ({ proposal: m[1], code: m[2] })],
  [
    /^(\S+) için (\S+) bulgu \((\S+)\)$/,
    'findingRaised',
    (m, t) => ({ code: m[1], severity: severity(m[2], t), finding: m[3] }),
  ],
  [
    /^(\S+) karara bağlandı: (.+) \((.+)\)$/,
    'findingDecided',
    (m, t) => ({ finding: m[1], decision: disposition(m[2], t), code: m[3] }),
  ],
  [/^(\S+) engelleyici oldu \((.+)\)$/, 'findingBlocking', (m) => ({ finding: m[1], code: m[2] })],
  [/^(\S+) bulgusuna itiraz \((.+)\)$/, 'findingObjected', (m) => ({ finding: m[1], code: m[2] })],
  [/^Gözden geçirmeye davet: (.+)$/s, 'reviewInvite', (m) => ({ review: m[1] })],
  [/^Gözden geçirmeden çıkarıldınız: (.+)$/s, 'reviewLeft', (m) => ({ review: m[1] })],
  [/^(\S+) süresi yaklaşıyor: (.+)$/s, 'reviewSoon', review],
  [/^(\S+) süresi geçti: (.+)$/s, 'reviewOverdue', review],
  [/^(\S+) son tarihi değişti: (.+)$/s, 'reviewDate', review],
  [/^(\S+) iptal edildi: (.+)$/s, 'reviewCancelled', review],
  [/^(\S+) kapandı: (.+)$/s, 'reviewClosed', review],
  [/^(\S+) kapsamına (\d+) madde eklendi$/, 'reviewAdded', (m) => ({ review: m[1], n: m[2] })],
  [
    /^(\S+) kapsamından (\d+) madde çıkarıldı$/,
    'reviewTakenOut',
    (m) => ({ review: m[1], n: m[2] }),
  ],
  [/^Baseline imzanız istendi: (.+)$/s, 'baselineSign', (m) => ({ name: m[1] })],
  [/^Baseline imzalandı: (.+)$/s, 'baselineSigned', (m) => ({ name: m[1] })],
  [/^Denetim paketi hazır: (.+)$/s, 'packageReady', code],
  [/^Rapor hazır: (.+)$/s, 'reportReady', (m) => ({ name: m[1] })],
  [/^(\S+): bağlantısı şüpheli oldu$/, 'linkSuspect', code],
  [/^(\S+) analiz bekliyor: (.+)$/s, 'requestSubmitted', (m) => ({ code: m[1], title: m[2] })],
  [/^(\S+) uygulandı[.;] doğrulama bekliyor\.?$/i, 'requestDone', code],
  [/^(\S+) size atandı$/, 'requestAssigned', code],
  [
    /^(\S+) kararı: (.+)$/,
    'requestDecided',
    (m, t) => ({ code: m[1], decision: decision(m[2], t) }),
  ],
  [/^(\S+): dokümanınızda uygulanacak değişiklik var$/, 'requestInDoc', code],
  [/^Doküman gözden geçirmenize açıldı$/, 'qdms.review'],
  [/^Doküman kontrolünüze açıldı$/, 'qdms.control'],
  [/^Doküman sürecine katılımcı olarak eklendiniz$/, 'qdms.participants'],
  [/^Onayınıza bir doküman sunuldu$/, 'qdms.submit'],
  [/^Doküman onaylandı\. Yayımlayın\.$/, 'qdms.approve'],
  [/^Doküman yayımlandı$/, 'qdms.publish'],
  [/^(\S+) değişti$/, 'itemChanged', code],
]

/** Cümlesi başka türlerle ortak olan başlıklar yalnız kendi türünde aranır. */
const BY_TYPE = {
  change_accepted: [[/^(\S+): değişikliğiniz .+$/, 'changeAccepted', code]],
  change_rejected: [[/^(\S+): değişikliğiniz .+$/, 'changeRejected', code]],
  change_request_decided: [[/^(\S+) reddedildi$/, 'requestRejected', code]],
  proposal_accepted: [
    [
      /^(.+) kısmen kabul edildi \((.+)\)$/,
      'proposalPartly',
      (m) => ({ proposal: m[1], code: m[2] }),
    ],
    [/^(.+) kabul edildi \((.+)\)$/, 'proposalAccepted', (m) => ({ proposal: m[1], code: m[2] })],
  ],
  proposal_rejected: [
    [/^(.+) reddedildi \((.+)\)$/, 'proposalRejected', (m) => ({ proposal: m[1], code: m[2] })],
  ],
  approval_completed: [[/^(\S+) onaylandı$/, 'itemApproved', code]],
}

/** Başlığı kod, ad ve ok işaretinden oluşan türler. Çevrilecek sözcük taşımazlar. */
const NEUTRAL = /^(?:hazard_|defect_|workflow_transition$)/

const DEFECT = {
  Açık: 'open',
  'Üzerinde çalışılıyor': 'in_progress',
  Çözüldü: 'resolved',
  Doğrulandı: 'verified',
  Kapatıldı: 'closed',
  Reddedildi: 'rejected',
}

const BODIES = [
  [/^Gerekçe: (.*)$/s, 'reason.body', (m) => ({ reason: m[1] })],
  [/^Son tarih: (.*)$/, 'due.body', (m) => ({ date: m[1] })],
  [/^Not: (.*)$/s, 'note.body', (m) => ({ note: m[1] })],
  [/^(.+) düzeltme istemişti: “(.*)”$/s, 'fixed.asked', (m) => ({ name: m[1], note: m[2] })],
  [/^(\d+)\. tur\.?$/, 'fixed.round', (m) => ({ n: m[1] })],
  [/^Son bakışınızdan sonra içerik değişti\. Güncel farklara bakın\.$/, 'lookAgain.body'],
  [/^(.+) — .+; yeniden onaylamanız gerekiyor\.$/s, 'changedAfter.body', (m) => ({ title: m[1] })],
  [
    /^"([\w.]+)" alanı başka bir yoldan değişti\.$/,
    'proposalOut.body',
    (m, t) => ({ field: field(m[1], t) }),
  ],
  [/^(\d+) bağlantı şüpheli; bağlı bir öğe değişti\.$/, 'linkSuspect.body', (m) => ({ n: m[1] })],
  [/^Kalıntı risk kabul edildi \((.+)\)\.$/, 'riskAccepted.body', (m) => ({ level: m[1] })],
  [/^Kalıntı risk kabulü bekliyor \((.+)\)\.$/, 'riskWaiting.body', (m) => ({ level: m[1] })],
]

const apply = (rules, text, t) => {
  for (const [re, key, params] of rules ?? []) {
    const m = re.exec(text)
    if (m) return t(`notif.s.${key}`, params?.(m, t))
  }
  return null
}

/** Gövdesi kullanıcının yazısı olan türler. Bunlarda yalnız başlık çevrilir. */
const USER_BODY =
  /^(?:mention|thread_reply|thread_resolved|watched_item_discussion|document_owner_comment|document_error_reported|document_owner_assigned|finding_raised)$/

function englishBody(n, t) {
  const { type, body } = n
  if (!body || USER_BODY.test(type)) return body
  if (type === 'watched_item_changed')
    return /^[a-z][\w.]*(, [a-z][\w.]*)*$/.test(body)
      ? body
          .split(', ')
          .map((f) => field(f, t))
          .join(', ')
      : body
  if (type === 'defect_updated')
    return body.replace(/^Durum: (.+)$/, (_, raw) => {
      const key = `s10.def.status.${DEFECT[raw] ?? raw}`
      const label = t(key)
      return t('notif.s.status.body', { status: label === key ? raw : label })
    })
  if (type === 'approval_requested')
    return body.replace(
      /^(.*) — Gerekçe: (.*)$/s,
      (_, title, reason) => `${title}\n${t('notif.s.reason.body', { reason })}`,
    )
  const whole = apply(BODIES, body, t)
  if (whole) return whole
  // Birkaç satırlık gövdede yalnız sabit satırlar çevrilir.
  return body
    .split('\n')
    .map((line) => apply(BODIES, line, t) ?? line)
    .join('\n')
}

/** Kayıtlı bildirimin İngilizcesi: { title, body }. Kayıt değişmez. */
export function englishNotification(n, t) {
  const title = n.title ?? ''
  const known = apply(BY_TYPE[n.type], title, t) ?? apply(TITLES, title, t)
  const other = () =>
    [n.target?.documentCode ?? n.target?.code, t('notif.s.other')].filter(Boolean).join(' · ')
  return {
    title: known ?? (NEUTRAL.test(n.type) || !title ? title : other()),
    body: englishBody(n, t),
  }
}
