// Proposed institution bridge. Paths and credentials are server settings, never browser inputs.
import { integrationRequest, integrationsDisabled, parseBaseUrl } from './integrationHttp.js';

export function cmsAscii(value) {
  return typeof value === 'string'
    ? value
        .trim()
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
    : '';
}

const truthy = (v) =>
  ['1', 'true', 'yes', 'on'].includes(
    String(v ?? '')
      .trim()
      .toLowerCase(),
  );
export function bridgeProjects(env = process.env) {
  const ids = String(env.CMS_BRIDGE_PROJECT_IDS || '')
    .split(',')
    .map((id) => id.trim());
  return truthy(env.CMS_BRIDGE_ENABLED) && ids.every((id) => /^[A-Za-z0-9_-]{1,80}$/.test(id)) ? [...new Set(ids)] : [];
}
const flexibleNumbers = (id, env) => (id === '' ? bridgeProjects(env).length > 0 : bridgeProjects(env).includes(id));
const CODE_RE = /^[A-Z0-9]{2,20}$/;
// CMS köprüsü: belge numarası biçimi serbest olabilir (PRJ-SYS-DOC-018, PRJ-SYS-SRS, ...). CMS kendi
// biçimini korur; GITSIS yalnız güvenli karakter kümesini denetler. Proje kodu zorunlu değildir
// (başka proje kodlu ya da kodsuz numara da geçerli); kod numarada geçiyorsa CMS'e bilgi olarak gider.
export const NUMBER_RE = /^[A-Z0-9][A-Z0-9._-]{1,98}[A-Z0-9]$/;
export const numberSegments = (number) => String(number || '').split(/[-_.]/);
// Yalnız http://localhost / 127.0.0.1 geliştirme kurulumu için: CMS_ALLOW_HTTP=true.
export const cmsAllowHttp = (env = process.env) =>
  truthy(env.CMS_ALLOW_HTTP) && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(env.CMS_BASE_URL || '');

export function cmsProjectCode(project, env = process.env) {
  try {
    const codes = JSON.parse(env.CMS_PROJECT_CODES || '{}');
    if (typeof codes !== 'object' || !codes || Array.isArray(codes)) return '';
    if (Object.hasOwn(codes, project.id)) {
      const code = cmsAscii(codes[project.id]);
      return (flexibleNumbers(project.id, env) ? CODE_RE : /^[A-Z0-9]{4}$/).test(code) ? code : '';
    }
    // CMS köprüsü: proje kodu 4 karakterle sınırlı değildir (ör. SIS, GENEL, GITSIS2).
    const prefix = cmsAscii(project.codePrefix);
    if (!flexibleNumbers(project.id, env)) return /^(?:EH-)?([A-Z0-9]{4})(?:-|$)/.exec(prefix)?.[1] || '';
    return /^(?:EH-)?([A-Z0-9]{2,20})(?:-|$)/.exec(prefix)?.[1] || '';
  } catch {
    return '';
  }
}

export function cmsConfig(project, env = process.env) {
  const flag = String(env.GITSIS_CMS_ENABLED || 'false')
    .trim()
    .toLowerCase();
  // A misspelt switch must not accidentally allow unverified numbers.
  const enabled = !['0', 'false', 'no', 'off'].includes(flag);
  const projectCode = cmsProjectCode(project, env);
  const maxClearance = /^[1-5]$/.test(env.CMS_MAX_CLEARANCE || '') ? Number(env.CMS_MAX_CLEARANCE) : 0;
  let baseUrl = '';
  try {
    const scheme = cmsAllowHttp(env) ? 'https?' : 'https';
    if (
      new RegExp('^' + scheme + ':\\/\\/[^/?#\\\\\\s]+(?:\\/[a-zA-Z0-9_.~-]+)*\\/?$', 'i').test(env.CMS_BASE_URL || '')
    ) {
      baseUrl = parseBaseUrl(env.CMS_BASE_URL, { allowHttp: cmsAllowHttp(env) }).href;
    }
  } catch {
    /* do not return server addresses or transport errors to clients */
  }
  // Proje kodu artık zorunlu değil: CMS numarayı serbest biçimde denetler.
  const flexible = flexibleNumbers(project.id, env);
  const configured = Boolean(
    ['1', 'true', 'yes', 'on'].includes(flag) &&
    maxClearance &&
    baseUrl &&
    typeof env.CMS_TOKEN === 'string' &&
    /^[!-~]+$/.test(env.CMS_TOKEN) &&
    !integrationsDisabled(env),
  );
  const ready = Boolean((flexible || projectCode) && configured);
  return {
    enabled,
    ready,
    projectCode,
    maxClearance,
    flexible,
    treeReady: truthy(env.CMS_BRIDGE_ENABLED) && configured,
  };
}

