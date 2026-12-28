import { randomUUID as publicationUUID } from 'node:crypto';
import { bindPublished, recipientAccess } from './whatIfPublication.js';
// ============================================================================
//  notifications.js — Faz 2 (IP-2.3): uygulama ici bildirim, tercih, izleme ve
//  e-posta kuyrugu.
//
//  Kurallar:
//   - Bildirim, tetikleyen degisiklikle AYNI transaction'da yazilir (notify(tx,…)).
//   - Alici projenin aktif uyesi olmalidir. Alici ogeyi goremiyorsa (gizlilik
//     seviyesi ya da okuma izni) satir ICERIKSIZ yazilir (redacted=true, genel
//     baslik, derin bagda kimlik yok, etiket 1). Anma (mention) zaten yazma
//     aninda reddedilir (threads.js).
//   - Kisa surede (NOTIFICATION_BATCH_MINUTES, varsayilan 10) ayni konudaki
//     okunmamis bildirim tek satirda toplanir (count artar, e-posta tekrar
//     gonderilmez).
//   - E-posta: yalniz SMTP yapilandirilmissa ve kullanicinin tercihi aciksa
//     giden kutusuna (OutboundMail) yazilir; arka plan gondericisi (mailer.js)
//     yalniz yapilandirilmis sunucuya gonderir. E-posta YALNIZ kod + baglanti
//     tasir (oge metni / baslik yok); alici ogeyi goremiyorsa genel metin.
// ============================================================================
import express from 'express';
import { prisma, bad, wrap } from './chainCommon.js';
import {
  projectMembers,
  memberCanSee,
  loadItem,
  assertItemReadable,
  pageArgs,
  keysetDesc,
  encodeCursor,
} from './reviewCommon.js';
import { createSmtpSettingsService } from './smtpSettings.js';
import { isValidAddress } from './smtp.js';
import { verifyPassword } from './auth.js';

export const smtpSettings = createSmtpSettingsService(prisma);

