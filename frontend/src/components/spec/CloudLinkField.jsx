import Mark from '../common/Mark.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { cloudAddress } from '../../utils/cloudDocument.js'
import { Field, Input } from '../ui/index.js'

export default function CloudLinkField({ value, onChange, inputRef, disabled }) {
  const { t } = useLang()
  const url = cloudAddress(value)
  return (
    <div>
      <Field
        label={t('spec.cloud.address')}
        help={t('spec.cloud.hint')}
        error={value && !url ? t('spec.cloud.invalid') : null}
      >
        <Input
          ref={inputRef}
          type="url"
          required
          maxLength={4096}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={value}
          onChange={onChange}
          placeholder="https://"
          aria-label={t('spec.cloud.address')}
          data-testid="cloud-link-url"
        />
      </Field>
      {url && (
        <a
          className="ui-focus mt-1 block w-fit break-all text-xs font-semibold text-ui-accent-soft-fg hover:underline"
          href={url.href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('spec.cloud.open')} · <bdi>{url.host}</bdi> <Mark>↗</Mark>
        </a>
      )}
    </div>
  )
}
