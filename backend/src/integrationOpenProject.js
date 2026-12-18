// ============================================================================
//  integrationOpenProject.js — Adim 11 (sozlesme 18 §5): OpenProject API v3 baglayicisi
//  (HAL+JSON). Kimlik: API anahtari, Basic `apikey:<anahtar>`. Tum cagrilar
//  integrationHttp.integrationRequest uzerinden (yalniz ucun kokeni, yonlendirme yok,
//  TLS dogrulamasi acik, zaman asimi, boyut siniri).
//
//  Kullanilan uclar:
//    GET  /api/v3/users/me                         baglantiyi sina
//    GET  /api/v3/projects/:id                      proje dogrulama
//    GET  /api/v3/projects/:id/types, /api/v3/statuses   esleme icin
//    GET  /api/v3/work_packages/:id                 bagla (varlik + dis proje dogrulama)
//    GET  /api/v3/work_packages?filters=[id =, status *]&pageSize=N   toplu durum cekme
//    POST /api/v3/projects/:id/work_packages        is paketi olustur
//    GET  /api/v3/projects/:id/work_packages?filters=[subject ~ "[KOD]"]   belirsiz hatadan
//         sonra yeniden denemede GITSIS isaretli is paketini bul (yinelenen olusturma yok)
//    POST /api/v3/work_packages/:id/activities      yorum
// ============================================================================
import { integrationRequest, err } from './integrationHttp.js';

const MESSAGES = {
  INTEGRATION_AUTH: 'Dış sistem kimlik doğrulamasını reddetti (uç kimlik bilgisini kontrol edin).',
  EXTERNAL_NOT_FOUND: 'Dış kayıt bulunamadı.',
  INTEGRATION_REJECTED: 'Dış sistem isteği reddetti.',
  INTEGRATION_CONFLICT: 'Dış kayıt eşzamanlı değiştirildi; yeniden denenecek.',
  INTEGRATION_BUSY: 'Dış sistem meşgul; yeniden denenecek.',
  INTEGRATION_REMOTE_ERROR: 'Dış sistem hata döndü.',
  INTEGRATION_BAD_RESPONSE: 'Dış sistemin yanıtı anlaşılamadı.',
};
const opErr = (code, status, detail) => {
  const e = err(status, code, MESSAGES[code] || code);
  // Dis sistemin ileti metni guvenli biciminde (kisa, satirsiz) yalniz bilgi icin.
  if (detail)
    e.remoteMessage = String(detail)
      .replace(/[\r\n\t]+/g, ' ')
      .slice(0, 200);
  // Kalici hata: yeniden denemenin anlami yok (olu mektup).
  e.permanent = ['EXTERNAL_NOT_FOUND', 'INTEGRATION_REJECTED'].includes(code);
  return e;
};

function mapStatus(res) {
  const s = res.status;
  const msg = res.json?.message;
  if (s === 401 || s === 403) return opErr('INTEGRATION_AUTH', 502, msg);
  if (s === 404) return opErr('EXTERNAL_NOT_FOUND', 404, msg);
  if (s === 400 || s === 422) return opErr('INTEGRATION_REJECTED', 422, msg);
  if (s === 409) return opErr('INTEGRATION_CONFLICT', 409, msg);
  if (s === 429) return opErr('INTEGRATION_BUSY', 503, msg);
  return opErr('INTEGRATION_REMOTE_ERROR', 502, msg);
}

const authHeader = (credential) =>
  credential
    ? { name: 'Authorization', value: `Basic ${Buffer.from(`apikey:${credential}`, 'utf8').toString('base64')}` }
    : null;

async function call(ep, credential, method, path, body) {
  const res = await integrationRequest(ep, { method, path, body, secretHeader: authHeader(credential) });
  if (res.status < 200 || res.status >= 300) throw mapStatus(res);
  if (res.text && res.json === null) throw opErr('INTEGRATION_BAD_RESPONSE', 502);
  return res.json;
}

const idFromHref = (href) => {
  const m = /\/(\d+|[A-Za-z0-9_-]+)$/.exec(String(href || ''));
  return m ? m[1] : '';
};
const str = (v, n = 500) => (typeof v === 'string' ? v.slice(0, n) : '');