const L = (tr, en) => ({ tr, en });
/** Olay katalogu: varsayilan kanallar (tercih satiri yoksa). */
export const NOTIFICATION_EVENTS = {
  document_owner_comment: {
    label: L('Sahibi olduğum dokümana yorum', 'Comment on a document I own'),
    mandatory: true,
    inApp: true,
    email: false,
  },
  // Yerel süreç: sıra doküman sahibine geçti, doküman yayımlandı, okuyucu hata bildirdi.
  document_turn: {
    label: L('Dokümanımda sıra bana geldi', 'It is my turn on my document'),
    inApp: true,
    email: false,
  },
  document_published: {
    label: L('Yazdığım veya onayladığım doküman yayımlandı', 'A document I wrote or approved was published'),
    inApp: true,
    email: false,
  },
  document_error_reported: {
    label: L('Dokümanımda hata bildirildi', 'An error was reported in my document'),
    mandatory: true,
    inApp: true,
    email: false,
  },
  document_owner_assigned: {
    label: L('Bir dokümanın sahibi oldum', 'I became the owner of a document'),
    inApp: true,
    email: false,
  },
  document_appendix_revised: {
    label: L('Dokümanımın eki güncellendi', 'An appendix to my document was revised'),
    inApp: true,
    email: false,
  },
  mention: { label: L('Anıldım', 'Mentioned'), inApp: true, email: true },
  thread_reply: { label: L('Katıldığım tartışmaya yanıt', 'Reply in my thread'), inApp: true, email: false },
  thread_resolved: { label: L('Tartışma çözüldü', 'Thread resolved'), inApp: true, email: false },
  finding_raised: { label: L('Öğeme bulgu açıldı', 'Finding raised on my item'), inApp: true, email: true },
  finding_dispositioned: { label: L('Bulgum karara bağlandı', 'My finding dispositioned'), inApp: true, email: true },
  finding_reopened: { label: L('Bulguya itiraz edildi', 'Finding reopened'), inApp: true, email: true },
  proposal_created: { label: L('Öğeme değişiklik önerisi', 'Change proposal on my item'), inApp: true, email: false },
  proposal_accepted: { label: L('Önerim kabul edildi', 'My proposal accepted'), inApp: true, email: false },
  proposal_rejected: { label: L('Önerim reddedildi', 'My proposal rejected'), inApp: true, email: true },
  proposal_superseded: { label: L('Önerim geçersizleşti', 'My proposal superseded'), inApp: true, email: false },
  campaign_opened: { label: L('Gözden geçirmeye davet', 'Review opened for me'), inApp: true, email: true },
  campaign_due_soon: { label: L('Gözden geçirme süresi yaklaşıyor', 'Review due soon'), inApp: true, email: true },
  campaign_overdue: { label: L('Gözden geçirme süresi geçti', 'Review overdue'), inApp: true, email: true },
  campaign_closed: { label: L('Gözden geçirme kapandı', 'Review closed'), inApp: true, email: false },
  campaign_cancelled: { label: L('Gözden geçirme iptal edildi', 'Review cancelled'), inApp: true, email: false },
  campaign_scope_changed: {
    label: L('Gözden geçirme kapsamı değişti', 'Review scope changed'),
    inApp: true,
    email: false,
  },
  campaign_due_changed: {
    label: L('Gözden geçirme son tarihi değişti', 'Review due date changed'),
    inApp: true,
    email: true,
  },
  finding_escalated: { label: L('Bulgunun önemi yükseldi', 'Finding severity raised'), inApp: true, email: true },
  review_reminder: { label: L('Gözden geçirme hatırlatması', 'Review reminder'), inApp: true, email: true },
  // Asama 6: acik kampanyadan cikarilma
  review_reviewer_removed: {
    label: L('Gözden geçirmeden çıkarıldım', 'Removed from a review'),
    inApp: true,
    email: false,
  },
  approval_requested: { label: L('Onay istendi', 'Approval requested'), inApp: true, email: true },
  local_document_task: {
    label: L(
      'Doküman gözden geçirme, kontrol, onay veya yayımlama görevi',
      'Document review, check, approval or publication task',
    ),
    inApp: true,
    email: false,
  },
  // Tur 3 (18): madde basi oy yolu kapali (onay belge turuyla); bu olay artik uretilmez. Eski bildirimler
  // okunabilir kalsin diye katalogda durur; tercih listesinde gosterilmez (legacy).
  approval_returned: {
    label: L('Onaya gönderdiğim kayıt geri döndü', 'My approval request was returned'),
    inApp: true,
    email: true,
    legacy: true,
  },
  // L18: onay tamamlandi (talep eden + yazarlar; belge: gonderen + belge sahibi)
  approval_completed: {
    label: L('Onaya gönderdiğim kayıt onaylandı', 'My approval request was approved'),
    inApp: true,
    email: false,
  },
  // L19: belge onayi icin elle hatirlatma ("Bekleyenlere hatirlat")
  approval_reminder: { label: L('Onay hatırlatması', 'Approval reminder'), inApp: true, email: true },
  // B2-3: onayladigim belge yeniden acildi (yeniden onay gerekecek)
  document_reopened: {
    label: L('Onayladığım doküman yeniden açıldı', 'A document I approved was reopened'),
    inApp: true,
    email: true,
  },
  // 07-belge-onayi: onay turu ve bekleyen degisiklik olaylari (hedef: belge sayfasi).
  approval_invalidated: {
    label: L('Onayımdan sonra doküman değişti', 'The document changed after my approval'),
    inApp: true,
    email: true,
  },
  approval_changes_requested: {
    label: L('Dokümanımda düzeltme istendi', 'Changes were requested on my document'),
    inApp: true,
    email: true,
  },
  approval_resubmitted: {
    label: L('Düzeltmeler yapıldı, yeniden bakmanız isteniyor', 'Changes made, please review again'),
    inApp: true,
    email: true,
  },
  approval_withdrawn: {
    label: L('Onay turu geri çekildi', 'An approval round was withdrawn'),
    inApp: true,
    email: false,
  },
  change_rejected: {
    label: L('Dokümandaki değişikliğim reddedildi', 'My change to a document was rejected'),
    inApp: true,
    email: true,
  },
  change_accepted: {
    label: L('Dokümandaki değişikliğim kabul edildi', 'My change to a document was accepted'),
    inApp: true,
    email: false,
  },
  // D3: bagli oge degisti, bag supheli oldu (oge sahibi / sorumlusu + izleyenler)
  link_suspect: {
    label: L('Öğemin bağlantısı şüpheli oldu', 'A link of my item became suspect'),
    inApp: true,
    email: false,
  },
  edit_lock_broken: { label: L('Düzenleme kilidim kaldırıldı', 'My edit lock was broken'), inApp: true, email: true },
  // 5a (IP-5.3): baseline imzasi
  baseline_signature_requested: {
    label: L('Baseline imzam istendi', 'Baseline signature requested'),
    inApp: true,
    email: true,
  },
  baseline_signed: { label: L('Baseline imzalandı', 'Baseline fully signed'), inApp: true, email: false },
  // Faz 3 (IP-3.5): degisiklik talebi
  change_request_submitted: {
    label: L('Değişiklik talebi analiz bekliyor', 'Change request submitted'),
    inApp: true,
    email: true,
  },
  change_request_returned: {
    label: L('Değişiklik talebim geri gönderildi', 'My change request was returned'),
    inApp: true,
    email: true,
  },
  change_request_decided: {
    label: L('Değişiklik talebi karara bağlandı', 'Change request decided'),
    inApp: true,
    email: true,
  },
  change_request_assigned: {
    label: L('Değişiklik talebi bana atandı', 'Change request assigned to me'),
    inApp: true,
    email: true,
  },
  change_request_implemented: {
    label: L('Değişiklik talebi uygulandı', 'Change request implemented'),
    inApp: true,
    email: false,
  },
  // 5b (IP-5.1): yasam dongusu
  workflow_transition: {
    label: L('Öğemin yaşam döngüsü durumu değişti', 'Lifecycle state of my item changed'),
    inApp: true,
    email: false,
  },
  // Adim 10 (IP-4.5, IP-8.3): kusur kaydi ve zamanlanmis rapor
  defect_assigned: { label: L('Kusur kaydı bana atandı', 'Defect assigned to me'), inApp: true, email: true },
  defect_updated: { label: L('Açtığım kusur kaydı güncellendi', 'My defect was updated'), inApp: true, email: false },
  report_ready: { label: L('Zamanlanmış rapor hazır', 'Scheduled report ready'), inApp: true, email: true },
  // Gereksinim veya test birine atanınca (assignees.js). Toplu atama kişi başına tek satırdır.
  item_assigned: { label: L('Bana madde atandı', 'An item was assigned to me'), inApp: true, email: true },
  audit_package_ready: { label: L('Denetim paketi hazır', 'Audit package ready'), inApp: true, email: true },
  // Adim 10 (IP-9.7): tehlike / risk
  hazard_assigned: { label: L('Tehlike kaydının sahibi oldum', 'Hazard assigned to me'), inApp: true, email: true },
  hazard_acceptance_requested: {
    label: L('Kalıntı risk kabulüm bekleniyor', 'Residual risk acceptance requested'),
    inApp: true,
    email: true,
  },
  hazard_accepted: {
    label: L('Tehlikemin kalıntı riski kabul edildi', 'Residual risk of my hazard accepted'),
    inApp: true,
    email: false,
  },
  watched_item_changed: { label: L('İzlediğim öğe değişti', 'Watched item changed'), inApp: true, email: false },
  watched_item_discussion: {
    label: L('İzlediğim öğede tartışma', 'Discussion on watched item'),
    inApp: true,
    email: false,
  },
};
export const NOTIFICATION_TYPES = Object.keys(NOTIFICATION_EVENTS);
export const WATCH_ENTITY_TYPES = ['requirement', 'testcase', 'document', 'documentNode', 'campaign'];
const REDACTED_TITLE = 'Erişiminiz olmayan bir kayıtta etkinlik var';

