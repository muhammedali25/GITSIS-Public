// ============================================================================
//  ImpactChain.jsx — Zincir / ağaç sunumu (12 §10.1): başlangıç ortada; yukarı zincir müşteri
//  maddesine ve kaynak belgesine kadar (en uzak üstte), aşağı zincir testlere kadar. Her kenar
//  neden cümlesiyle etiketlenir; görme yetkisi dışındaki ara adımlar "[gizli]" olarak çizilir.
//  Müşteri maddesi vurgulanır (çerçeve + simge + madde no + kaynak belge).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
import ImpactFlags from './ImpactFlags.jsx'
import { directionCount, nodeIndex, nodeTypeText, reasonSentence } from './impactUtils.js'
import { FollowButton, FollowPanel, followable, useFollow } from './VerificationFollow.jsx'

function Edge({ node, lang, dir }) {
  const sentence = reasonSentence(node, lang)
  if (!sentence) return null
  return (
    <div
      data-testid={`impact-edge-${node.key}`}
      className="my-0.5 flex items-center gap-1.5 pl-3 text-[11px] italic text-ui-text-3"
    >
      <span aria-hidden="true">{dir === 'up' ? '↑' : dir === 'down' ? '↓' : '↔'}</span>
      {sentence}
    </div>
  )
}

