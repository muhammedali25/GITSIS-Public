// ============================================================================
//  DoorsReport.jsx — Klasik DOORS önizleme raporu (18 §7.2): modül, nesne sayıları, başlık / OLE / boş nesne
//  raporu, eşlenmemiş öznitelikler, kimlik eşleşmeleri, bağ modülü özeti, uyarılar. `HIDDEN_MATCH` YALNIZ sayı
//  olarak gösterilir (görme yetkisi olmayan kayıtla eşli nesne; içerik / kimlik gösterilmez, yinelenen kayıt
//  oluşmaz). Dosyadaki metin düz metin olarak yazılır.
// ============================================================================
import { clearanceDisplay } from '../../utils/clearance.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
import { reportCounters } from '../../utils/doorsUtils.js'
import { reqifMessage } from './ReqifSummary.jsx'

function Tile({ id, value, label, tone = 'neutral', glyph = '' }) {
  return (
    <li
      className="min-w-[104px] rounded-md border border-ui-line bg-ui-surface px-3 py-2"
      data-testid={`doors-tile-${id}`}
      data-value={value}
    >
      <span className="block text-xl font-bold tabular-nums leading-none text-ui-text">
        {value}
      </span>
      <span className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-ui-text-3">
        {glyph && (
          <span
            aria-hidden="true"
            className={tone === 'err' ? 'text-ui-err' : tone === 'warn' ? 'text-ui-warn' : ''}
          >
            {glyph}
          </span>
        )}
        {label}
      </span>
    </li>
  )
}

// Sunucunun ayrıştırıcı uyarıları kodla gelir; iletiler arayüz dilinde kurulur (bilinmeyen kod: iletinin kendisi).
export const WARNING_CODES = ['DUPLICATE_IDENTIFIER', 'EMPTY_OBJECT', 'DANGLING_RELATION']
export function warningText(w, t) {
  if (typeof w === 'string') return w
  if (WARNING_CODES.includes(w?.code))
    return t(`int.doors.warn.${w.code}`, { id: w.identifier || '?' })
  return w?.message || w?.code || ''
}