/** HAL is paketi -> onbellek alanlari (yalniz bilinen alanlar; ic yapi sizmaz). */
export function workPackageView(ep, wp) {
  if (!wp || typeof wp !== 'object' || wp.id === undefined) throw opErr('INTEGRATION_BAD_RESPONSE', 502);
  const id = String(wp.id).replace(/\D/g, '');
  if (!id) throw opErr('INTEGRATION_BAD_RESPONSE', 502);
  const l = wp._links || {};
  return {
    externalId: id,
    externalUrl: `${String(ep.baseUrl).replace(/\/+$/, '')}/work_packages/${id}`,
    externalTitle: str(wp.subject, 500),
    externalStatus: str(l.status?.title, 120),
    externalType: str(l.type?.title, 120),
    lockVersion: Number.isInteger(wp.lockVersion) ? wp.lockVersion : null,
    externalUpdatedAt: wp.updatedAt && !Number.isNaN(Date.parse(wp.updatedAt)) ? new Date(wp.updatedAt) : null,
  };
}
/** Is paketinin dis projesi (`_links.project.href` son parcasi; yoksa ''). Onbellege yazilmaz. */
export const projectRefOf = (wp) => idFromHref(wp?._links?.project?.href);

const EXT_PROJECT_RE = /^[A-Za-z0-9_-]{1,100}$/;
export const isExternalProjectId = (v) => typeof v === 'string' && EXT_PROJECT_RE.test(v);
export const isWorkPackageId = (v) => typeof v === 'string' && /^\d{1,12}$/.test(v);