export function batchWindowMs(env = process.env) {
  const m = Number(env.NOTIFICATION_BATCH_MINUTES);
  return (Number.isFinite(m) && m >= 0 && m <= 24 * 60 ? m : 10) * 60 * 1000;
}

const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

/** Derin bagin uygulama ici URL'si (APP_BASE_URL verilmisse mutlak). */
export function deepLinkUrl(target, env = process.env) {
  const base = String(env.APP_BASE_URL || '').replace(/\/+$/, '');
  if (!target?.projectId) return `${base}/`;
  const q = new URLSearchParams();
  for (const k of [
    'entityType',
    'entityId',
    'documentId',
    'nodeId',
    'threadId',
    'campaignId',
    'findingId',
    'proposalId',
    'baselineId',
    'changeRequestId',
    'hazardId',
    'packageId',
  ]) {
    if (target[k]) q.set(k, target[k]);
  }
  if (target.entityId && ['requirement', 'testcase'].includes(target.entityType)) q.set('item', target.entityId);
  const qs = q.toString();
  const page = target.page === 'auditPackage' ? 'audit-packages' : target.page || 'inbox';
  return `${base}/p/${encodeURIComponent(target.projectId)}/${encodeURIComponent(page)}${qs ? `?${qs}` : ''}`;
}