export default function DoorsReport({ preview }) {
  const { t, lang } = useLang()
  const text = (tr, en) => (lang === 'en' ? en : tr)
  const d = preview?.doors
  if (!d) return null
  const c = reportCounters(preview)
  c.headings = d.headingCount ?? c.headings
  c.empty = d.skippedEmpty ?? c.empty
  const unmapped = Object.entries(d.unmappedAttributes || {})
  const rel = d.relations
  const relUnmapped = Object.entries(rel?.unmappedTypes || {})
  return (
    <section
      className="space-y-3 rounded-lg border border-ui-line bg-ui-surface p-3"
      aria-labelledby="doors-report-h"
      data-testid="doors-report"
    >
      <h3 id="doors-report-h" className="text-[13px] font-bold text-ui-text">
        {t('int.doors.report.title')}
        {d.module && (
          <span
            className="ml-2 font-mono text-[12px] font-normal text-ui-text-2"
            data-testid="doors-report-module"
          >
            {d.module}
          </span>
        )}
      </h3>
      {!preview.itemType && (
        <p
          role="alert"
          className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-1.5 text-[12px] font-medium text-ui-text"
          data-testid="doors-no-itemtype"
        >
          <span aria-hidden="true">⚠ </span>
          {t('int.doors.report.noItemType')}
        </p>
      )}
      <ul className="flex flex-wrap gap-2" aria-label={t('int.doors.report.counters')}>
        <Tile id="objects" value={c.objects} label={t('int.doors.report.objects')} />
        <Tile id="headings" value={c.headings} label={t('int.doors.report.headings')} />
        <Tile id="empty" value={c.empty} label={t('int.doors.report.empty')} />
        <Tile
          id="ole"
          value={c.oleRemoved}
          label={t('int.doors.report.ole')}
          tone={c.oleRemoved ? 'warn' : 'neutral'}
          glyph={c.oleRemoved ? '⚠' : ''}
        />
        <Tile id="deleted" value={c.deleted} label={t('int.doors.report.deleted')} />
        <Tile id="table" value={c.tableInternal} label={t('int.doors.report.tableInternal')} />
        <Tile
          id="noIdentity"
          value={c.missingIdentity}
          label={t('int.doors.report.missingIdentity')}
          tone={c.missingIdentity ? 'warn' : 'neutral'}
          glyph={c.missingIdentity ? '⚠' : ''}
        />
        <Tile
          id="hidden"
          value={c.hidden}
          label={t('int.doors.report.hidden')}
          tone={c.hidden ? 'err' : 'neutral'}
          glyph={c.hidden ? '✕' : ''}
        />
      </ul>
      {c.hidden > 0 && (
        <p
          role="alert"
          className="text-[12px] font-medium text-ui-err"
          data-testid="doors-hidden-note"
        >
          {t('int.doors.report.hiddenNote', { n: c.hidden })}
        </p>
      )}

      <div className="space-y-1 text-[13px] text-ui-text-2 [overflow-wrap:anywhere]">
        {!!d.nested && (
          <p className="text-ui-warn">
            {text(
              `${d.nested} alt nesne var. Sıra korunur, başlık ağacı oluşturulmaz.`,
              `${d.nested} nested objects. Order is retained but no heading tree is created.`,
            )}
          </p>
        )}
        {!!d.media?.embedded && (
          <p>
            {text('Dosyada çözülen XHTML görseli', 'Resolved XHTML images in file')} ·{' '}
            {d.media.embedded}
          </p>
        )}
        {!!d.structuralChanges && (
          <p className="text-ui-warn">
            {text(
              'Metin aynı olsa da görsel veya tablo değişmiş. Kaynak dosyayı inceleyin.',
              'Images or tables changed even though the text matches. Review the source file.',
            )}{' '}
            · {d.structuralChanges}
          </p>
        )}
        {!!d.media?.unused && (
          <p className="text-ui-warn">
            {text('Kullanılmayan arşiv eki', 'Unused archive attachments')} · {d.media.unused}
          </p>
        )}
        {!!d.unplaced && (
          <p className="text-ui-warn">
            {text('Modüle yerleştirilmemiş nesne', 'Objects outside any module')} · {d.unplaced}
          </p>
        )}
        {!!d.ignored && (
          <p>
            {text('Profilin yok saydığı alan', 'Fields ignored by the profile')} · {d.ignored}
          </p>
        )}
        {!!d.highestSourceLevel && (
          <p>
            {text(
              'Yeni kayıtlardaki en yüksek kaynak gizlilik seviyesi',
              'Highest source classification among new records',
            )}{' '}
            · {clearanceDisplay(d.highestSourceLevel, t)}
          </p>
        )}
        {!!d.identitySkipped && (
          <p className="text-ui-warn">
            {text('Güncellenmeyen kimlik', 'Identities not updated')} · {d.identitySkipped}
          </p>
        )}
        {!!d.missingSuppressed && (
          <p className="text-ui-warn">
            {text(
              'Eksik veya atlanan satırlar var. Yanlış silmeyi önlemek için dosyada olmayanlar listelenmedi.',
              'Some rows are missing or excluded. The missing list is hidden to prevent accidental deletion.',
            )}
          </p>
        )}
        {!!rel?.outsideSelection && (
          <p>
            {text('Seçim dışındaki bağ', 'Links outside selection')} · {rel.outsideSelection}
          </p>
        )}
        {!!d.relationsApplied?.failed && (
          <p className="text-ui-err">
            {text('Bağ veya kimlik hatası', 'Link or identity failures')} ·{' '}
            {d.relationsApplied.failed}
          </p>
        )}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div data-testid="doors-identities">
          <h4 className="mb-1 text-xs font-bold text-ui-text-2">
            {t('int.doors.report.identities')}
          </h4>
          <p className="flex flex-wrap gap-1">
            <Badge tone="ok">
              {t('int.doors.report.matched', { n: d.identities?.matched ?? 0 })}
            </Badge>
            <Badge tone="neutral">
              {t('int.doors.report.byTextId', { n: d.identities?.byTextId ?? 0 })}
            </Badge>
            <Badge tone="info">{t('int.doors.report.newIds', { n: d.identities?.new ?? 0 })}</Badge>
          </p>
        </div>
        {(d.modulesInFile || []).length > 1 && (
          <div data-testid="doors-modules-in-file">
            <h4 className="mb-1 text-xs font-bold text-ui-text-2">
              {t('int.doors.report.modules')}
            </h4>
            <ul className="text-[12px]">
              {d.modulesInFile.map((m) => (
                <li key={m.id}>
                  <span className="font-mono">{m.name}</span> —{' '}
                  {t('int.doors.report.nObjects', { n: m.objects })}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {unmapped.length > 0 && (
        <div data-testid="doors-unmapped">
          <h4 className="mb-1 text-xs font-bold text-ui-text-2">
            {t('int.doors.report.unmapped')}
          </h4>
          <p className="mb-1 text-[12px] text-ui-text-3">{t('int.doors.report.unmappedHint')}</p>
          <ul className="flex flex-wrap gap-1">
            {unmapped.slice(0, 100).map(([name, n]) => (
              <li key={name}>
                <Badge tone="warn" glyph="!">
                  {name} · {n}
                </Badge>
              </li>
            ))}
          </ul>
          {unmapped.length > 100 && (
            <p>
              {text('İlk 100 alan gösteriliyor', 'Showing first 100 fields')} · {unmapped.length}
            </p>
          )}
        </div>
      )}

      {c.oleRemoved > 0 && (
        <details data-testid="doors-ole" className="text-[12px]">
          <summary className="cursor-pointer font-semibold text-ui-text-2">
            {t('int.doors.report.oleList', { n: c.oleRemoved })}
          </summary>
          <p className="my-1 text-ui-text-3">{t('int.doors.report.oleHint')}</p>
          <ul className="list-disc pl-5">
            {(d.oleObjects || []).slice(0, 50).map((o, i) => (
              <li key={i}>
                {o.absoluteNumber ? `#${o.absoluteNumber}` : o.specObjectId || '?'} — {o.count}
              </li>
            ))}
          </ul>
        </details>
      )}
      {c.headings > 0 && (
        <details data-testid="doors-headings" className="text-[12px]">
          <summary className="cursor-pointer font-semibold text-ui-text-2">
            {t('int.doors.report.headingList', { n: c.headings })}
          </summary>
          <p className="my-1 text-ui-text-3">{t('int.doors.report.headingHint')}</p>
          <ul className="list-disc pl-5">
            {(d.headings || []).slice(0, 50).map((h, i) => (
              <li key={i}>
                {h.absoluteNumber ? `${h.absoluteNumber} · ` : ''}
                {h.heading}
              </li>
            ))}
          </ul>
        </details>
      )}

      {rel && (
        <div data-testid="doors-relations">
          <h4 className="mb-1 text-xs font-bold text-ui-text-2">
            {t('int.doors.report.relations')}
          </h4>
          <p className="flex flex-wrap gap-1">
            <Badge tone="neutral">{t('int.doors.report.relTotal', { n: rel.total ?? 0 })}</Badge>
            <Badge tone="ok">{t('int.doors.report.relMapped', { n: rel.mapped ?? 0 })}</Badge>
            <Badge tone="info">
              {t('int.doors.report.relResolvable', { n: rel.resolvable ?? 0 })}
            </Badge>
            <Badge tone={rel.pendingEnds ? 'warn' : 'neutral'} glyph={rel.pendingEnds ? '!' : ''}>
              {t('int.doors.report.relPending', { n: rel.pendingEnds ?? 0 })}
            </Badge>
          </p>
          {rel.pendingEnds > 0 && (
            <p className="mt-1 text-[12px] text-ui-text-3">
              {t('int.doors.report.relPendingHint')}
            </p>
          )}
          {relUnmapped.length > 0 && (
            <p className="mt-1 flex flex-wrap gap-1" data-testid="doors-rel-unmapped">
              <span className="text-[12px] font-semibold">
                {t('int.doors.report.relUnmapped')}:
              </span>
              {relUnmapped.map(([name, n]) => (
                <Badge key={name} tone="warn" glyph="!">
                  {name} · {n}
                </Badge>
              ))}
            </p>
          )}
        </div>
      )}
      {(d.warnings || []).length > 0 && (
        <ul className="list-disc pl-5 text-[12px] text-ui-warn" data-testid="doors-warnings">
          {d.warningCount > d.warnings.length && (
            <li>
              {text('Toplam uyarı', 'Total warnings')} · {d.warningCount}
            </li>
          )}
          {d.warnings.map((w, i) => (
            <li key={i}>
              {WARNING_CODES.includes(w?.code) || !reqifMessage(w?.code, lang) ? (
                warningText(w, t)
              ) : (
                <>
                  <bdi>{w.identifier}</bdi> {reqifMessage(w.code, lang)}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
