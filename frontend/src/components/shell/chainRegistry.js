// ============================================================================
//  chainRegistry.js — Belge zinciri sayfalarının (src/shell/chainPages.js) KABUK
//  tarafındaki tek tüketicisi. Kabuk dosyaları (App.jsx, workspaces.js, ShellV2,
//  komut paleti) sayfaları BURADAN okur; yeni bir zincir sayfası eklemek için
//  yalnız `CHAIN_PAGES` listesine girdi eklemek yeter, kabuk dosyaları değişmez.
//
//  Girdi: { key, workspace, labelKey, Component, fill?, permission?, subKey?, ownTitle? }
//    key        URL sayfa anahtarı (/p/:projectId/:key)
//    workspace  workspaces.js çalışma alanı kimliği (specs, trace, review, ...)
//    labelKey   i18n anahtarı (ikincil gezinme + konum izi + sayfa başlığı)
//    Component  sayfa bileşeni (React.lazy olabilir; App Suspense ile sarar)
//    fill       true: sayfa tüm yüksekliği kullanır (bölünmüş panel)
//    permission { key, component? } — yoksa herkese görünür; izin yoksa ne gezinmede
//               çıkar ne de sayfa açılır (sunucu zaten 403 döner)
//    subKey     (isteğe bağlı) kabuğun çizdiği başlığın alt metni için i18n anahtarı
//    ownTitle   true: sayfa kendi h1'ini çizer, kabuk başlık çizmez
//    feature    (isteğe bağlı) modül anahtarı; yalnız modül açıkken gezinmede görünür (sayfa yine açılabilir)
//    hidden     true: gezinmede hiç görünmez (derin bağ takma adı)
//  Liste CANLI okunur (her çağrıda), böylece sonradan eklenen girdi de görünür.
// ============================================================================
import { CHAIN_PAGES } from '../../shell/chainPages.js'

/** Geçerli girdiler (key + workspace + labelKey + Component olanlar). */
export function chainEntries() {
  return (CHAIN_PAGES || []).filter(
    (e) => e && e.key && e.workspace && e.labelKey && (e.Component || e.component),
  )
}

export const chainPageOf = (key) => chainEntries().find((e) => e.key === key) || null
export const chainWorkspaceOf = (key) => chainPageOf(key)?.workspace || null

/** İzin kapısı: permission yoksa görünür; var ise `can(key, component)`. */
export function chainPageAllowed(entry, can) {
  if (!entry?.permission) return true
  const { key, component = null } = entry.permission
  return Boolean(can?.(key, component))
}

/**
 * Bir çalışma alanının (izinli) zincir sayfaları, kayıt sırasında. `feature` alanı olan girdi (örn. 'hazards')
 * yalnız `features[feature]` doğruysa listelenir (isteğe bağlı modüller; kapalıyken gezinmede görünmez).
 */
export function chainPagesOf(workspaceId, can, features = {}) {
  return chainEntries().filter(
    (e) =>
      e.workspace === workspaceId &&
      chainPageAllowed(e, can) &&
      (!e.feature || features?.[e.feature] === true),
  )
}
