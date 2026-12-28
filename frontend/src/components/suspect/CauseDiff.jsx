// CauseDiff.jsx — Şüpheli nedeninin iki sürüm arasındaki farkı. Şüpheli Bağlantılar sayfası ve temizleme
// penceresi kullanır.
import { useEffect, useState } from 'react'
import { ApprovalChange, AttributeChanges, FieldChangeView } from '../baselines/FieldChanges.jsx'
import { getItemVersionDiff } from '../../services/docBaselineService.js'
import { errorText } from '../../utils/errors.js'

/** Nedenin iki sürümü arasındaki alan farkı (sürüm farkı ucu; Sürümler sekmesiyle aynı çizim). */
export default function CauseDiff({ projectId, cause, t }) {
  const [state, setState] = useState({ loading: true, diff: null, error: '' })
  const kind = cause.originType === 'testcase' ? 'testcase' : 'requirement'
  useEffect(() => {
    let stop = false
    getItemVersionDiff(projectId, kind, cause.originId, {
      from: cause.fromVersion,
      to: cause.toVersion,
    })
      .then((diff) => !stop && setState({ loading: false, diff, error: '' }))
      .catch(
        (e) =>
          !stop &&
          setState({ loading: false, diff: null, error: errorText(e, t, t('ec.sx.diffError')) }),
      )
    return () => {
      stop = true
    }
  }, [projectId, kind, cause.originId, cause.fromVersion, cause.toVersion, t])
  const { loading, diff, error } = state
  return (
    <div
      className="mt-1 w-full space-y-2 rounded-md border border-ui-line bg-ui-surface-2 p-2"
      data-testid={`sx-cause-diff-${cause.id}`}
    >
      {loading && (
        <p role="status" className="text-[12px] text-ui-text-3">
          {t('app.loading')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[12px] text-ui-err">
          {error}
        </p>
      )}
      {diff && !diff.fields?.length && !diff.attributes?.length && !diff.approval && (
        <p className="text-[12px] text-ui-text-3">{t('bl.ver.noDiff')}</p>
      )}
      {diff && (
        <>
          {(diff.fields || []).map((f) => (
            <FieldChangeView key={f.field} fc={f} entityType={kind} />
          ))}
          <AttributeChanges attributes={diff.attributes} entityType={kind} />
          <ApprovalChange approval={diff.approval} />
        </>
      )}
    </div>
  )
}
