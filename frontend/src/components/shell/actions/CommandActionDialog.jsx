import { useEffect, useId, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { resolveCodes } from '../../../services/codeResolutionService.js'
import Modal from '../../common/Modal.jsx'
import LinkDropDialog from '../../links/LinkDropDialog.jsx'
import { Badge, Button } from '../../ui/index.js'
import { commandRecordKey, groupResolvedCodes, isLinkOperand } from './commandIntents.js'

function Operand({ group, label, name, picked, onPick, link, t }) {
  const { query, candidates } = group
  return (
    <fieldset className="min-w-0 space-y-1.5 rounded-md border border-ui-line p-2">
      <legend className="max-w-full break-words px-1 text-xs font-semibold text-ui-text-2">
        {label} <span className="font-mono">{query}</span>
      </legend>
      {candidates.length === 0 && (
        <p role="status" className="text-xs text-ui-text-2">
          {t('cmd.lookup.missing')}
        </p>
      )}
      {candidates.length > 1 && <p className="text-xs text-ui-text-3">{t('cmd.lookup.choose')}</p>}
      {candidates.map((row) => {
        const key = commandRecordKey(row)
        const supported = !link || isLinkOperand(row)
        return (
          <label
            key={key}
            className={`flex min-w-0 items-start gap-2 rounded-md border border-ui-line p-2 text-xs ${
              picked === key ? 'bg-ui-accent-soft' : 'bg-ui-surface'
            } ${supported ? 'cursor-pointer hover:border-ui-accent' : 'opacity-75'}`}
          >
            <input
              type="radio"
              className="mt-0.5 shrink-0"
              name={name}
              checked={picked === key}
              disabled={!supported}
              onChange={() => onPick(key)}
            />
            <span className="min-w-0 space-y-0.5">
              <span className="flex flex-wrap gap-1.5">
                <span className="break-all font-mono font-bold text-ui-text">{row.code}</span>
                <Badge>{t(`cmd.entity.${row.entityType}`)}</Badge>
              </span>
              {row.title && <span className="block break-words text-ui-text-2">{row.title}</span>}
              {!supported && (
                <span className="block text-ui-text-3">{t('cmd.link.unsupported')}</span>
              )}
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}

function selectedRow(candidates, choice, link) {
  const selected = choice
    ? candidates.find((row) => commandRecordKey(row) === choice)
    : candidates.length === 1
      ? candidates[0]
      : null
  return selected && (!link || isLinkOperand(selected)) ? selected : null
}

export default function CommandActionDialog({
  projectId,
  intent,
  allowDefects = true,
  onClose,
  onOpenRecord,
  onChanged,
}) {
  const { t } = useLang()
  const uid = useId()
  const [resolution, setResolution] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [choices, setChoices] = useState({})
  const [binding, setBinding] = useState(null)
  const link = intent.kind === 'link'
  const { codes } = intent

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    resolveCodes(projectId, codes, { signal }).then(
      (response) => {
        if (signal.aborted) return
        const items = response?.items?.filter((row) => allowDefects || row.entityType !== 'defect')
        setResolution({ groups: groupResolvedCodes(codes, { items }) })
      },
      () => {
        if (!signal.aborted) setResolution({ failed: true })
      },
    )
    return () => controller.abort()
  }, [attempt, codes, projectId, allowDefects])

  const groups = resolution?.groups || []
  const selected = groups.map(({ candidates }, i) => selectedRow(candidates, choices[i], link))
  const same = link && selected[0] && selected[1] && selected[0].id === selected[1].id
  const mayContinue = selected.length === (link ? 2 : 1) && selected.every(Boolean) && !same
  const proceed = () => {
    if (!mayContinue) return
    const [source, target] = selected
    if (link) {
      setBinding({
        sourceIds: [source.id],
        targetId: target.id,
        rowsById: new Map(selected.map((row) => [row.id, row])),
      })
    } else onOpenRecord(source)
  }

  if (binding) {
    return (
      <LinkDropDialog
        open
        requireExplicitChoice
        projectId={projectId}
        {...binding}
        onClose={onClose}
        onChanged={onChanged}
      />
    )
  }
  return (
    <Modal
      open
      persistent
      onClose={onClose}
      maxWidth="max-w-lg"
      title={t(link ? 'cmd.link.title' : 'cmd.open.title')}
      footer={
        <>
          <Button onClick={proceed} disabled={!mayContinue} variant="primary">
            {t(link ? 'cmd.link.check' : 'cmd.open.confirm')}
          </Button>
          <Button onClick={onClose}>{t('form.cancel')}</Button>
        </>
      }
    >
      <div className="space-y-2" data-testid="command-action-dialog">
        {!resolution && (
          <p role="status" className="text-xs text-ui-text-3">
            {t('cmd.lookup.loading')}
          </p>
        )}
        {resolution?.failed && (
          <div className="space-y-1.5">
            <p role="alert" className="text-xs text-ui-err">
              {t('cmd.lookup.failed')}
            </p>
            <Button
              size="sm"
              onClick={() => {
                setResolution(null)
                setChoices({})
                setAttempt((count) => count + 1)
              }}
            >
              {t('app.retry')}
            </Button>
          </div>
        )}
        {groups.map((group, index) => (
          <Operand
            key={index}
            group={group}
            label={t(
              !link ? 'cmd.operand.record' : index ? 'cmd.operand.target' : 'cmd.operand.source',
            )}
            name={`${uid}-${index}`}
            picked={selected[index] ? commandRecordKey(selected[index]) : ''}
            onPick={(value) => setChoices((current) => ({ ...current, [index]: value }))}
            link={link}
            t={t}
          />
        ))}
        {same && (
          <p role="alert" className="text-xs text-ui-err">
            {t('cmd.link.same')}
          </p>
        )}
      </div>
    </Modal>
  )
}