function mailFor({ subject, line, url }) {
  const footer =
    'Bu ileti GITSIS tarafından otomatik gönderilmiştir. Bildirim tercihlerinizi uygulamadan değiştirebilirsiniz.';
  return {
    subject: `[GITSIS] ${subject}`.slice(0, 250),
    text: `${line}\n\nAyrıntı: ${url}\n\n--\n${footer}\n`,
    html: `<p>${esc(line)}</p><p><a href="${esc(url)}">Uygulamada aç</a></p><hr><p style="color:#666;font-size:12px">${esc(footer)}</p>`,
  };
}

/**
 * Bildirim yazar (cagiranin transaction'inda).
 * @param {object} tx
 * @param {{ projectId:string, type:string, recipients:string[], actorId?:string|null, actorName?:string|null,
 *   item?: {entityType, entityId, code, clearanceLevel, component}|null, clearanceLevel?: number,
 *   title:string, body?:string, mailLine:string, target:object, groupKey?:string, allowSelf?:boolean }} ev
 * @returns {Promise<{ created:number, batched:number, redacted:number, mails:number, recipients:string[] }>}
 */
// Other authors' comments use the same owner preference for new threads and replies.
export async function notifyDocumentOwner(
  tx,
  { projectId, document, nodeId, threadId, comment, author, item, isReply = Boolean(comment.parentId) },
) {
  if (!document?.ownerId || document.ownerId === author.id) return null;
  const subject = threadId && item?.code ? item.code : nodeId ? 'Madde' : 'Doküman';
  const title = `${document.code} · ${subject} · ${author.name} ${isReply ? 'yanıt verdi' : 'yorum yaptı'}`;
  await notify(tx, {
    projectId,
    type: 'document_owner_comment',
    recipients: [document.ownerId],
    actorId: author.id,
    actorName: author.name,
    item: {
      ...item,
      clearanceLevel: Math.max(document.clearanceLevel || 1, item?.clearanceLevel || 1, comment.clearanceLevel || 1),
    },
    title,
    body: comment.body.slice(0, 300),
    mailLine: title,
    target: {
      page: 'document',
      projectId,
      documentId: document.id,
      nodeId,
      threadId,
      commentId: comment.id,
      commentKind: isReply ? 'reply' : 'comment',
    },
  });
  return document.ownerId;
}

