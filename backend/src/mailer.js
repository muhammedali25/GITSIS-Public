// ============================================================================
//  mailer.js — Faz 2 (IP-2.3): giden kutusu (OutboundMail) arka plan gondericisi.
//  - Istekleri ASLA bloklamaz: bildirimler kuyruga ayni transaction'da yazilir,
//    gonderim bu donguyle ayri yapilir.
//  - Coklu ornek guvenli: satirlar `FOR UPDATE SKIP LOCKED` ile sahiplenilir;
//    sahiplenme suresi (lockedUntil) dolan 'sending' satirlari yeniden alinir.
//  - Yalniz yapilandirilmis SMTP sunucusuna baglanir (smtp.js). Hata: artan
//    bekleme (1 dk, 5 dk, 15 dk, 1 sa, 3 sa, 6 sa, 12 sa ...); kalici (5xx /
//    gecersiz adres) hata ya da SMTP_MAX_ATTEMPTS (varsayilan 8) asiminda 'dead'.
//  - E-posta kanali kapaliysa (SMTP yok) kuyruga dokunulmaz.
// ============================================================================
import { Prisma } from '@prisma/client';
import { sendMail } from './smtp.js';
import { logger } from './logger.js';

const BACKOFF_MIN = [1, 5, 15, 60, 180, 360, 720, 1440];
export function backoffMs(attempt) {
  return BACKOFF_MIN[Math.min(Math.max(attempt, 1), BACKOFF_MIN.length) - 1] * 60 * 1000;
}
export function maxAttempts(env = process.env) {
  const n = Number(env.SMTP_MAX_ATTEMPTS);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : 8;
}

/**
 * Giden kutusundan bir parti gonderir.
 * @param {object} prisma  HTTP kapsami DISINDA (gizlilik suzgeci yok; mailer yalniz kendi tablosunu okur)
 * @param {{ current: () => Promise<object|null> }} settings smtpSettings servisi
 * @param {{ limit?: number, now?: Date, send?: Function }} opts
 * @returns {Promise<{ sent:number, failed:number, dead:number, skipped?:string }>}
 */
export async function processOutbox(prisma, settings, { limit = 20, now = new Date(), send = sendMail } = {}) {
  const config = await settings.current();
  if (!config) return { sent: 0, failed: 0, dead: 0, skipped: 'disabled' };
  const claimUntil = new Date(now.getTime() + 5 * 60 * 1000);
  // Due by the caller's clock OR the database's: a row stamped a few ms ago by
  // Prisma's (precise) clock must not wait a whole tick because Node's Date on
  // Windows lags by up to one timer tick. An injected `now` can only move time forward.
  const due = Prisma.sql`GREATEST(${now}::timestamptz AT TIME ZONE 'UTC', timezone('UTC', statement_timestamp()))`;
  const rows = await prisma.$queryRaw`
    UPDATE "OutboundMail" SET status = 'sending', "lockedUntil" = ${claimUntil}
    WHERE id IN (
      SELECT m.id FROM "OutboundMail" m
      WHERE ((status = 'pending' AND "nextAttemptAt" <= ${due})
         OR (status = 'sending' AND "lockedUntil" < ${due}))
      AND NOT EXISTS(SELECT 1 FROM "WhatIfPublishedArtifact" b WHERE b."mailId"=m.id AND NOT EXISTS(
        SELECT 1 FROM "WhatIfPublicationReader" r WHERE r."publicationId"=b."publicationId" AND r."userId"=m."userId"))
      ORDER BY "nextAttemptAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED)
    RETURNING id, "toAddress", subject, "textBody", "htmlBody", attempts, "lockedUntil"`;
  const result = { sent: 0, failed: 0, dead: 0 };
  const max = maxAttempts();
  for (const m of rows) {
    // Son durum yalniz SAHIPLENME hala bizdeyse yazilir: kira (5 dk) dolup satir baska bir
    // calisana gectiyse onun sonucu ezilmez (ornegin gonderilmis satir yeniden 'pending' olmaz).
    const fence = { id: m.id, status: 'sending', lockedUntil: m.lockedUntil };
    try {
      await send(config, { to: m.toAddress, subject: m.subject, text: m.textBody, html: m.htmlBody });
      const done = await prisma.outboundMail.updateMany({
        where: fence,
        data: { status: 'sent', sentAt: new Date(), lockedUntil: null, attempts: m.attempts + 1, lastError: null },
      });
      if (!done.count) logger.warn('mail.claim_lost', { id: m.id });
      result.sent += 1;
    } catch (e) {
      const attempts = m.attempts + 1;
      const dead = Boolean(e?.permanent) || attempts >= max;
      const marked = await prisma.outboundMail.updateMany({
        where: fence,
        data: {
          status: dead ? 'dead' : 'pending',
          attempts,
          lockedUntil: null,
          lastError: `${e?.code || 'ERROR'}: ${String(e?.message || e).slice(0, 400)}`,
          nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)),
        },
      });
      if (!marked.count) {
        logger.warn('mail.claim_lost', { id: m.id, code: e?.code });
        continue;
      }
      if (dead) result.dead += 1;
      else result.failed += 1;
      logger.warn('mail.send_failed', { id: m.id, attempts, dead, code: e?.code });
    }
  }
  return result;
}

/**
 * Arka plan dongusu: giden kutusu + (verilirse) periyodik isler (gozden gecirme
 * hatirlaticilari). unref'li zamanlayici; ust uste binen tur atlanir.
 */
export function startBackgroundLoop(prisma, settings, { intervalMs = 60_000, tasks = [] } = {}) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (const task of tasks) {
        try {
          await task();
        } catch (e) {
          logger.error('background.task_failed', { err: e });
        }
      }
      await processOutbox(prisma, settings);
    } catch (e) {
      logger.error('mail.loop_failed', { err: e });
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  setTimeout(tick, 5000).unref();
  return () => clearInterval(timer);
}
