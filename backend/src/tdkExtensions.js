// Controlled modes only. A plan uses the same source for its two institutional annexes.
import * as plan from './tdk14.js';
import * as architecture from './tdk16.js';
import * as interfaceRequirements from './tdk17.js';
import * as interfaceDesign from './tdk18.js';
import * as requirements from './tdk19.js';
import * as elementDesign from './tdk20.js';
import * as releaseDescription from './tdk24.js';
import * as hardwareDesign from './tdk29.js';
import * as interfaceControl from './tdk31.js';
import * as configuration from './tdk38.js';

export const extensions = Object.freeze({
  tdk14a: plan,
  tdk14b: plan,
  tdk16: architecture,
  tdk17: interfaceRequirements,
  tdk18: interfaceDesign,
  tdk19: requirements,
  tdk20: elementDesign,
  tdk24: releaseDescription,
  tdk29: hardwareDesign,
  tdk31: interfaceControl,
  tdk38: configuration,
});
export const interfaceFormats = new Set(['tdk17', 'tdk18', 'tdk20', 'tdk29', 'tdk31']);
export const extensionMarkers = Object.fromEntries(Object.keys(extensions).map((k) => [k, k + '.ozet']));
export const extensionBlocks = Object.fromEntries(
  [...new Set(Object.values(extensions).flatMap((m) => m.markers))].map((k) => [
    k,
    { kind: 'block', alias: 'quality.' + k, tr: 'TDK · ' + k },
  ]),
);
const dates = [
  { key: 'periodStart', tr: 'Dönem Başlangıcı', en: 'Period Start', type: 'date', max: 10, required: true },
  { key: 'periodEnd', tr: 'Dönem Bitişi', en: 'Period End', type: 'date', max: 10, required: true },
];
export const fieldsByFormat = Object.fromEntries(
  Object.entries(extensions).map(([key, mod]) => [key, [...(key === 'tdk38' ? dates : []), ...mod.fields]]),
);

export function formatsForKinds(hasReq, hasTest) {
  if (hasReq && hasTest) return [];
  if (hasReq) return ['tdk04', 'tdk15', 'tdk17', 'tdk19'];
  if (hasTest) return ['tdk21', 'tdk22', 'tdk14a', 'tdk14b'];
  return ['tdk14a', 'tdk14b', 'tdk16', 'tdk18', 'tdk20', 'tdk24', 'tdk29', 'tdk31', 'tdk38'];
}

export function validPeriod({ periodStart: a, periodEnd: b } = {}) {
  const date = (s) =>
    typeof s === 'string' &&
    /^[1-9]\d{3}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s;
  return date(a) && date(b) && a <= b;
}