export async function notify(tx, ev) {
  if (!NOTIFICATION_EVENTS[ev.type]) throw new Error(`Bilinmeyen bildirim tipi: ${ev.type}`);
  const ids = [...new Set((ev.recipients || []).filter(Boolean))].filter((id) => ev.allowSelf || id !== ev.actorId);
  const out = { created: 0, batched: 0, redacted: 0, mails: 0, recipients: [] };
  if (!ids.length) return out;
  const members = await projectMembers(tx, ev.projectId, ids);
  const prefs = await tx.notificationPreference.findMany({ where: { userId: { in: ids }, eventType: ev.type } });
  const prefOf = new Map(prefs.map((p) => [p.userId, p]));
  const def = NOTIFICATION_EVENTS[ev.type];
  const label = ev.item?.clearanceLevel ?? ev.clearanceLevel ?? 1;
  const visibility = ev.item ?? { clearanceLevel: label, component: null };
  let publicationId = ev.publicationId ?? null;
  const parent = ev.target?.proposalId ?? ev.target?.changeRequestId;
  if (!publicationId && parent) {
    const [binding] =
      await tx.$queryRaw`SELECT "publicationId" FROM "WhatIfPublishedArtifact" WHERE "projectId"=${ev.projectId} AND ("proposalId"=${parent} OR "changeRequestId"=${parent})`;
    publicationId = binding?.publicationId ?? null;
  }
  const scopedGroup = publicationId && ev.groupKey ? `${ev.groupKey}:${publicationId}` : ev.groupKey;
  const since = new Date(Date.now() - batchWindowMs());
  const existing = scopedGroup
    ? await tx.notification.findMany({
        where: { userId: { in: ids }, groupKey: scopedGroup, readAt: null, updatedAt: { gte: since } },
        select: { id: true, userId: true, count: true },
      })
    : [];
  const openByUser = new Map(existing.map((n) => [n.userId, n]));
  const readers = publicationId ? await recipientAccess(tx, publicationId, ids) : null;
  const mailOn = await (publicationId ? createSmtpSettingsService(tx) : smtpSettings).enabled();
  const creates = [];
  const mails = [];
  for (const userId of ids) {
    const m = members.get(userId);
    if (!m || (readers && !readers.has(userId))) continue; // proje uyesi degil / pasif / admin: bildirim yok
    const pref = prefOf.get(userId);
    const inApp = def.mandatory || (pref ? pref.inApp : def.inApp);
    const email = !def.mandatory && (pref ? pref.email : def.email);
    const visible = memberCanSee(m, visibility);
    if (publicationId && !visible) continue;
    // Icerigi yazilmayan satirin grup anahtari da oge kimligi tasimaz.
    const groupKey = scopedGroup ? (visible ? scopedGroup : `redacted:${ev.type}:${ev.projectId}`) : null;
    const data = visible
      ? {
          title: String(ev.title).slice(0, 300),
          body: String(ev.body || '').slice(0, 1000),
          target: ev.target || {},
          clearanceLevel: label,
          redacted: false,
        }
      : {
          title: REDACTED_TITLE,
          body: '',
          target: { page: 'inbox', projectId: ev.projectId },
          clearanceLevel: 1,
          redacted: true,
        };
    if (!visible) out.redacted += 1;
    out.recipients.push(userId);
    let isNew = true;
    if (inApp) {
      const open = visible ? openByUser.get(userId) : null;
      if (open) {
        isNew = false;
        out.batched += 1;
        await tx.notification.updateMany({
          where: { id: open.id },
          data: { ...data, count: { increment: 1 }, actorId: ev.actorId ?? null, actorName: ev.actorName ?? null },
        });
      } else {
        creates.push({
          ...(publicationId && visible ? { id: publicationUUID() } : {}),
          userId,
          projectId: ev.projectId,
          type: ev.type,
          actorId: ev.actorId ?? null,
          actorName: ev.actorName ?? null,
          groupKey,
          ...data,
        });
      }
    }
    if (mailOn && email && isNew && m.email && isValidAddress(m.email)) {
      const url = deepLinkUrl(publicationId ? {} : data.target);
      const mail =
        visible && !publicationId
          ? mailFor({ subject: ev.mailLine, line: ev.mailLine, url })
          : mailFor({ subject: 'Yeni bildirim', line: 'Projenizde size ait yeni bir bildirim var.', url });
      mails.push({
        ...(publicationId ? { id: publicationUUID() } : {}),
        userId,
        toAddress: m.email,
        subject: mail.subject,
        textBody: mail.text,
        htmlBody: mail.html,
      });
    }
  }
  if (creates.length) {
    await tx.notification.createMany({ data: creates });
    out.created = creates.length;
  }
  if (mails.length) {
    await tx.outboundMail.createMany({ data: mails });
    if (publicationId)
      for (const mail of mails) await bindPublished(tx, ev.projectId, publicationId, 'mailId', mail.id);
    out.mails = mails.length;
  }
  return out;
}

/** Bir ogeyi (ve icinde bulundugu belgeyi) izleyenler. */
export async function watchersOf(tx, pid, item) {
  const targets = [{ entityType: item.entityType, entityId: item.entityId }];
  let documentId = item.documentId || null;
  if (!documentId && ['requirement', 'testcase'].includes(item.entityType)) {
    const node = await tx.documentNode.findFirst({
      where: item.entityType === 'requirement' ? { requirementId: item.entityId } : { testCaseId: item.entityId },
      select: { documentId: true },
    });
    documentId = node?.documentId || null;
  }
  if (documentId) targets.push({ entityType: 'document', entityId: documentId });
  const rows = await tx.watch.findMany({
    where: { projectId: pid, OR: targets },
    select: { userId: true },
  });
  return [...new Set(rows.map((r) => r.userId))];
}

