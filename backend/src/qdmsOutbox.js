import { createHash } from 'node:crypto';
import { withAccessScope } from './access.js';
import { projectTxFor } from './chainCommon.js';
import { integrationRequest, integrationsDisabled } from './integrationHttp.js';
import { authorizePilot, pilotGrant } from './qdmsReadApi.js';
import { destinationId, readWorkflow, workflowEnabled } from './qdmsJournal.js';

// Separate, explicit pilot. The old synchronous adapter and the read credential
// cannot be used to turn on delivery. Nothing outside the project lock is sent
// until the local change has committed and access has been rechecked.
function settings() {
  const grant = pilotGrant();
  if (!workflowEnabled(grant)) return null;
  const url = process.env.GITSIS_QDMS_NOTIFY_URL;
  const token = process.env.GITSIS_QDMS_NOTIFY_TOKEN;
  if (
    !url?.startsWith('https://') ||
    !/^[a-zA-Z0-9_-]{43,128}$/.test(token || '') ||
    createHash('sha256').update(token).digest('hex') === grant.sha256
  )
    return null;
  return { grant, url, token, destination: destinationId(grant, url) };
}

export function pilotDestination(pid, level) {
  const s = settings();
  return level === 1 && pid === s?.grant.projectId ? s.destination : null;
}

export async function deliverChange(prisma, docId, send = integrationRequest) {
  const s = settings();
  if (!s || integrationsDisabled()) return false;
  const { grant, destination } = s;
  const { projectId, userId, level } = grant;
  return withAccessScope(
    level,
    async () => {
      const body = await prisma.$transaction(
        async (db) => {
          await db.$executeRaw`SET TRANSACTION READ ONLY`;
          const perms = await authorizePilot(db, {}, grant);
          if (!perms) return null;
          const [row] = await db.$queryRaw`SELECT "localReview"->'delivery' AS cursor FROM "QdmsProcess"
        WHERE "projectId"=${projectId} AND "documentId"=${docId} AND "clearanceLevel"<=${level}`;
          const cursor = row?.cursor;
          if (
            !cursor ||
            cursor.destination !== destination ||
            cursor.next > cursor.last ||
            !Number.isSafeInteger(cursor.next)
          )
            return null;
          const result = await readWorkflow(db, grant, perms, docId, { after: String(cursor.next - 1), limit: '1' });
          const event = result.data?.items[0];
          if (!event || event.sequence !== cursor.next) return null;
          return { projectId, documentId: docId, ...event };
        },
        { isolationLevel: 'RepeatableRead', timeout: 15000 },
      );
      if (!body || settings()?.destination !== destination) return false;
      const response = await send(
        { baseUrl: s.url, timeoutMs: 15000, maxResponseBytes: 4096 },
        {
          method: 'POST',
          path: '/v1/changes',
          headers: { 'Idempotency-Key': body.eventId },
          secretHeader: { name: 'Authorization', value: 'Bearer ' + s.token },
          body,
        },
      );
      if (response.status !== 200 || response.json?.eventId !== body.eventId || response.json?.accepted !== true)
        return false;
      // A re-delivery after an interrupted ACK uses the same ID. Only advance
      // the exact cursor read above; never replace concurrent review state.
      const count = await projectTxFor(
        prisma,
        projectId,
        (tx) => tx.$executeRaw`
      UPDATE "QdmsProcess"
      SET "localReview"=jsonb_set("localReview",'{delivery,next}',to_jsonb(${body.sequence + 1}::integer))
      WHERE "projectId"=${projectId} AND "documentId"=${docId}
        AND "localReview"#>>'{delivery,destination}'=${destination}
        AND "localReview"#>>'{delivery,next}'=${String(body.sequence)}`,
      );
      return count === 1;
    },
    userId,
  );
}

export function startReviewDelivery(prisma) {
  const s = settings();
  if (!s || integrationsDisabled()) return;
  let busy = false;
  let after = '';
  async function tick() {
    if (busy || settings()?.destination !== s.destination || integrationsDisabled()) return;
    busy = true;
    try {
      const rows = await withAccessScope(
        s.grant.level,
        () => prisma.$queryRaw`
        SELECT "documentId" FROM "QdmsProcess" WHERE "projectId"=${s.grant.projectId}
          AND "clearanceLevel"<=${s.grant.level} AND "documentId">${after}
          AND "localReview"#>>'{delivery,destination}'=${s.destination}
          AND "localReview"#>'{delivery,next}' <= "localReview"#>'{delivery,last}'
        ORDER BY "documentId" LIMIT 8`,
        s.grant.userId,
      );
      after = rows.length < 8 ? '' : rows.at(-1).documentId;
      for (const row of rows) {
        try {
          for (let sent = 0; sent < 8; sent++) if (!(await deliverChange(prisma, row.documentId))) break;
        } catch {
          /* No ACK. Keep the cursor and let other documents progress. */
        }
      }
    } catch {
      /* A temporary database outage must not stop the next poll. */
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(tick, 15000);
  timer.unref();
  return () => clearInterval(timer);
}
