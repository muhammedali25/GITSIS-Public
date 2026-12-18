import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  ProjectSettingsPage.jsx — TEK "Proje ayarları" sayfası (Aşama 2b-3, Y-6 + Y-7).
//  V3 (görev tanımı 26 §13): günlük sekmeler ALTI tanedir — Genel · Üyeler ve roller · Belge tipleri
//  ve şablonlar · Onay ve imza · Uzman modüller · Tehlikeli bölge. Diğer sekmeler (Öznitelikler, Konu
//  alanları, Menü, Tutarlılık, Veri modeli, Yaşam döngüsü, Yazım kalitesi, Tehlike / risk, Bağlantılar,
//  Denetim hedefleri) yalnız ilgili uzman modül açıkken görünür (utils/expertModules.js
//  `MODULE_OF_SETTINGS_TAB`). `?tab=` ile AÇIKÇA istenen sekme, modülü kapalı olsa da gösterilir
//  (adres çalışmaya devam eder; ör. Genel Bakış'taki tutarlılık özeti bağlantısı).
//  Her sekme altındaki özellik bugün nasıl yetkilendiriliyorsa AYNEN öyle görünür (proje lideri /
//  manage_fields / manage_documents); izinsiz ya da bilinmeyen sekme ilk görünür sekmeye düşer.
//  Sunucu yetkiyi yine kendisi uygular.
//  Erişilebilirlik: WAI-ARIA sekmeler (ok tuşları, Home/End); devre dışı sekme atlanır.
// ============================================================================
import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import DocumentClassSettings from './DocumentClassSettings.jsx'
import { DEFAULT_DOCUMENT_CLASSES } from '../../context/documentClassification.js'
import { useProject } from '../../context/ProjectContext.jsx'
import { Button, EmptyState, Tabs, tabPanelProps } from '../../components/ui/index.js'
import PrefixModal from '../../components/tree/PrefixModal.jsx'
import { setCodePrefix } from '../../services/dataService.js'
import NavManager from '../../components/layout/NavManager.jsx'
import AttributeManager from '../../components/requirements/AttributeManager.jsx'
import FieldManager from '../../components/requirements/FieldManager.jsx'
import { MembersPanel } from '../../components/projects/MembersModal.jsx'
import ApprovalPolicyCard from '../../components/common/ApprovalPolicyCard.jsx'
import ChangePolicyCard from '../../components/changes/ChangePolicyCard.jsx'
import SignatureRolesEditor from '../../components/baselines/SignatureRolesEditor.jsx'
import useReveal from '../../hooks/useReveal.js'
import '../../styles/motion-shell.css'
import HierarchyCheckCard from '../../components/common/HierarchyCheckCard.jsx'
import PartNoCheckCard from '../../components/common/PartNoCheckCard.jsx'
import { useDocumentTypes } from '../../components/spec/useSpecResources.js'
import useExpertModules from '../../hooks/useExpertModules.js'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import { confirmLeave, hasUnsavedChanges } from '../../utils/unsavedChanges.js'
import { MODULE_OF_SETTINGS_TAB } from '../../utils/expertModules.js'
import ExpertModulesTab from './ExpertModulesTab.jsx'
import ProjectActionsTab from './ProjectActionsTab.jsx'

const DocumentTypesPage = lazy(() => import('../chain/DocumentTypesPage.jsx'))
const DataModelTab = lazy(() => import('./dataModel/DataModelTab.jsx'))
const QualitySettingsTab = lazy(() => import('./QualitySettingsTab.jsx'))
const LifecycleTab = lazy(() => import('./lifecycle/LifecycleTab.jsx'))
const HazardSettingsTab = lazy(() => import('./hazards/HazardSettingsTab.jsx'))
const AuditObjectiveSettings = lazy(() => import('../auditPackages/AuditObjectiveSettings.jsx'))
const IntegrationsTab = lazy(() => import('./integrations/IntegrationsTab.jsx'))

