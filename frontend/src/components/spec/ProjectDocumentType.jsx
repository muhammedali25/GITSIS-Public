import { useLang } from '../../context/LanguageContext.jsx'
import { isDedicatedType, isListedType } from '../../utils/docTypeFeatures.js'
import { Field, Select } from '../ui/index.js'

/**
 * Oluşturulabilir tipler (sözleşme §2.2: GENERATED_TYPE / NOT_REPEATABLE / INACTIVE). V6: seçicide
 * yalnız listelenen tipler (features.listed; rol varsayılanı rapor ve üretilen tiplerde kapalı).
 * Üretilen tip sunucuda her durumda reddedildiği için `generated` ayrıca elenir.
 */
export function creatableTypes(types, documents) {
  return (types || []).filter(
    (ty) =>
      ty.isActive !== false &&
      !ty.generated &&
      isListedType(ty) &&
      // Belgeye özel (şablonsuz oluşturulan) tip başka belgeye seçilemez.
      !isDedicatedType(ty) &&
      (ty.repeatable || !(documents || []).some((d) => d.typeKey === ty.key)),
  )
}

/** Projenin türleri çoksa yeni doküman penceresinde kart yerine bu kutu kullanılır. */
export default function ProjectDocumentType({ types, value, onChange, disabled }) {
  const { t } = useLang()
  if (!types.length) return null
  return (
    <Field
      label={t('spec.s.projectDocumentType')}
      help={types.find((type) => type.key === value)?.description}
    >
      <Select
        data-testid="new-doc-type"
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t('spec.s.createWithoutAProjectType')}</option>
        {types.map((type) => (
          <option key={type.key} value={type.key}>
            {type.name} ({type.shortCode})
          </option>
        ))}
      </Select>
    </Field>
  )
}