// ---------------------------------------------------------------------------
//  Yollar
// ---------------------------------------------------------------------------
function notificationView(n) {
  return {
    id: n.id,
    projectId: n.projectId,
    type: n.type,
    title: n.title,
    body: n.body,
    target: n.target || {},
    actorId: n.actorId,
    actorName: n.actorName,
    count: n.count,
    redacted: n.redacted,
    read: Boolean(n.readAt),
    readAt: n.readAt,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
  };
}

// Talepte sıranın kimde olduğunu söyleyen bildirimler. Talep ilerleyince cümleleri eskir.
const REQUEST_TURN_TYPES = [
  'change_request_submitted',
  'change_request_returned',
  'change_request_assigned',
  'change_request_implemented',
];

/**
 * Bu bildirimlerin talebinin bugünkü durumu (bildirim kimliği -> durum). Bildirim kaydı değişmez, durum
 * okunurken eklenir. Projeyi artık okuyamayan kişi ile talebi göremeyen kişi aynı yanıtı alır: null.
 */
async function requestStatuses(userId, rows) {
  const out = new Map();
  const wanted = rows.filter((n) => !n.redacted && REQUEST_TURN_TYPES.includes(n.type));
  for (const pid of new Set(wanted.map((n) => n.projectId))) {
    const own = wanted.filter((n) => n.projectId === pid);
    const requestOf = (n) => String(n.target?.changeRequestId ?? '');
    const member = (await projectMembers(prisma, pid, [userId])).get(userId);
    // Gizlilik derecesi, yayın sınırı ve silinmiş kayıt süzgeci bu sorguda kendiliğinden uygulanır.
    const requests = memberCanSee(member, { clearanceLevel: 1, component: null })
      ? await prisma.changeRequest.findMany({
          where: { projectId: pid, id: { in: own.map(requestOf) } },
          select: { id: true, status: true },
        })
      : [];
    const statusOf = new Map(requests.map((cr) => [cr.id, cr.status]));
    for (const n of own) out.set(n.id, statusOf.get(requestOf(n)) ?? null);
  }
  return out;
}