/**
 * Sekme tanımları: key, labelKey, görünürlük (izin) ve devre dışı mı.
 * `modules`: { <modül>: boolean } — verilmezse (yalıtılmış kullanım) hiçbir sekme modüle göre gizlenmez.
 * `requested`: adreste açıkça istenen sekme; modülü kapalı olsa da listede kalır.
 */
export function settingsTabs({ isProjectLead, can, modules = null, requested = null }) {
  const lead = Boolean(isProjectLead)
  const fields = Boolean(can('manage_fields'))
  const docs = Boolean(can('manage_documents'))
  const any = lead || fields || docs || Boolean(can('manage_data_model'))
  const moduleOn = (key) => {
    const mod = MODULE_OF_SETTINGS_TAB[key]
    return !mod || !modules || modules[mod] === true || key === requested
  }
  return [
    { key: 'general', visible: any },
    { key: 'members', visible: lead },
    { key: 'doctypes', labelKey: 'sn.set.tab.doctypes', visible: docs },
    { key: 'approval', labelKey: 'sn.set.tab.approval', visible: lead },
    // Uzman modüller: aç / kapa kullanıcının kendi görünümüdür (tarayıcıda saklanır); her üye görür.
    { key: 'modules', labelKey: 'sn.set.tab.modules', visible: true },
    { key: 'attrs', visible: fields },
    { key: 'fields', visible: fields },
    { key: 'menu', visible: lead },
    { key: 'consistency', visible: any },
    // Veri modeli: her proje üyesi okuyabilir (salt okunur); değiştirmek manage_data_model ister.
    { key: 'datamodel', visible: true },
    // Adım 10 / 5b: yaşam döngüsü; her üye okur (salt okunur), değiştirmek manage_data_model ister.
    { key: 'lifecycle', visible: true },
    // Aşama 6: yazım kalitesi kuralları; her üye okur, değiştirmek proje yürütücüsüne aittir.
    { key: 'quality', visible: true },
    // Adım 10 (İP-9.7): tehlike / risk modülü; her üye okur, açma / kapama / ayar proje lideri ya da manage_data_model.
    { key: 'hazards', visible: true },
    // Adım 11: dış sistem bağlamaları (OpenProject); her üye okur (salt okunur), yönetmek proje liderine aittir.
    { key: 'integrations', visible: true },
    { key: 'audit-objectives', labelKey: 'auditPackage.catalog', visible: Boolean(can('read')) },
    { key: 'danger', visible: lead },
  ].filter((x) => x.visible && moduleOn(x.key))
}