export const openProjectAdapter = {
  kind: 'openproject',
  async test(ep, credential) {
    const me = await call(ep, credential, 'GET', '/api/v3/users/me');
    return { ok: true, kind: 'openproject', user: str(me?.name, 200) || str(me?.login, 200) || null };
  },
  /** Proje + tipler + durumlar (baglama sinamasi / esleme ekrani). */
  async describeProject(ep, credential, externalProjectId) {
    if (!isExternalProjectId(externalProjectId)) throw err(400, 'INTEGRATION_CONFIG', 'Dış proje kimliği geçersiz.');
    const p = await call(ep, credential, 'GET', `/api/v3/projects/${encodeURIComponent(externalProjectId)}`);
    const types = await call(ep, credential, 'GET', `/api/v3/projects/${encodeURIComponent(externalProjectId)}/types`);
    const statuses = await call(ep, credential, 'GET', '/api/v3/statuses');
    const priorities = await call(ep, credential, 'GET', '/api/v3/priorities');
    const els = (x) => (Array.isArray(x?._embedded?.elements) ? x._embedded.elements : []);
    return {
      ok: true,
      project: { id: String(p?.id ?? ''), identifier: str(p?.identifier, 100), name: str(p?.name, 200) },
      types: els(types).map((t) => ({ id: String(t.id), name: str(t.name, 120) })),
      statuses: els(statuses).map((s) => ({ id: String(s.id), name: str(s.name, 120), isClosed: s.isClosed === true })),
      priorities: els(priorities).map((p) => ({
        id: String(p.id),
        name: str(p.name, 120),
        isDefault: p.isDefault === true,
      })),
    };
  },
  async getWorkPackage(ep, credential, id) {
    if (!isWorkPackageId(id)) throw err(400, 'INTEGRATION_CONFIG', 'İş paketi kimliği sayı olmalı.');
    const wp = await call(ep, credential, 'GET', `/api/v3/work_packages/${id}`);
    return { ...workPackageView(ep, wp), projectRef: projectRefOf(wp) };
  },
  /**
   * Baglamanin dis projesini (kimlik ya da tanimlayici) is paketinin `_links.project` kimligiyle
   * karsilastirmak icin kabul edilen degerler: { verilen, sayisal kimlik, tanimlayici }.
   * Dogrudan eslesmede dis cagri yok; degilse tek GET /projects/:id.
   */
  async projectRefs(ep, credential, externalProjectId) {
    if (!isExternalProjectId(externalProjectId)) throw err(400, 'INTEGRATION_CONFIG', 'Dış proje kimliği geçersiz.');
    const p = await call(ep, credential, 'GET', `/api/v3/projects/${encodeURIComponent(externalProjectId)}`);
    return new Set([externalProjectId, String(p?.id ?? ''), str(p?.identifier, 100)].filter(Boolean));
  },
  /**
   * Belirsiz hatadan sonra yinelenen olusturmayi onlemek icin: dis projede GITSIS isaretini
   * (baslikta `[KOD]`, aciklamada isaret satiri) tasiyan is paketi. Yoksa null.
   */
  async findByMarker(ep, credential, externalProjectId, { code, markers = [] }) {
    if (!isExternalProjectId(externalProjectId)) throw err(400, 'INTEGRATION_CONFIG', 'Dış proje kimliği geçersiz.');
    const filters = JSON.stringify([
      { subject: { operator: '~', values: [`[${code}]`] } },
      { status: { operator: '*', values: [] } },
    ]);
    const q = `?filters=${encodeURIComponent(filters)}&pageSize=20`;
    const out = await call(
      ep,
      credential,
      'GET',
      `/api/v3/projects/${encodeURIComponent(externalProjectId)}/work_packages${q}`,
    );
    const els = Array.isArray(out?._embedded?.elements) ? out._embedded.elements : null;
    if (!els) throw opErr('INTEGRATION_BAD_RESPONSE', 502);
    const hit = els
      .filter(
        (wp) =>
          typeof wp?.subject === 'string' &&
          wp.subject.startsWith(`[${code}]`) &&
          markers.every((m) => String(wp?.description?.raw || '').includes(m)),
      )
      .sort((a, b) => Number(a.id) - Number(b.id))[0];
    return hit ? workPackageView(ep, hit) : null;
  },
  /** Toplu: en fazla 100 kimlik tek cagrida (N+1 yok). Bulunamayanlar listede olmaz. */
  async findWorkPackages(ep, credential, ids) {
    const clean = [...new Set(ids.filter(isWorkPackageId))].slice(0, 100);
    if (!clean.length) return [];
    const filters = JSON.stringify([
      { id: { operator: '=', values: clean } },
      { status: { operator: '*', values: [] } },
    ]);
    const q = `?filters=${encodeURIComponent(filters)}&pageSize=${clean.length}`;
    const out = await call(ep, credential, 'GET', `/api/v3/work_packages${q}`);
    const els = Array.isArray(out?._embedded?.elements) ? out._embedded.elements : null;
    if (!els) throw opErr('INTEGRATION_BAD_RESPONSE', 502);
    return els.map((wp) => ({ ...workPackageView(ep, wp), projectRef: projectRefOf(wp) }));
  },
  async createWorkPackage(ep, credential, externalProjectId, { subject, description, typeId, priorityId }) {
    if (!isExternalProjectId(externalProjectId)) throw err(400, 'INTEGRATION_CONFIG', 'Dış proje kimliği geçersiz.');
    const links = {};
    if (typeId) links.type = { href: `/api/v3/types/${encodeURIComponent(typeId)}` };
    if (priorityId) links.priority = { href: `/api/v3/priorities/${encodeURIComponent(priorityId)}` };
    const body = {
      subject: String(subject || '').slice(0, 255) || 'GITSIS',
      description: { format: 'markdown', raw: String(description || '') },
      ...(Object.keys(links).length ? { _links: links } : {}),
    };
    return workPackageView(
      ep,
      await call(
        ep,
        credential,
        'POST',
        `/api/v3/projects/${encodeURIComponent(externalProjectId)}/work_packages`,
        body,
      ),
    );
  },
  async addComment(ep, credential, id, text) {
    if (!isWorkPackageId(id)) throw err(400, 'INTEGRATION_CONFIG', 'İş paketi kimliği sayı olmalı.');
    await call(ep, credential, 'POST', `/api/v3/work_packages/${id}/activities`, {
      comment: { raw: String(text || '').slice(0, 20000) },
    });
    return { ok: true };
  },
  idFromHref,
};

export const INTEGRATION_ADAPTERS = { openproject: openProjectAdapter };