/** /api/me altinda: bildirimler + tercihler. */
export function meNotificationRouter({ emailChangeLimiter = null } = {}) {
  const r = express.Router();
  r.get(
    '/notifications',
    wrap(async (req, res) => {
      const userId = req.auth.userId;
      const { limit, cursor } = pageArgs(req.query, { def: 50, max: 200 });
      const where = { userId };
      if (req.query.unread === '1' || req.query.unread === 'true') where.readAt = null;
      if (typeof req.query.projectId === 'string' && req.query.projectId) where.projectId = req.query.projectId;
      if (typeof req.query.type === 'string' && NOTIFICATION_EVENTS[req.query.type]) where.type = req.query.type;
      const kw = keysetDesc(cursor, 'updatedAt');
      const rows = await prisma.notification.findMany({
        where: kw ? { ...where, AND: kw } : where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      const more = rows.length > limit;
      if (more) rows.length = limit;
      const unreadCount = await prisma.notification.count({ where: { userId, readAt: null } });
      const statuses = await requestStatuses(userId, rows);
      res.json({
        data: rows.map((n) => ({
          ...notificationView(n),
          ...(statuses.has(n.id) && { requestStatus: statuses.get(n.id) }),
          // Geri gönderme gerekçesini yönetici yazdı. Talebi artık göremeyen kişiye gitmez.
          ...(n.type === 'change_request_returned' && statuses.get(n.id) === null && { body: '' }),
        })),
        nextCursor: more ? encodeCursor(rows[rows.length - 1].updatedAt, rows[rows.length - 1].id) : null,
        unreadCount,
      });
    }),
  );
  r.get(
    '/notifications/unread-count',
    wrap(async (req, res) => {
      const where = { userId: req.auth.userId, readAt: null };
      const [total, byProject] = await Promise.all([
        prisma.notification.count({ where }),
        prisma.notification.groupBy({ by: ['projectId'], where, _count: { _all: true } }),
      ]);
      res.json({
        unreadCount: total,
        byProject: byProject.map((g) => ({ projectId: g.projectId, count: g._count._all })),
      });
    }),
  );
  r.post(
    '/notifications/read',
    wrap(async (req, res) => {
      const b = req.body || {};
      const where = { userId: req.auth.userId, readAt: null };
      if (Array.isArray(b.ids)) {
        if (b.ids.length > 500 || !b.ids.every((x) => typeof x === 'string'))
          throw bad('ids alanı geçersiz.', 400, 'INVALID_FIELD');
        where.id = { in: b.ids };
      } else if (b.all !== true) throw bad('ids veya all:true alanı zorunludur.', 400, 'INVALID_FIELD');
      if (typeof b.projectId === 'string') where.projectId = b.projectId;
      const r2 = await prisma.notification.updateMany({ where, data: { readAt: new Date() } });
      res.json({ updated: r2.count });
    }),
  );
  for (const [path, value] of [
    ['read', () => new Date()],
    ['unread', () => null],
  ]) {
    r.post(
      `/notifications/:id/${path}`,
      wrap(async (req, res) => {
        const r2 = await prisma.notification.updateMany({
          where: { id: req.params.id, userId: req.auth.userId },
          data: { readAt: value() },
        });
        if (!r2.count) throw bad('Bildirim bulunamadı.', 404, 'NOT_FOUND');
        res.json({ ok: true });
      }),
    );
  }
  r.get(
    '/notification-preferences',
    wrap(async (req, res) => {
      const userId = req.auth.userId;
      const [user, rows] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
        prisma.notificationPreference.findMany({ where: { userId } }),
      ]);
      const by = new Map(rows.map((p) => [p.eventType, p]));
      res.json({
        email: user?.email || null,
        emailChannelAvailable: await smtpSettings.enabled(),
        events: NOTIFICATION_TYPES.filter(
          (type) => !NOTIFICATION_EVENTS[type].legacy && !NOTIFICATION_EVENTS[type].mandatory,
        ).map((type) => {
          const d = NOTIFICATION_EVENTS[type];
          const p = by.get(type);
          return {
            type,
            label: d.label,
            inApp: p ? p.inApp : d.inApp,
            email: p ? p.email : d.email,
            defaultInApp: d.inApp,
            defaultEmail: d.email,
          };
        }),
      });
    }),
  );
  // Tur 2 (A2-1): e-posta degisimi (yerel hesap) mevcut parola ister; hatali parola
  // denemeleri /api/auth/change-password ile AYNI kullanici basina sinira sayilir.
  const emailChangeGate = (req, res, next) =>
    req.body?.email !== undefined && emailChangeLimiter ? emailChangeLimiter(req, res, next) : next();
  r.put(
    '/notification-preferences',
    emailChangeGate,
    wrap(async (req, res) => {
      const userId = req.auth.userId;
      const b = req.body || {};
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { authProvider: true, email: true, passwordHash: true },
      });
      if (b.email !== undefined) {
        if (b.email !== null && b.email !== '' && !isValidAddress(String(b.email)))
          throw bad('E-posta adresi geçersiz.', 400, 'INVALID_EMAIL');
        // Sifirlama baglantisi bu adrese gider: calinmis oturum adresi parolasiz degistiremez.
        const nextEmail = b.email ? String(b.email).trim() : null;
        if (user && user.authProvider === 'local' && nextEmail !== (user.email ?? null)) {
          const currentPassword = b.currentPassword;
          if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 1024)
            throw bad('E-posta adresini değiştirmek için mevcut parolanızı girin.', 400, 'CURRENT_PASSWORD_REQUIRED');
          if (!(await verifyPassword(currentPassword, user.passwordHash)).ok) {
            await prisma.systemAuditLog
              .create({
                data: { userId, action: 'password.change_failed', metadata: { ip: req.ip, context: 'email_change' } },
              })
              .catch(() => {});
            throw bad('Mevcut parola yanlış.', 400, 'CURRENT_PASSWORD_INVALID');
          }
        }
      }
      const events = b.events === undefined ? [] : b.events;
      if (!Array.isArray(events) || events.length > NOTIFICATION_TYPES.length * 2)
        throw bad('events alanı bir dizi olmalıdır.', 400, 'INVALID_FIELD');
      for (const e of events) {
        if (!e || !NOTIFICATION_EVENTS[e.type]) throw bad('Bilinmeyen olay tipi.', 400, 'INVALID_EVENT_TYPE');
        if (NOTIFICATION_EVENTS[e.type].mandatory)
          throw bad('Doküman sahibi bildirimleri her zaman açıktır.', 400, 'MANDATORY_EVENT');
        for (const k of ['inApp', 'email'])
          if (e[k] !== undefined && typeof e[k] !== 'boolean')
            throw bad(`${k} değeri true veya false olmalıdır.`, 400, 'INVALID_FIELD');
      }
      await prisma.$transaction(async (tx) => {
        if (b.email !== undefined && user)
          await tx.user.update({ where: { id: userId }, data: { email: b.email ? String(b.email).trim() : null } });
        for (const e of events) {
          const d = NOTIFICATION_EVENTS[e.type];
          await tx.notificationPreference.upsert({
            where: { userId_eventType: { userId, eventType: e.type } },
            create: { userId, eventType: e.type, inApp: e.inApp ?? d.inApp, email: e.email ?? d.email },
            update: {
              ...(e.inApp !== undefined ? { inApp: e.inApp } : {}),
              ...(e.email !== undefined ? { email: e.email } : {}),
            },
          });
        }
      });
      const rows = await prisma.notificationPreference.findMany({ where: { userId } });
      res.json({
        ok: true,
        updated: events.length,
        preferences: rows.map((p) => ({ type: p.eventType, inApp: p.inApp, email: p.email })),
      });
    }),
  );
  return r;
}

