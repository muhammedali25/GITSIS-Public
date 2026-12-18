// ============================================================================
//  useRoleNames.js — Proje rolü anahtarı -> görünen ad (GET /roles). Yüklenemezse anahtar gösterilir.
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import { listRoles } from '../../services/dataService.js'
import { roleDisplayName } from '../../utils/roles.js'
import { useLang } from '../../context/LanguageContext.jsx'

export default function useRoleNames() {
  const { t } = useLang()
  const [roles, setRoles] = useState([])
  useEffect(() => {
    let alive = true
    listRoles()
      .then((r) => alive && Array.isArray(r) && setRoles(r))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  const roleName = useMemo(() => {
    const m = new Map(roles.map((r) => [r.key, r.name]))
    return (key) => roleDisplayName(key, m.get(key), t) || key
  }, [roles, t])
  return { roles, roleName }
}
