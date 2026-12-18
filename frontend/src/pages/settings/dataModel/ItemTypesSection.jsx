import { useLang } from '../../../context/LanguageContext.jsx'
import { SectionCard, TD, TH, TypeChip, typeName } from './dmShared.jsx'

// Bu türler proje genelinde sabittir. Yetki bileşenleri ve kullanım salt okunur.
export default function ItemTypesSection({ model, usageOf }) {
  const { t, lang } = useLang()
  return (
    <SectionCard id="itemtypes" title={t('dm.item.title')} desc={t('dm.item.desc')}>
      <div className="mt-3 overflow-x-auto">
        <table
          className="w-full border-collapse"
          aria-label={t('dm.item.title')}
          data-testid="item-table"
        >
          <thead>
            <tr>
              <th className={TH}>{t('dm.item.name')}</th>
              <th className={TH}>{t('dm.item.key')}</th>
              <th className={TH}>{t('dm.item.prefix')}</th>
              <th className={TH}>{t('dm.item.component')}</th>
              <th className={`${TH} text-right`}>{t('dm.usage.col')}</th>
            </tr>
          </thead>
          <tbody>
            {model.itemTypes.map((it) => {
              const count = usageOf.item(it.key)
              const inactive = it.isActive === false
              return (
                <tr
                  key={it.key}
                  data-testid={`item-row-${it.key}`}
                  className={inactive ? 'opacity-70' : ''}
                >
                  <td className={TD}>
                    <TypeChip color={it.color}>{typeName(model, it.key, lang, t)}</TypeChip>
                    <div className="mt-0.5 text-xs text-ui-text-3">
                      {lang === 'en' ? it.nameTr : it.nameEn}
                    </div>
                  </td>
                  <td className={`${TD} font-mono text-xs`}>{it.key}</td>
                  <td className={`${TD} font-mono text-xs`}>{it.prefix}</td>
                  <td className={TD}>
                    {it.permissionComponent && it.permissionComponent !== 'glossary'
                      ? t(`perm.comp.${it.permissionComponent}`)
                      : '—'}
                  </td>
                  <td
                    className={`${TD} text-right tabular-nums`}
                    data-testid={`item-usage-${it.key}`}
                  >
                    {count ?? '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </SectionCard>
  )
}
