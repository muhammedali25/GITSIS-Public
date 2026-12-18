// ============================================================================
//  ruleOps.js — Kural değişikliklerini sunucuya uygular (saf yardımcı + servis çağrısı).
//  Değişiklik: { kind:'patch', ruleId, allowed?, isPrimaryParentRule? } | { kind:'create', linkTypeKey,
//  fromItemType, toItemType, allowed?, isPrimaryParentRule? }. Sıkılaştırma mevcut kayıtları aykırı bırakacaksa
//  sunucu `409 RULE_IN_USE` + `violations` döner; o değişiklikler `blocked` olarak geri verilir ve kullanıcı
//  gerekçeyle `force` ile yeniden uygular (hiçbir kayıt silinmez; aykırılar Tutarlılık'ta listelenir).
// ============================================================================
import * as svc from '../../../services/dataModelService.js'

/**
 * Değişiklikleri sırayla uygular. Dönüş: { version, applied, blocked:[{ change, violations }] }.
 * RULE_IN_USE dışındaki hata, o ana kadar uygulananlar `version`'la birlikte `err.partial` içinde taşınarak fırlatılır.
 */
export async function applyRuleChanges(projectId, changes, { force = false, reason = '' } = {}) {
  let version
  let applied = 0
  const blocked = []
  for (const c of changes) {
    try {
      let res
      if (c.kind === 'create') {
        res = await svc.createRule(projectId, {
          linkTypeKey: c.linkTypeKey,
          fromItemType: c.fromItemType,
          toItemType: c.toItemType,
          allowed: c.allowed !== false,
          isPrimaryParentRule: Boolean(c.isPrimaryParentRule),
        })
      } else {
        // Yerlesik (surum 0) modelde kural satirinin kimligi yoktur: ayni ciftin olusturulmasi modeli profilden
        // somutlastirir ve 409 DUPLICATE_RULE yaniti mevcut kuralin kimligini verir.
        let ruleId = c.ruleId
        if (!ruleId) {
          try {
            const made = await svc.createRule(projectId, {
              linkTypeKey: c.linkTypeKey,
              fromItemType: c.from,
              toItemType: c.to,
            })
            ruleId = made?.rule?.id
            if (made?.version !== undefined) version = made.version
          } catch (e) {
            if (e?.code !== 'DUPLICATE_RULE' || !e.data?.rule?.id) throw e
            ruleId = e.data.rule.id
          }
        }
        const body = {}
        if (c.allowed !== undefined) body.allowed = c.allowed
        if (c.isPrimaryParentRule !== undefined) body.isPrimaryParentRule = c.isPrimaryParentRule
        if (force) {
          body.force = true
          body.reason = reason
        }
        res = await svc.updateRule(projectId, ruleId, body)
      }
      if (res?.version !== undefined) version = res.version
      applied += 1
    } catch (err) {
      if (err?.code === 'RULE_IN_USE') {
        blocked.push({ change: c, violations: err.data?.violations || null })
        continue
      }
      err.partial = { version, applied }
      throw err
    }
  }
  return { version, applied, blocked }
}

/** Birden çok engellenen değişikliğin ihlal toplamı. */
export function totalViolations(blocked) {
  return blocked.reduce(
    (acc, b) => ({
      links: acc.links + (b.violations?.links || 0),
      treeParents: acc.treeParents + (b.violations?.treeParents || 0),
      total: acc.total + (b.violations?.total || 0),
    }),
    { links: 0, treeParents: 0, total: 0 },
  )
}

/**
 * Kural matrisi için bekleyen değişiklikler: hücre anahtarı `${from}|${to}` -> istenen allowed değeri.
 * `rules` = bu bağ tipinin mevcut kuralları. Dönüş değişiklik listesi (yalnız fark olan hücreler).
 */
export function pendingToChanges(linkTypeKey, rules, pending, primaryPending = {}) {
  const byPair = new Map(rules.map((r) => [`${r.fromItemType}|${r.toItemType}`, r]))
  const out = []
  const keys = new Set([...Object.keys(pending), ...Object.keys(primaryPending)])
  for (const k of keys) {
    const rule = byPair.get(k)
    const [from, to] = k.split('|')
    const wantAllowed = pending[k]
    const wantPrimary = primaryPending[k]
    if (rule) {
      const change = { kind: 'patch', ruleId: rule.id, from, to, linkTypeKey }
      if (wantAllowed !== undefined && wantAllowed !== (rule.allowed !== false))
        change.allowed = wantAllowed
      if (wantPrimary !== undefined && wantPrimary !== Boolean(rule.isPrimaryParentRule))
        change.isPrimaryParentRule = wantPrimary
      if (change.allowed !== undefined || change.isPrimaryParentRule !== undefined) out.push(change)
    } else if (wantAllowed === true || wantPrimary === true) {
      out.push({
        kind: 'create',
        linkTypeKey,
        fromItemType: from,
        toItemType: to,
        from,
        to,
        allowed: true,
        isPrimaryParentRule: wantPrimary === true,
      })
    }
  }
  return out
}
