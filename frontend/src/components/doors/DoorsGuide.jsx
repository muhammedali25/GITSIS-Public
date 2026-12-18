// ============================================================================
//  DoorsGuide.jsx — "DOORS tarafında yapılacaklar" yardım paneli (sözleşme 18 §8): klasik DOORS 9.x'te exchange
//  tanımı, dışa / içe aktarma adımları, tipik tuzaklar ve ReqIF olmadığında CSV/TSV yolu. Metin i18n'dedir
//  (int.doors.guide.*); yeni adım eklemek için anahtar dizilerine yazılır.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'

export const GUIDE_STEPS = ['s1', 's2', 's3']
export const GUIDE_TRAPS = ['ole', 'heading', 'attrType', 'absNo', 'direction', 'table', 'deleted']

export default function DoorsGuide() {
  const { t } = useLang()
  return (
    <article
      className="max-w-3xl space-y-4 text-[13px] text-ui-text-2"
      data-testid="doors-guide"
      aria-labelledby="doors-guide-h"
    >
      <header>
        <h2 id="doors-guide-h" className="text-sm font-bold text-ui-text">
          {t('int.doors.guide.title')}
        </h2>
        <p className="text-ui-text-3">{t('int.doors.guide.intro')}</p>
      </header>
      <section aria-labelledby="doors-guide-reqif">
        <h3 id="doors-guide-reqif" className="mb-1 text-[13px] font-bold text-ui-text">
          {t('int.doors.guide.reqif')}
        </h3>
        <ol className="list-decimal space-y-1.5 pl-5" data-testid="doors-guide-steps">
          {GUIDE_STEPS.map((s) => (
            <li key={s}>{t(`int.doors.guide.step.${s}`)}</li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="doors-guide-traps">
        <h3 id="doors-guide-traps" className="mb-1 text-[13px] font-bold text-ui-text">
          {t('int.doors.guide.traps')}
        </h3>
        <ul className="list-disc space-y-1.5 pl-5" data-testid="doors-guide-traps">
          {GUIDE_TRAPS.map((s) => (
            <li key={s}>{t(`int.doors.guide.trap.${s}`)}</li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="doors-guide-csv">
        <h3 id="doors-guide-csv" className="mb-1 text-[13px] font-bold text-ui-text">
          {t('int.doors.guide.csv')}
        </h3>
        <p>{t('int.doors.guide.csvText')}</p>
      </section>
      <section aria-labelledby="doors-guide-verify">
        <h3 id="doors-guide-verify" className="mb-1 text-[13px] font-bold text-ui-text">
          {t('int.doors.guide.verify')}
        </h3>
        <p>{t('int.doors.guide.verifyText')}</p>
      </section>
    </article>
  )
}
