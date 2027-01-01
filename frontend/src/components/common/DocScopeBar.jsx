// ============================================================================
//  DocScopeBar.jsx — Tablo araç çubuğunda belge süzgeci + "Belge | Tablo" geçişi (2b-3, K-2).
//  Belge seçilince tablo yalnız o belgenin maddelerini belge sırasıyla gösterir; "Belge" düğmesi aynı
//  belgeyi seçili öğeye kaydırarak açar. Belge yoksa hiçbir şey çizilmez.
// ============================================================================
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import ViewSwitch from './ViewSwitch.jsx'
import Tooltip from '../ui/Tooltip.jsx'
import { projectPath } from '../../utils/routes.js'
import { tableToDocLink, writeDocView } from '../../utils/docTable.js'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import SearchSelect from './SearchSelect.jsx'

function Inner({ scope, selectedId, projectId }) {
  const { t } = useLang()
  const { currentUser } = useAuth()
  const navigate = useNavigate()
  if (!scope.documents.length) return null
  const selected = scope.active && scope.documents.find((d) => d.id === scope.docParam)
  const toDoc = () => {
    if (!scope.doc) return
    writeDocView(currentUser?.id ?? null, scope.doc.id, 'doc')
    const l = tableToDocLink({ docId: scope.doc.id, itemId: selectedId })
    navigate(`${projectPath(projectId, l.page)}?${l.search}`)
  }
  return (
    <div className="flex items-center gap-2" data-testid="doc-scope-bar">
      <label className="flex items-center gap-1.5 text-xs text-ui-text-3">
        <span>{t('nav2.view.docFilter')}</span>
        <Tooltip label={selected && `${selected.code} — ${selected.title}`}>
          <SearchSelect
            value={scope.active ? scope.docParam : ''}
            onChange={(e) => scope.setDoc(e.target.value)}
            data-testid="doc-scope-select"
            className="ui-focus h-8 max-w-[11rem] rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
          >
            <option value="">{t('nav2.view.allDocs')}</option>
            {scope.documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.title}
              </option>
            ))}
          </SearchSelect>
        </Tooltip>
      </label>
      {scope.active && (
        <ViewSwitch
          value="table"
          onChange={(v) => {
            if (v === 'doc') toDoc()
          }}
        />
      )}
    </div>
  )
}

export default function DocScopeBar(props) {
  return useInRouterContext() ? <Inner {...props} /> : null
}
