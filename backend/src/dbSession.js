// ============================================================================
//  dbSession.js — every database session the app opens runs in UTC.
//
//  Columns are `timestamp(3)` WITHOUT time zone holding UTC wall time (that is
//  what Prisma writes). Raw SQL is different: Prisma binds a JS Date as
//  timestamptz, and PostgreSQL turns it into a plain timestamp — and evaluates
//  now()/CURRENT_TIMESTAMP and column DEFAULTs — in the SESSION time zone. On a
//  server whose PostgreSQL TimeZone is not UTC every raw comparison/write was
//  shifted by the zone offset. Pinning the session to UTC (libpq startup option
//  `-c TimeZone=UTC`, honoured by Prisma Client and the Prisma CLI alike) makes
//  all raw SQL, trigger now() calls and DB defaults agree with Prisma, whatever
//  the cluster's own setting is.
// ============================================================================

const TZ_OPTION = /(^|\s)-c\s*TimeZone=\S*/gi;
const POSTGRES = new Set(['postgres:', 'postgresql:']);

/** Returns `raw` with `options=-c TimeZone=UTC` merged in (other options kept). */
export function utcSessionUrl(raw) {
  if (!raw) return raw;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  if (!POSTGRES.has(url.protocol)) return raw; // prisma:// (Accelerate) etc. — not a direct session
  const existing = (url.searchParams.get('options') || '').replace(TZ_OPTION, ' ').trim();
  url.searchParams.set('options', `${existing ? `${existing} ` : ''}-c TimeZone=UTC`);
  return url.toString();
}

/** Rewrites env.DATABASE_URL in place (idempotent). Prisma reads it lazily at connect. */
export function pinUtcSession(env = process.env) {
  if (env.DATABASE_URL) env.DATABASE_URL = utcSessionUrl(env.DATABASE_URL);
  return env.DATABASE_URL;
}
