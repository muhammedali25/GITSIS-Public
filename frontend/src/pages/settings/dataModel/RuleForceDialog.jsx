// ============================================================================
//  RuleForceDialog.jsx — Sıkılaştırma mevcut kayıtları kurala aykırı bırakıyorsa (409 RULE_IN_USE) ihlalleri
//  sözle gösterir ve gerekçeyle zorla uygulatır. Hiçbir bağ ya da kayıt silinmez; aykırılar Tutarlılık'ta listelenir.
// ============================================================================
import ReasonModal from '../../../components/common/ReasonModal.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { errText, typeName } from './dmShared.jsx'
import { totalViolations } from './ruleOps.js'

/**
 * @param {{ blocked: Array<{change, violations}>|null, onClose: ()=>void, onForce: (reason:string)=>Promise<void> }} p
 */
export default function RuleForceDialog({ blocked, onClose, onForce, model }) {
  const { t, lang } = useLang()
  const open = Boolean(blocked && blocked.length)
  const sum = open ? totalViolations(blocked) : { links: 0, treeParents: 0, total: 0 }
  return (
    <ReasonModal
      open={open}
      onClose={onClose}
      title={t('dm.force.title')}
      tone="danger"
      confirmLabel={t('dm.force.confirm')}
      warning={
        open ? (
          <span data-testid="force-violations">
            {t('dm.force.body', { links: sum.links, parents: sum.treeParents, total: sum.total })}
            {model && (
              <ul className="mt-1.5 list-disc pl-5 text-xs font-normal" data-testid="force-rules">
                {blocked.map(({ change: c }) => (
                  <li key={`${c.linkTypeKey}|${c.from}|${c.to}`}>
                    {model.linkName(c.linkTypeKey, 'forward', lang)}:{' '}
                    {typeName(model, c.from, lang, t)} → {typeName(model, c.to, lang, t)}
                  </li>
                ))}
              </ul>
            )}
          </span>
        ) : null
      }
      hint={t('dm.force.hint')}
      placeholder={t('dm.force.placeholder')}
      onConfirm={async (reason) => {
        try {
          await onForce(reason)
        } catch (err) {
          throw new Error(errText(err, t), { cause: err })
        }
      }}
    />
  )
}
