// ============================================================================
//  approvalState.js — sade onay ekranının saf türetimleri (görev tanımı 27 §4).
//  Girdi: GET /approvals/matrix yanıtı + öğenin yaşam döngüsü durumu. Kuralı
//  sunucu uygular; burası yalnız neyin gösterileceğine karar verir.
// ============================================================================

/** "Düzenleme iste" ve "Reddet" gerekçesinin en kısa uzunluğu (sunucu ile aynı). */
export const COMMENT_MIN = 3
export const needsComment = (decision) => decision === 'changes' || decision === 'reject'

/** Durum -> rozet görünümü (renk tek başına anlam taşımaz: simge + metin). */
export const APPROVAL_STATUS_VIEW = {
  draft: { tone: 'neutral', glyph: '○', labelKey: 'ap.status.draft' },
  pending: { tone: 'info', glyph: '◐', labelKey: 'ap.status.pending' },
  changes: { tone: 'warn', glyph: '✎', labelKey: 'ap.status.changes' },
  rejected: { tone: 'err', glyph: '✕', labelKey: 'ap.status.rejected' },
  approved: { tone: 'ok', glyph: '✓', labelKey: 'ap.status.approved' },
  obsolete: { tone: 'neutral', glyph: '⊘', labelKey: 'ap.status.obsolete' },
}

export const PERSON_VIEW = {
  approve: { glyph: '✓', className: 'text-ui-ok', labelKey: 'ap.person.approve' },
  changes: { glyph: '✎', className: 'text-ui-warn', labelKey: 'ap.person.changes' },
  reject: { glyph: '✕', className: 'text-ui-err', labelKey: 'ap.person.reject' },
  pending: { glyph: '…', className: 'text-ui-text-3', labelKey: 'ap.person.pending' },
}

/** Kararı beklenen (ya da yazar olduğu için engellenen) kişi. */
const asked = (row) => row.required || row.invited || row.author
/** Listede gösterilecek kişiler: kararı beklenenler ve kaydı bloklayan satırlar. */
const listed = (row) => asked(row) || row.decision === 'changes' || row.decision === 'reject'

/** Yetki ya da rol yüzünden bu kullanıcıya kapalı geçiş: hiç sunulmaz. */
export const isDenied = (transition) =>
  (transition?.blockers || []).some((b) => ['PERMISSION_DENIED', 'WORKFLOW_ROLE'].includes(b.code))

/**
 * @param {{ matrix: object|null, workflow: object|null, row: object }} input
 *   workflow: useItemWorkflow `data` (state.category, transitions)
 */
export function approvalViewOf({ matrix, workflow, row }) {
  const voters = matrix?.voters || []
  const people = voters.filter(listed)
  const required = people.filter((v) => v.required)
  const me = voters.find((v) => v.voterId === matrix?.currentUserId) || null
  const category = workflow?.state?.category || null
  const approved = (matrix?.approvalStatus || row?.approvalStatus) === 'Approved'
  const decided = voters.some((v) => v.decision !== 'pending')
  const invitedWaiting = voters.some((v) => v.invited && v.decision === 'pending')
  const sent = category === 'review' || decided || invitedWaiting

  let status = 'draft'
  if (category === 'obsolete') status = 'obsolete'
  else if (approved) status = 'approved'
  else if (voters.some((v) => v.decision === 'changes')) status = 'changes'
  else if (voters.some((v) => v.decision === 'reject')) status = 'rejected'
  else if (sent) status = 'pending'

  const closed = status === 'approved' || status === 'obsolete' || Boolean(row?.locked)
  const mayVote = Boolean(me && asked(me))
  // Onaya gönderme: bulunulan durumdan gözden geçirme durumuna giden tanımlı geçiş.
  const transition =
    category === 'review' || closed
      ? null
      : (workflow?.transitions || []).find((x) => x.toState?.category === 'review') || null

  return {
    status,
    people,
    /** Onay yetkim var ama belgenin onaylayanları arasında değilim. */
    notRequested: Boolean(matrix?.selective && me?.pool && !asked(me)),
    /** Belge listesinde bu maddeyi onaylayacak yeterli kişi yok. */
    uncovered: Boolean(matrix?.uncovered),
    approvedCount: required.filter((v) => v.decision === 'approve').length,
    requiredCount: required.length,
    me,
    myDecision: me && me.decision !== 'pending' ? me.decision : null,
    mayVote,
    canVote: mayVote && !closed && (sent || Boolean(me?.invited)),
    authorBlocked: Boolean(me?.author),
    sent,
    closed,
    send: transition && !isDenied(transition) ? transition : null,
    /** Gönderince karar verecek diğer kişiler. */
    others: required.filter((v) => v.voterId !== matrix?.currentUserId && v.decision !== 'approve'),
  }
}

/**
 * Belge yöneticisi mi (07-belge-onayi §0: sahip, Proje Yürütücüsü, Proje Teknik Yürütücüsü,
 * Yönetici)? Sunucunun `document.rights` alanından okunur; rol izni (`manage_documents`) yetmez.
 * Gönder / geri çek / yeniden aç / hatırlat yalnız yöneticinindir.
 */
export const isDocumentManager = (rights) => Boolean(rights?.canManageApproval || rights?.isManager)
