import { DEFAULT_DOCUMENT_VERSION_LABEL } from './chainCommon.js';

// Never rewrite signed snapshots. Map historical single-letter sequences on read.
export function versionNumber(value) {
  const label = String(value ?? '').trim();
  if (/^[A-Z]{1,3}$/.test(label)) {
    const n = [...label].reduce((v, c) => v * 26 + c.charCodeAt(0) - 64, 0);
    return '1.' + (n - 1);
  }
  return label || DEFAULT_DOCUMENT_VERSION_LABEL;
}

// A version is a pair of counters, not a decimal. 1.9 is followed by 1.10.
export function availableVersion(current, used) {
  const reserved = new Set([...used].map(versionNumber));
  const label = versionNumber(current);
  const numeric = /^(\d+)\.(\d+)$/.exec(label);
  const major = numeric?.[1] || '1';
  let minor = BigInt(numeric?.[2] || '0');
  while (reserved.has(major + '.' + minor)) minor++;
  return major + '.' + minor;
}
