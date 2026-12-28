import './actionMark.css'

// Only explicit outcomes replace the original glyph. Clearing "loading" alone
// cannot tell us whether the operation succeeded, failed or was cancelled.
export default function ActionMark({ state = 'idle', children }) {
  return (
    <span className="gx-action-mark" data-state={state} aria-hidden="true">
      <span className="gx-action-original">{children}</span>
      {/* Match Icons.jsx at the same rendered size (1.8 / 24 = 1.5 / 20). */}
      <svg
        width="16"
        height="16"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle className="gx-action-ring" cx="10" cy="10" r="7.4" pathLength="1" />
        <path className="gx-action-check" pathLength="1" d="M3 10.3 7.9 15.2 17 5" />
        <path className="gx-action-cross" pathLength="1" d="M5 5 15 15" />
        <path className="gx-action-cross" pathLength="1" d="M15 5 5 15" />
      </svg>
    </span>
  )
}