export const validNumber = (number, code, flexible = false) =>
  typeof number === 'string' &&
  (flexible ? NUMBER_RE.test(number) : /^EH-[A-Z0-9]{4}-[A-Z0-9]{3}$/.test(number) && number.slice(3, 7) === code);
const offline = () =>
  Object.assign(new Error('CMS yanıtı doğrulanamadı. Tekrar deneyin.'), {
    status: 409,
    code: 'CMS_UNAVAILABLE',
  });
const actions = { check: 'check', request: 'requests', status: 'status' };

export async function cmsExchange(action, input, { env = process.env, transport = integrationRequest } = {}) {
  const { number, projectCode, requestId } = input;
  const flexible = flexibleNumbers(input.projectId, env);
  if (
    !Object.hasOwn(actions, action) ||
    !validNumber(number, projectCode, flexible) ||
    !cmsConfig({ id: input.projectId, codePrefix: projectCode }, env).ready
  )
    throw offline();
  // projectCode yalnız numaranın bir parçasıysa gönderilir; documentCode artık türetilmez.
  const body = !flexible
    ? { number, projectCode, documentCode: number.slice(-3) }
    : { number, ...(projectCode && numberSegments(number).includes(projectCode) ? { projectCode } : {}) };
  const headers = { Accept: 'application/json' };
  if (action === 'check') body.suggest = Boolean(input.suggest);
  else {
    if (!requestId) throw offline();
    body.requestId = requestId;
    if (action === 'request') {
      headers['Idempotency-Key'] = requestId;
      body.requester = { id: input.createdBy, username: input.username };
    }
  }
  let result;
  try {
    result = await transport(
      { baseUrl: env.CMS_BASE_URL, allowHttp: cmsAllowHttp(env), maxResponseBytes: 32768, timeoutMs: 12000 },
      {
        method: 'POST',
        path: '/v1/document-numbers/' + actions[action],
        headers,
        body,
        secretHeader: { name: 'Authorization', value: 'Bearer ' + env.CMS_TOKEN },
      },
    );
  } catch {
    throw offline();
  }
  const data = result?.json;
  if (
    ![200, 201, 202].includes(result?.status) ||
    data?.number !== number ||
    (result.status === 202 && data.status !== 'pending')
  )
    throw offline();
  if (action === 'check') {
    if (!['taken', 'available'].includes(data.status)) throw offline();
    const options = Array.isArray(data.suggestions) ? data.suggestions : [];
    const suggestions = [
      ...new Set(options.filter((s) => s !== number && validNumber(s, projectCode, flexible))),
    ].slice(0, 5);
    return { number, status: data.status, suggestions };
  }
  if (data.requestId !== requestId || !['pending', 'allocated', 'rejected'].includes(data.status)) throw offline();
  const allocated = data.status === 'allocated';
  if (allocated && !(typeof data.allocationId === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(data.allocationId))) {
    throw offline();
  }
  return { status: data.status, allocationId: allocated ? data.allocationId : null };
}