function Card({ id, title, desc, children, action }) {
  const [ref, shown] = useReveal()
  return (
    <section
      ref={ref}
      data-testid={`setting-${id}`}
      data-in={shown ? 'true' : 'false'}
      aria-labelledby={`set-${id}`}
      className="sx-reveal rounded-lg border border-ui-line bg-ui-surface p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <HeadingHelp title={title} help={desc}>
            <h2 id={`set-${id}`} className="text-sm font-bold text-ui-text">
              {title}
            </h2>
          </HeadingHelp>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

const PROFILE_KEYS = ['general', 'do178c', 'empty']
const profileName = (t, key) => (PROFILE_KEYS.includes(key) ? t(`chain.proj.profile.${key}`) : key)

function GeneralTab({ project, isProjectLead }) {
  const { t } = useLang()
  const { renameProject, refreshProjects } = useProject()
  const [prefixOpen, setPrefixOpen] = useState(false)
  const [classDraft, setClassDraft] = useState(null)
  const policy = project?.documentClassification ?? DEFAULT_DOCUMENT_CLASSES
  const classChanged =
    Boolean(classDraft) &&
    (classDraft.defaultLevel !== policy.defaultLevel ||
      classDraft.levels.join() !== policy.levels.join())
  const { requirements } = useApp()
  // Önizleme için projedeki ilk gerçek kimlik.
  const sampleId = requirements?.find((r) => r.text_id)?.text_id || null
  const { profile } = useDocumentTypes(project?.id, true)
  const [name, setName] = useState(project?.name || '')
  const [description, setDescription] = useState(project?.description || '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const dirty =
    classChanged ||
    name.trim() !== (project?.name || '') ||
    description !== (project?.description || '')
  useUnsavedGuard({ open: isProjectLead, dirty })
  const save = async (e) => {
    e.preventDefault()
    if (busy || !dirty || !name.trim()) return
    setBusy(true)
    setMsg(null)
    try {
      await renameProject(project.id, {
        name: name.trim(),
        description,
        ...(classChanged ? { documentClassification: classDraft } : {}),
      })
      setClassDraft(null)
      setMsg({ ok: true, text: t('nav2.set.general.saved') })
    } catch (err) {
      setMsg({ ok: false, text: err?.message || t('nav2.set.general.error') })
    } finally {
      setBusy(false)
    }
  }
  const row = (k, v, testId) => (
    <div className="flex flex-wrap gap-x-2 text-[13px]">
      <dt className="w-44 shrink-0 font-semibold text-ui-text-2">{k}</dt>
      <dd data-testid={testId} className="min-w-0 break-words text-ui-text">
        {v || '—'}
      </dd>
    </div>
  )
  return (
    <div className="space-y-3">
      <Card id="general" title={t('nav2.set.general.title')} desc={t('nav2.set.general.desc')}>
        {isProjectLead ? (
          <form onSubmit={save} onChange={() => setMsg(null)} className="mt-3 space-y-3">
            <label className="block text-xs font-semibold text-ui-text-2">
              {t('proj.name')}
              <input
                value={name}
                disabled={busy}
                onChange={(e) => setName(e.target.value)}
                data-testid="general-name"
                maxLength={200}
                className="ui-focus mt-1 h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
              />
            </label>
            <label className="block text-xs font-semibold text-ui-text-2">
              {t('proj.desc')}
              <textarea
                value={description}
                disabled={busy}
                onChange={(e) => setDescription(e.target.value)}
                data-testid="general-description"
                rows={3}
                maxLength={2000}
                className="ui-focus mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
              />
            </label>
            <DocumentClassSettings
              value={classDraft ?? policy}
              onChange={setClassDraft}
              disabled={busy}
            />
            <div className="flex items-center gap-3">
              <Button
                type="submit"
                variant="primary"
                disabled={!dirty || !name.trim()}
                loading={busy}
                data-testid="general-save"
              >
                {t('nav2.set.general.save')}
              </Button>
              {msg && (
                <span
                  role={msg.ok ? 'status' : 'alert'}
                  className={`text-[13px] ${msg.ok ? 'text-ui-ok' : 'text-ui-err'}`}
                >
                  {msg.text}
                </span>
              )}
            </div>
          </form>
        ) : (
          <dl className="mt-3 space-y-1">
            {row(t('proj.name'), project?.name, 'general-name-ro')}
            {row(t('proj.desc'), project?.description)}
          </dl>
        )}
        <dl className="mt-4 space-y-1 border-t border-ui-line pt-3">
          {row(t('proj.codePrefix'), project?.codePrefix, 'general-prefix')}
          {isProjectLead && (
            <Button size="sm" onClick={() => setPrefixOpen(true)} data-testid="general-prefix-edit">
              {t('proj.prefix.change')}
            </Button>
          )}
          {row(
            t('chain.dt.profile'),
            profileName(
              t,
              typeof profile === 'string' ? profile : profile?.key || project?.profile,
            ),
            'general-profile',
          )}
          {row(t('nav2.set.general.partNo'), project?.partNoFormat)}
        </dl>
      </Card>
      <PrefixModal
        open={prefixOpen}
        currentPrefix={project?.codePrefix || ''}
        sampleTextId={sampleId}
        onClose={() => setPrefixOpen(false)}
        onSubmit={async (prefix, migrate) => {
          await setCodePrefix(project.id, prefix, migrate)
          await refreshProjects()
        }}
      />
    </div>
  )
}

function ListCard({ id, title, desc, items, empty, actionLabel, onManage, testId }) {
  return (
    <Card
      id={id}
      title={title}
      desc={desc}
      action={
        <Button onClick={onManage} data-testid={testId}>
          {actionLabel}
        </Button>
      }
    >
      {items.length === 0 ? (
        <p className="mt-3 text-[13px] text-ui-text-3">{empty}</p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-1.5" data-testid={`${id}-list`}>
          {items.map((x) => (
            <li
              key={x.key}
              className="rounded border border-ui-line bg-ui-surface-2 px-2 py-0.5 text-xs text-ui-text-2"
            >
              {x.label}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export default function ProjectSettingsPage() {
  const { can, isProjectLead } = useAuth()
  const { t } = useLang()
  const { activeProject } = useProject()
  const app = useApp()
  const [params, setParams] = useSearchParams()
  const [navMgr, setNavMgr] = useState(false)
  const [attrMgr, setAttrMgr] = useState(false)
  const [fieldMgr, setFieldMgr] = useState(false)

  const requested = params.get('tab')
  const { map: modules, scoped } = useExpertModules(activeProject?.id)
  const tabs = useMemo(
    () => settingsTabs({ isProjectLead, can, modules: scoped ? modules : null, requested }),
    [isProjectLead, can, modules, scoped, requested],
  )
  const current =
    tabs.find((x) => x.key === requested && !x.disabled) || tabs.find((x) => !x.disabled)
  const setTab = async (key) => {
    if (key === current?.key) return
    if (hasUnsavedChanges() && !(await confirmLeave())) return
    setParams(
      (p) => {
        const n = new URLSearchParams(p)
        n.set('tab', key)
        return n
      },
      { replace: true },
    )
  }

  // Sekme şeridi taşarsa (çok sekme) seçili sekme görünür alana kaydırılır (anlık, animasyonsuz).
  const currentKey = current?.key
  useEffect(() => {
    document
      .querySelector(`[data-testid="settings-tab-${currentKey}"]`)
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [currentKey])

  if (!tabs.length)
    return (
      <div className="mx-auto max-w-3xl space-y-3" data-testid="project-settings-page">
        <div className="gx-page-bar">
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('settings.title')}</h1>
        </div>
        <EmptyState title={t('settings.none')} />
      </div>
    )

  const attrItems = (app.attributeDefs || []).map((d) => ({ key: d.key || d.id, label: d.label }))
  const fieldItems = (app.fields || []).map((f) => ({
    key: f.id || f.name || String(f),
    label: f.name || f.label || String(f),
  }))

  let body
  switch (current?.key) {
    case 'general':
      body = (
        <GeneralTab key={activeProject?.id} project={activeProject} isProjectLead={isProjectLead} />
      )
      break
    case 'members':
      body = <MembersPanel open project={activeProject} />
      break
    case 'approval':
      body = (
        <div className="space-y-4">
          <ApprovalPolicyCard />
          <ChangePolicyCard />
          <SignatureRolesEditor />
        </div>
      )
      break
    case 'modules':
      body = <ExpertModulesTab projectId={activeProject?.id} />
      break
    case 'doctypes':
      body = (
        <Suspense fallback={<p className="text-sm text-ui-text-3">{t('app.loading')}</p>}>
          <DocumentTypesPage />
        </Suspense>
      )
      break
    case 'attrs':
      body = (
        <ListCard
          id="attrs"
          title={t('settings.attrs.title')}
          desc={t('settings.attrs.desc')}
          items={attrItems}
          empty={t('nav2.set.attrs.empty')}
          actionLabel={t('attr.manage')}
          onManage={() => setAttrMgr(true)}
          testId="settings-open-attrs"
        />
      )
      break
    case 'fields':
      body = (
        <ListCard
          id="fields"
          title={t('settings.fields.title')}
          desc={t('settings.fields.desc')}
          items={fieldItems}
          empty={t('nav2.set.fields.empty')}
          actionLabel={t('field.manage')}
          onManage={() => setFieldMgr(true)}
          testId="settings-open-fields"
        />
      )
      break
    case 'menu':
      body = (
        <Card
          id="menu"
          title={t('settings.menu.title')}
          desc={t('settings.menu.desc')}
          action={
            <Button onClick={() => setNavMgr(true)} data-testid="settings-open-menu">
              {t('nav.manageMenu')}
            </Button>
          }
        />
      )
      break
    case 'consistency':
      body = (
        <div className="space-y-4">
          <HierarchyCheckCard />
          <PartNoCheckCard />
        </div>
      )
      break
    case 'datamodel':
      body = (
        <Suspense fallback={<p className="text-sm text-ui-text-3">{t('app.loading')}</p>}>
          <DataModelTab key={activeProject?.id} />
        </Suspense>
      )
      break
    case 'lifecycle':
      body = (
        <Suspense fallback={<p className="text-sm text-ui-text-3">{t('app.loading')}</p>}>
          <LifecycleTab key={activeProject?.id} />
        </Suspense>
      )
      break
    case 'quality':
      body = (
        <Suspense fallback={<p className="text-sm text-ui-text-3">{t('app.loading')}</p>}>
          <QualitySettingsTab key={activeProject?.id} />
        </Suspense>
      )
      break
    case 'hazards':
      body = (
        <Suspense fallback={<p className="text-sm text-ui-text-3">{t('app.loading')}</p>}>
          <HazardSettingsTab key={activeProject?.id} />
        </Suspense>
      )
      break
    case 'integrations':
      body = (
        <Suspense fallback={<p className="text-sm text-ui-text-3">{t('app.loading')}</p>}>
          <IntegrationsTab key={activeProject?.id} />
        </Suspense>
      )
      break
    case 'audit-objectives':
      body = (
        <Suspense fallback={<p className="text-sm text-ui-text-3">{t('app.loading')}</p>}>
          <AuditObjectiveSettings projectId={activeProject?.id} />
        </Suspense>
      )
      break
    case 'danger':
      body = <ProjectActionsTab project={activeProject} />
      break
    default:
      break
  }

  return (
    <div className="mx-auto max-w-6xl space-y-3" data-testid="project-settings-page">
      <div className="gx-page-bar">
        <HeadingHelp title={t('settings.title')} help={t('settings.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('settings.title')}</h1>
        </HeadingHelp>
        <Tabs
          idPrefix="pset"
          ariaLabel={t('nav2.set.tabs')}
          value={current?.key}
          onChange={setTab}
          testIdPrefix="settings-tab-"
          variant="segment"
          className="min-w-0 max-w-full flex-1 basis-48 overflow-x-auto [&>button]:shrink-0"
          tabs={tabs.map((x) => ({
            key: x.key,
            disabled: x.disabled,
            label: t(x.labelKey || `nav2.set.tab.${x.key}`),
            content: x.disabled ? (
              <>
                {t(x.labelKey || `nav2.set.tab.${x.key}`)}
                <span className="ml-1.5 rounded bg-ui-surface-3 px-1 text-xs font-semibold uppercase text-ui-text-3">
                  {t('nav2.set.soon')}
                </span>
              </>
            ) : undefined,
          }))}
        />
      </div>
      <div {...tabPanelProps('pset', current?.key)} className="pt-2 outline-none">
        {body}
      </div>

      <NavManager open={navMgr} onClose={() => setNavMgr(false)} />
      <AttributeManager open={attrMgr} onClose={() => setAttrMgr(false)} />
      <FieldManager open={fieldMgr} onClose={() => setFieldMgr(false)} />
    </div>
  )
}
