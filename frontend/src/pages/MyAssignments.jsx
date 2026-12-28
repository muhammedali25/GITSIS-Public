// ============================================================================
//  MyAssignments.jsx  —  "Bana Atananlar": oturum acan PERSONELIN sorumlu
//  oldugu gereksinimler ve test senaryolari.
//
//  Sozlukteki "Assigned To" izlenebilirlik BAGI (terim <-> gereksinim) ile
//  ilgisi YOKTUR; burada listelenen, dogrudan bu kisiye verilmis islerdir.
//  Atama COKLUDUR: bir kayitta birden fazla sorumlu olabilir, kisi
//  atananlardan biriyse kayit onun kuyrugunda da gorunur.
//
//  RBAC: atama, kaydi PM'in acikca bu kisiye VERMESIDIR; bu yuzden liste
//  ayri bir izne baglanmaz — kisi kendi is kuyrugunu daima gorur. Satirdaki
//  DETAY (goz) aksiyonu ise diger sayfalardaki ile ayni 'read' iznine
//  baglidir, boylece izin matrisi tek kaynak olarak kalir. Yorum yazma da
//  ayni kapidan gecer: backend "kaydi OKUYABILEN yorum yazabilir" kuralini
//  uygular (bkz. comments.js assertCanComment), yani modali acabilen kisi
//  yorum da yazabilir.
//
//  Sayfa PM oturumunda menude GORUNMEZ (bkz. Sidebar.jsx): PM'in personel
//  kimligi yoktur, dolayisiyla kendisine atanmis is de olamaz.
// ============================================================================
import { useMemo, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { EmptyState } from '../components/ui/index.js'
import { IconCheckCircle } from '../components/common/Icons.jsx'
import EntityTable from '../components/common/EntityTable.jsx'
import ViewModal from '../components/common/ViewModal.jsx'
import { componentKeyOf } from '../utils/permissions.js'
import { buildLinkCounts } from '../utils/rowIndexes.js'
import { isAssignedTo } from '../utils/assignees.js'
import { buildVerificationIndex, verificationOf } from '../utils/verification.js'

export default function MyAssignments({ embedded = false }) {
  const { requirements, testCases, links = [] } = useApp()
  const { currentUser, can } = useAuth()
  const { t } = useLang()
  // Modal iki bolum tarafindan paylasilir; yorum sekmesi dogru varlik turunu
  // bilmek zorunda oldugu icin satirla birlikte tur de tasinir.
  const [viewTarget, setViewTarget] = useState(null) // { row, entityType } | null

  // Issue #97/A: atama User tabanli — kimlik her zaman kullanici id'sidir.
  const myId = currentUser?.id || null

  const byTextId = (a, b) => a.text_id.localeCompare(b.text_id, undefined, { numeric: true })
  // Coklu atama: kayitta atananlardan BIRI bu kisiyse is kuyruguna girer.
  const myRequirements = useMemo(
    () => (myId ? requirements.filter((r) => isAssignedTo(r, myId)).sort(byTextId) : []),
    [requirements, myId],
  )
  const myTests = useMemo(
    () => (myId ? testCases.filter((tc) => isAssignedTo(tc, myId)).sort(byTextId) : []),
    [testCases, myId],
  )

  const linkCounts = useMemo(() => buildLinkCounts(links), [links])
  const linkCountFor = (id) => linkCounts.get(id) || 0
  // Gereksinim sayfalariyla ayni kural (Issue #105): durum, DOGRULAYAN test
  // senaryolarinin sonucundan turetilir (bkz. utils/verification.js).
  const verificationIndex = useMemo(
    () => buildVerificationIndex(links, testCases, requirements),
    [links, testCases, requirements],
  )
  const verificationFor = (r) => verificationOf(verificationIndex, r.id)
  const canReadRequirement = (r) => can('read', componentKeyOf('requirement', r.type))
  const canReadTest = (tc) => can('read', componentKeyOf('test', tc.type))
  // Bu sayfa salt okunurdur: duzenleme/silme kendi sayfalarindan yapilir.
  const never = () => false

  const total = myRequirements.length + myTests.length
  // İşlerim sayfasında atanmış kayıt yoksa bölüm hiç çizilmez.
  if (embedded && total === 0) return null
  if (!myId) {
    return (
      <div className="space-y-3">
        <div className="gx-page-bar">
          <h2 className="text-base font-bold tracking-tight text-ui-text">{t('nav.myWork')}</h2>
        </div>
        <div className="card">
          <EmptyState icon={<IconCheckCircle size={32} />} title={t('myWork.empty')} />
        </div>
      </div>
    )
  }

  const section = (titleKey, rows, opts) => (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-ui-text">
        {t(titleKey)} <span className="font-normal text-ui-text-2">{rows.length}</span>
      </h3>
      {rows.length === 0 ? (
        <div className="card">
          <EmptyState icon={<IconCheckCircle size={32} />} title={t('myWork.empty')} />
        </div>
      ) : (
        <EntityTable
          rows={rows}
          columns={['type', 'field', 'status', 'links']}
          linkCountFor={linkCountFor}
          canEditRow={never}
          canDeleteRow={never}
          canManageLinksRow={never}
          {...opts}
        />
      )}
    </div>
  )

  const Root = embedded ? 'section' : 'div'
  return (
    <Root data-testid={embedded ? 'work-assigned' : undefined} className="space-y-3">
      <div className={embedded ? 'flex items-center gap-2 pt-3' : 'gx-page-bar'}>
        <h2 className="text-base font-bold tracking-tight text-ui-text">{t('nav.myWork')}</h2>
        <p className="gx-page-count text-[13px] text-ui-text-2">
          <span data-testid="mywork-total">{total}</span> {t('myWork.records')}
        </p>
      </div>

      {section('myWork.requirements', myRequirements, {
        attributeEntityType: 'requirement',
        statusLabel: t('tbl.th.verification'),
        verificationFor,
        onView: (r) =>
          canReadRequirement(r) ? setViewTarget({ row: r, entityType: 'requirement' }) : null,
      })}

      {section('myWork.tests', myTests, {
        attributeEntityType: 'testcase',
        statusLabel: t('tbl.th.testResult'),
        onView: (tc) =>
          canReadTest(tc) ? setViewTarget({ row: tc, entityType: 'testcase' }) : null,
      })}

      {/* Aciklama salt okunur (duzenleme kendi sayfasindan yapilir), ancak
          YORUM sekmesi acilir: atanan kisi kayda sorulani okuyup cevap
          yazabilsin. Gereksinimlerde durum rozeti gizlenir — orada durum
          kaydin kendisinden degil, DOGRULAYAN testten turetilir. */}
      <ViewModal
        open={Boolean(viewTarget)}
        row={viewTarget?.row || null}
        canWrite={false}
        showStatus={viewTarget?.entityType !== 'requirement'}
        showVerification={viewTarget?.entityType === 'requirement'}
        commentEntityType={viewTarget?.entityType || null}
        baselineEntityType={viewTarget?.entityType || null}
        approvalEntityType={viewTarget?.entityType || null}
        onClose={() => setViewTarget(null)}
      />
    </Root>
  )
}
