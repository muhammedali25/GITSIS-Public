/** Kabuk gelmeden önceki tam ekran bekleyiş: ardışık aşamalar aynı görünür, kısa sürende belirmez. */
export default function BootScreen({ children }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className="gx-boot flex h-screen items-center justify-center bg-ui-bg"
    >
      <div className="gx-wait flex flex-col items-center gap-3 text-sm text-ui-text-2">
        <span
          aria-hidden="true"
          className="h-6 w-6 animate-spin rounded-full border-2 border-ui-line border-t-ui-accent"
        />
        {children}
      </div>
    </div>
  )
}