// --- Izleme (/api/projects/:pid altinda) ---------------------------------------
async function resolveWatchTarget(req, entityType, entityId) {
  const pid = req.params.pid;
  if (!WATCH_ENTITY_TYPES.includes(entityType))
    throw bad(
      `entityType değeri şunlardan biri olmalıdır: ${WATCH_ENTITY_TYPES.join(' | ')}.`,
      400,
      'INVALID_ENTITY_TYPE',
    );
  if (typeof entityId !== 'string' || !entityId) throw bad('entityId alanı zorunludur.', 400, 'INVALID_ID');
  if (entityType === 'document') {
    const d = await prisma.document.findFirst({
      where: { id: entityId, projectId: pid },
      select: { id: true, code: true },
    });
    if (!d) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
    return { label: d.code };
  }
  if (entityType === 'campaign') {
    const c = await prisma.reviewCampaign.findFirst({
      where: { id: entityId, projectId: pid },
      select: { id: true, seq: true },
    });
    if (!c) throw bad('Kampanya bulunamadı.', 404, 'CAMPAIGN_NOT_FOUND');
    return { label: `GG-${c.seq}` };
  }
  const item = await loadItem(prisma, pid, entityType, entityId);
  await assertItemReadable(req, item);
  return { label: item.code };
}

export function watchRouter() {
  const r = express.Router({ mergeParams: true });
  r.get(
    '/watches',
    wrap(async (req, res) => {
      const where = { projectId: req.params.pid, userId: req.auth.userId };
      if (typeof req.query.entityType === 'string') where.entityType = req.query.entityType;
      if (typeof req.query.entityId === 'string') where.entityId = req.query.entityId;
      const rows = await prisma.watch.findMany({ where, orderBy: { createdAt: 'desc' }, take: 1000 });
      res.json({
        data: rows.map((w) => ({ id: w.id, entityType: w.entityType, entityId: w.entityId, createdAt: w.createdAt })),
      });
    }),
  );
  r.post(
    '/watches',
    wrap(async (req, res) => {
      const { entityType, entityId } = req.body || {};
      const t = await resolveWatchTarget(req, entityType, entityId);
      const w = await prisma.watch.upsert({
        where: { userId_entityType_entityId: { userId: req.auth.userId, entityType, entityId } },
        create: { userId: req.auth.userId, projectId: req.params.pid, entityType, entityId },
        update: {},
      });
      res.status(201).json({ watching: true, id: w.id, entityType, entityId, label: t.label });
    }),
  );
  r.delete(
    '/watches/:entityType/:entityId',
    wrap(async (req, res) => {
      const r2 = await prisma.watch.deleteMany({
        where: {
          userId: req.auth.userId,
          projectId: req.params.pid,
          entityType: req.params.entityType,
          entityId: req.params.entityId,
        },
      });
      res.json({ watching: false, removed: r2.count });
    }),
  );
  return r;
}
