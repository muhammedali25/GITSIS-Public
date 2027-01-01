// ============================================================================
//  AdminParts.jsx — Yönetim sayfalarının ortak parçaları: başlık satırındaki sayı ve ana iş,
//  uyarı satırı, sessiz satır düğmesi ve kendi içinde kayan liste kartı. Ölçüleri
//  styles/admin-shell.css içindedir.
// ============================================================================
import { BAR_ICONS } from '../components/common/actionIcons.js'
import { IconAlert, IconCheckCircle, IconInfo } from '../components/common/Icons.jsx'
import { Button } from '../components/ui/index.js'
import { useLang } from '../context/LanguageContext.jsx'
import { useThemeTraits } from '../utils/themeTraits.js'
import AdminSlot from './AdminSlot.jsx'

/** Başlığın yanındaki sayı: "23 kullanıcı", süzgeç varken "5 / 23 kullanıcı". */
export function AdminCount({ unit, shown, total, ...rest }) {
  const { t } = useLang()
  const text = total > 0 ? t(total === 1 ? `${unit}.one` : unit, { n: total }) : ''
  return (
    <AdminSlot name="count">
      <span
        aria-live="polite"
        aria-atomic="true"
        {...rest}
        className="gx-page-count whitespace-nowrap text-[13px] tabular-nums text-ui-text-2 empty:hidden max-sm:hidden"
      >
        {!text || shown == null || shown === total ? text : `${shown} / ${text}`}
      </span>
    </AdminSlot>
  )
}

/** Sayfanın ana işi, başlık satırındaki kümede. Simge kullanan temada mavi artı düğmesidir. */
export function AdminAction({ icon: Icon = BAR_ICONS.add, children, ...rest }) {
  return (
    <AdminSlot name="action">
      <Button variant="primary" data-icon-only="" {...rest}>
        <Icon size={17} />
        {children}
      </Button>
    </AdminSlot>
  )
}

const NOTE = {
  info: [IconInfo, 'text-ui-text-3'],
  ok: [IconCheckCircle, 'text-ui-ok'],
  warn: [IconAlert, 'text-ui-warn'],
  err: [IconAlert, 'text-ui-err'],
}

/**
 * Uyarı satırı: tema yüzeyi, ince kenar, simge ve düz yazı. Rengi yalnız simge taşır.
 * `inline`: kartın ya da pencerenin içinde, kendi kutusu olmadan.
 */
export function AdminNote({
  tone = 'warn',
  inline = false,
  action = null,
  className = '',
  children,
  ...rest
}) {
  const [Icon, color] = NOTE[tone]
  return (
    <div
      {...rest}
      className={`flex min-w-0 shrink-0 items-center gap-3 text-[13px] text-ui-text ${
        inline ? '' : 'card min-h-11 px-4 py-1.5'
      } ${className}`}
    >
      <span className="flex min-w-0 flex-1 items-start gap-2">
        <span aria-hidden="true" className={`flex h-5 shrink-0 items-center ${color}`}>
          <Icon size={16} />
        </span>
        <span className="min-w-0 flex-1 leading-5 [overflow-wrap:anywhere]">{children}</span>
      </span>
      {action}
    </div>
  )
}

/** Yükleniyor yazısı; hızlı yanıtta hiç görünmez. */
export function AdminLoading({ text = null }) {
  const { t } = useLang()
  return (
    <p className="gx-wait px-4 text-[13px] text-ui-text-3" role="status">
      {text || t('admin.loading')}
    </p>
  )
}

/** Form sayfasının iş çubuğu: solda durum, sağda düğmeler. Kartların altında tam genişliktedir. */
export function AdminFormBar({ status = null, children }) {
  return (
    <div className="card flex min-h-12 flex-wrap items-center justify-end gap-x-6 gap-y-2 py-2 pl-4 pr-2">
      <div className="min-w-0 flex-1 basis-60 text-[13px] text-ui-text-2">{status}</div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  )
}

/** Onay kutusu ve yazısı, 32 px'lik form satırlarıyla aynı boyda. */
export function AdminCheck({ children, className = '', ...rest }) {
  return (
    <label
      className={`flex min-h-8 cursor-pointer items-center gap-2 text-[13px] text-ui-text ${className}`}
    >
      <input type="checkbox" className="ui-focus h-4 w-4 shrink-0 accent-brand-600" {...rest} />
      <span className="min-w-0">{children}</span>
    </label>
  )
}

/** Satırdaki düğme zeminsizdir, üzerine gelince belirir. Simge kullanan temada adı satırı da söyler. */
export function RowButton({ icon: Icon, mark, label, name, className = '', ...rest }) {
  const { glyphs } = useThemeTraits()
  return (
    <button
      type="button"
      data-icon-only=""
      {...rest}
      aria-label={glyphs ? `${label}: ${name}` : rest['aria-label']}
      className={`btn-ghost shrink-0 whitespace-nowrap ${className}`}
    >
      {glyphs && (mark || <Icon size={16} />)}
      {label}
    </button>
  )
}

/** Liste kartı: kart sayfanın alt çizgisini geçmez, tablo ya da liste içinde kayar. */
export function AdminList({ className = '', children, ...rest }) {
  return (
    <div {...rest} className={`card gx-admin-list ${className}`}>
      <div className="gx-admin-scroll">{children}</div>
    </div>
  )
}
