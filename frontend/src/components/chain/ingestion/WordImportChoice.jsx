import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { downloadDocument, listDocuments } from '../../../services/dataService.js'
import { CLEARANCE_LEVELS } from '../../../utils/clearance.js'
import { formatPercent } from '../../../utils/percent.js'
import OfficeImportDialog, {
  officeHint,
  validOfficeFile,
  wordExtractionHint,
  wordImportLabel,
} from '../../importHub/OfficeImportDialog.jsx'
import { Button } from '../../ui/index.js'

export function wordFormatWarning(summary) {
  const rich = summary?.rich
  return Boolean(
    rich?.partial > 0 ||
    rich?.invalidated > 0 ||
    rich?.warnings?.length ||
    summary?.transfer?.source?.warnings?.some((code) => /^DOCX_/.test(code)),
  )
}

// Use the pending file directly. A saved source is read only on explicit request,
// through the library's authenticated download, never through the extracted text.
export default function WordImportChoice({
  wordImport,
  file,
  uploadLevel,
  source,
  proposal,
  disabled,
}) {
  if (!wordImport) return null
  const name = file?.name ?? proposal?.sourceFileName ?? source?.fileName
  const id = file ? null : (proposal?.sourceDocumentId ?? source?.id)
  const level = file ? uploadLevel : (proposal?.clearanceLevel ?? source?.clearanceLevel)
  const size = file ? file.size : (source?.size ?? source?.sizeBytes)
  if (!/\.docx$/i.test(name) || (!file && !id) || !CLEARANCE_LEVELS.includes(level)) return null
  if (size != null && !validOfficeFile({ name, size })) return null
  return (
    <WordChoice
      key={JSON.stringify([wordImport.projectId, wordImport.actorId, id, name, level])}
      {...wordImport}
      file={file}
      id={id}
      name={name}
      size={size}
      level={level}
      warning={Boolean(proposal)}
      disabled={disabled}
    />
  )
}

function WordChoice({
  projectId,
  actorId,
  onCreated,
  file,
  id,
  name,
  size,
  level,
  warning,
  disabled,
}) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const [original, setOriginal] = useState(null)
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState(null)
  const [failed, setFailed] = useState(false)
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])

  const open = async () => {
    if (disabled || request.current) return
    if (file) return setOriginal({ file, minimumLevel: level })
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setProgress(null)
    setFailed(false)
    try {
      const config = { signal: controller.signal, expectedActorId: actorId }
      // A saved draft may predate a change to the source classification.
      const library = await listDocuments(projectId, config)
      if (controller.signal.aborted) return
      const current = (Array.isArray(library) ? library : library?.data)?.find(
        (doc) => doc.id === id,
      )
      const currentSize = current?.size ?? current?.sizeBytes
      if (
        current?.fileName !== name ||
        !CLEARANCE_LEVELS.includes(current?.clearanceLevel) ||
        !validOfficeFile({ name, size: currentSize }) ||
        (size != null && Number(size) !== Number(currentSize))
      ) {
        setFailed(true)
        return
      }
      const blob = await downloadDocument(projectId, id, {
        ...config,
        onDownloadProgress: ({ loaded, total }) => {
          if (request.current !== controller || controller.signal.aborted) return
          if (total > 0 && Number.isFinite(loaded))
            setProgress(Math.min(100, Math.floor((100 * loaded) / total)))
        },
      })
      if (controller.signal.aborted) return
      if (!(blob instanceof Blob) || blob.size !== Number(currentSize)) {
        setFailed(true)
        return
      }
      setOriginal({
        minimumLevel: Math.max(level, current.clearanceLevel),
        file: new File([blob], name, {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
      })
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      if (request.current === controller) {
        request.current = null
        if (!controller.signal.aborted) setLoading(false)
      }
    }
  }

  const cancelRead = () => {
    request.current?.abort()
    request.current = null
    setLoading(false)
  }

  return (
    <div className="space-y-2 border-t border-ui-line bg-ui-surface-2 px-3 py-2 text-[13px] text-ui-text-2">
      {warning ? (
        <p>
          {en
            ? 'To keep the look of the file unchanged, import it as a Word document instead.'
            : 'Dosyanın görünümü aynen kalsın isterseniz bunun yerine Word dokümanı olarak aktarın.'}
        </p>
      ) : (
        <p>
          <strong className="block">
            {file
              ? en
                ? `To extract requirements, upload to the library and choose “${t('chain.ing.src.start')}”.`
                : `Gereksinimler için kütüphaneye yükleyip “${t('chain.ing.src.start')}” düğmesine basın.`
              : en
                ? `Choose “${t('chain.ing.src.start')}” to extract requirements.`
                : `Gereksinimler için “${t('chain.ing.src.start')}” düğmesine basın.`}
          </strong>{' '}
          {wordExtractionHint(en)}
        </p>
      )}
      {!warning && (
        <p>
          <strong className="block">
            {en ? 'Keep the original file' : 'Özgün dosyayı koruyun'}
          </strong>
          {officeHint(en)}
        </p>
      )}
      <Button
        size="sm"
        type="button"
        data-testid="import-word-as-document"
        progress={progress}
        disabled={disabled || loading}
        loading={loading}
        onClick={open}
      >
        {wordImportLabel(en)}
      </Button>
      {loading && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex flex-wrap items-center gap-2">
            {en ? 'Reading the original file' : 'Özgün dosya okunuyor'}
            <progress className="ot-cubuk" max={100} value={progress ?? undefined} />
            {progress != null && formatPercent(progress, lang)}
          </label>
          <Button size="sm" type="button" onClick={cancelRead}>
            {en ? 'Cancel' : 'Vazgeç'}
          </Button>
        </div>
      )}
      {failed && (
        <p role="alert" className="text-ui-err">
          {en
            ? 'Could not read the original file. Check the library and try again.'
            : 'Özgün dosya okunamadı. Kütüphaneyi kontrol edip yeniden deneyin.'}
        </p>
      )}
      {original && (
        <OfficeImportDialog
          projectId={projectId}
          file={original.file}
          minimumLevel={original.minimumLevel}
          onClose={() => setOriginal(null)}
          onCreated={onCreated}
        />
      )}
    </div>
  )
}