function Card({ node, onOpen, origin = false, projectId }) {
  const { t } = useLang()
  const follow = useFollow(node)
  const canFollow = Boolean(projectId) && followable(node)
  const customer = node.customerClause
  const emphasised = Boolean(customer) && !origin
  return (
    <div
      data-testid={origin ? 'impact-chain-origin' : `impact-node-${node.id}`}
      data-direction={node.direction}
      data-customer={customer ? 'true' : undefined}
      className={`rounded-lg border px-3 py-2 ${
        origin
          ? 'border-ui-accent bg-ui-accent-soft shadow-e1'
          : emphasised
            ? 'border-ui-violet bg-ui-violet-bg'
            : 'border-ui-line bg-ui-surface'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        {emphasised && (
          <Badge tone="violet" glyph="§" data-testid={`impact-customer-${node.id}`}>
            {t('ie.customerClause')}
            {customer.clauseNo ? ` ${customer.clauseNo}` : ''}
          </Badge>
        )}
        {origin && <Badge tone="accent">{t('ie.origin')}</Badge>}
        <button
          type="button"
          onClick={() => onOpen?.(node)}
          className="ui-focus rounded font-mono text-xs font-bold text-ui-accent-soft-fg hover:underline"
        >
          {node.code}
        </button>
        <span className="min-w-0 flex-1 truncate text-[13px] text-ui-text" title={node.title}>
          {node.title}
        </span>
        <span className="text-[11px] text-ui-text-3">{nodeTypeText(node, t)}</span>
        {node.depth > 0 && (
          <span className="text-[11px] tabular-nums text-ui-text-3">
            {t('ie.depthN', { n: node.depth })}
          </span>
        )}
      </div>
      {(node.document || customer?.sourceDocument) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-ui-text-3">
          {node.document?.documentCode && (
            <span>
              {node.document.documentCode}
              {node.document.sectionNumber ? ` › ${node.document.sectionNumber}` : ''}
            </span>
          )}
          {customer?.sourceDocument?.name && (
            <span data-testid="impact-source-doc" className="font-semibold text-ui-violet">
              {t('ie.sourceDocument')}: {customer.sourceDocument.name}
            </span>
          )}
        </div>
      )}
      <ImpactFlags node={node} />
      {canFollow && (
        <div className="mt-1.5">
          <FollowButton
            node={node}
            open={follow.open}
            panelId={follow.panelId}
            onToggle={follow.toggle}
            buttonRef={follow.buttonRef}
          />
          {follow.open && (
            <FollowPanel
              projectId={projectId}
              node={node}
              id={follow.panelId}
              onClose={follow.close}
            />
          )}
        </div>
      )}
    </div>
  )
}

function Hidden({ n }) {
  const { t } = useLang()
  return (
    <div
      data-testid="impact-hidden-hop"
      className="rounded-lg border border-dashed border-ui-line bg-ui-surface-2 px-3 py-1.5 text-[12px] text-ui-text-3"
    >
      <span aria-hidden="true">🔒 </span>
      {t('ie.hiddenHop', { n: n || 1 })}
    </div>
  )
}

/** Yukarı yönde çocuklar (daha uzak üstler) ÖNCE, düğüm sonra çizilir: en uzak üstte. */
function Branch({ tn, dir, idx, lang, onOpen, projectId }) {
  const node = idx.get(tn.key)
  // The tree spans all pages. Only redactedHops denotes an inaccessible record.
  if (!node) return null
  const kids = tn.children || []
  const body = (
    <div className="space-y-1">
      <Edge node={node} lang={lang} dir={dir} />
      <Card node={node} onOpen={onOpen} projectId={projectId} />
      {tn.redactedHops > 0 && <Hidden n={tn.redactedHops} />}
    </div>
  )
  const children = kids.length > 0 && (
    <div className="ml-4 space-y-2 border-l-2 border-ui-line pl-3">
      {kids.map((c) => (
        <Branch
          key={c.key}
          tn={c}
          dir={dir}
          idx={idx}
          lang={lang}
          onOpen={onOpen}
          projectId={projectId}
        />
      ))}
    </div>
  )
  return (
    <div className="space-y-2">
      {dir === 'up' ? (
        <>
          {children}
          {body}
        </>
      ) : (
        <>
          {body}
          {children}
        </>
      )}
    </div>
  )
}

function Section({ id, title, count, empty, children }) {
  return (
    <section aria-labelledby={`impact-sec-${id}`} data-testid={`impact-section-${id}`}>
      <h3
        id={`impact-sec-${id}`}
        className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-ui-text-3"
      >
        {title} <span className="tabular-nums">({count ?? '—'})</span>
      </h3>
      {count === 0 ? <p className="text-[13px] text-ui-text-3">{empty}</p> : children}
    </section>
  )
}

export default function ImpactChain({ data, onOpen, projectId }) {
  const { t, lang } = useLang()
  const idx = nodeIndex(data)
  const tree = data?.tree || { up: [], down: [], side: [] }
  const origin = (data?.origins || [])[0]
  const count = (dir) => directionCount(data, dir)
  const empty = (dir) =>
    data?.redacted?.[dir] ? t('ie.effect.noVisible') : t(`ie.chain.${dir}None`)
  const pending = (dir) =>
    count(dir) !== 0 &&
    !(tree[dir] || []).some((tn) => idx.has(tn.key)) &&
    (data.nextOffset != null || data.treeTruncated) && (
      <p className="text-[13px] text-ui-text-3">
        {t(data.nextOffset != null ? 'ie.effect.pending' : 'ie.truncatedTree')}
      </p>
    )
  const showUp = data?.direction !== 'down'
  const showDown = data?.direction !== 'up'
  return (
    <div data-testid="impact-chain" className="mx-auto max-w-4xl space-y-4">
      {showUp && (
        <Section id="up" title={t('ie.chain.up')} count={count('up')} empty={empty('up')}>
          {pending('up')}
          <div className="space-y-2">
            {(tree.up || []).map((tn) => (
              <Branch
                key={tn.key}
                tn={tn}
                dir="up"
                idx={idx}
                lang={lang}
                onOpen={onOpen}
                projectId={projectId}
              />
            ))}
          </div>
        </Section>
      )}
      {(data?.origins || []).length > 0 && (
        <div className="space-y-1.5" data-testid="impact-origins">
          {data.origins.map((o) => (
            <Card
              key={o.key || `origin:${o.id}`}
              node={o}
              onOpen={onOpen}
              origin
              projectId={projectId}
            />
          ))}
          {origin?.approvals?.wouldReset > 0 && (
            <p className="text-[12px] text-ui-warn">
              {t('ie.originReset', { n: origin.approvals.wouldReset })}
            </p>
          )}
        </div>
      )}
      {showDown && (
        <Section id="down" title={t('ie.chain.down')} count={count('down')} empty={empty('down')}>
          {pending('down')}
          <div className="space-y-2">
            {(tree.down || []).map((tn) => (
              <Branch
                key={tn.key}
                tn={tn}
                dir="down"
                idx={idx}
                lang={lang}
                onOpen={onOpen}
                projectId={projectId}
              />
            ))}
          </div>
        </Section>
      )}
      {count('side') > 0 && (
        <Section id="side" title={t('ie.chain.side')} count={count('side')} empty="">
          {pending('side')}
          <div className="space-y-2">
            {(tree.side || []).map((tn) => (
              <Branch
                key={tn.key}
                tn={tn}
                dir="side"
                idx={idx}
                lang={lang}
                onOpen={onOpen}
                projectId={projectId}
              />
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}
