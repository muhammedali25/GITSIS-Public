// Six original portraits. Shapes use local coordinates around the centre of each gate seal.
const portraits = [
  ['#ffcfad', '#d98e71', '#422837', '#ae96ff', '#644bc9'],
  ['#ba7350', '#844732', '#241d27', '#67d7ec', '#1866a3'],
  ['#f4b38b', '#c47956', '#262836', '#f7b968', '#b45233'],
  ['#ce845d', '#985234', '#2f2031', '#6ed7cb', '#156f79'],
  ['#ebaf85', '#bc6f4c', '#48312e', '#c0d3ff', '#3e60b0'],
  ['#ffcfaa', '#d28b60', '#613e31', '#fb97ab', '#aa456f'],
]

export function GuidePortrait({ index }) {
  const [skin, shadow, hair, coat, lapel] = portraits[index]
  const glasses = index === 0 || index === 3
  const helmet = index === 2 || index === 4
  return (
    <g aria-hidden="true">
      <circle r="30" fill="#0b1830" stroke={coat} strokeOpacity=".5" />
      <circle r="26" fill={coat} opacity=".18" />
      <g transform={index > 2 ? 'scale(-1 1)' : undefined}>
        {index === 0 && <path fill={hair} d="M-15 6Q-22-20-5-22Q15-25 13 5L5 12Z" />}
        {index === 5 && <circle cx="-11" cy="-17" r="8.5" fill={hair} />}
        {index === 3 && <path d="M-11 7C-32-5-15-28-7-22C6-31 20-18 12-2L8 6" fill={hair} />}
        <path d="M-22 17Q-21 8-6 6H6Q20 7 22 17Q2 38-22 17Z" fill={coat} />
        <path d="M-6 6H6L3 25H-1Z" fill="#f4fbff" />
        <path d="M-4 0H6V8Q3 13-4 8Z" fill={shadow} />
        <path d="M-6 6L0 27L-12 14L-9 12L-13 9ZM7 6L2 26L12 14L10 12L12 8Z" fill={lapel} />
        <path d="M-21 17Q-20 12-16 11L-13 22Z" fill="#fff" opacity=".24" />
        <rect x="-15" y="15" width="9" height="6" rx="1.6" fill="#fafafa" />
        <path d="M-13 17H-9M-13 19H-10" stroke={lapel} strokeWidth="1.2" />
        <path
          fill={skin}
          d="M-10-9Q-10-22 3-20Q13-20 12-7L13-4Q11 4 5 6Q-4 7-8-1Q-13-1-13-6Q-13-9-10-9Z"
        />
        <path fill={shadow} opacity=".5" d="M-10-10L-5-7Q-4 4 6 6Q-5 8-9-2Q-12-2-12-6L-9-5Z" />
        <path
          fill={hair}
          d={
            index % 2
              ? 'M-11-8Q-17-19-7-22Q3-26 12-21Q16-21 12-13Q7-12-5-15L-7-7Z'
              : 'M-11-8Q-14-24 1-23Q12-25 14-12Q7-13 4-18Q2-12-7-12L-8-6Z'
          }
        />
        {index === 1 && <path fill={hair} d="M-7-6Q-2 1 4 1L11-1Q8 9 0 6Q-6 5-7-6Z" />}
        <path d="M0-7V-6M8-7V-6" stroke="#2a2130" strokeWidth="1.9" strokeLinecap="round" />
        <path
          d="M3 0Q5 1.5 7 0"
          stroke={index === 1 ? '#fff' : '#8d4840'}
          fill="none"
          strokeLinecap="round"
        />
        {glasses && (
          <g stroke="#20304e" strokeWidth="1.4" fill="none">
            <rect x="-4.5" y="-9.5" width="7.5" height="6.1" rx="2.3" />
            <rect x="5.3" y="-9.5" width="6.8" height="6.1" rx="2.3" />
            <path d="M3-8H5.3M-5-8L-9-9" />
          </g>
        )}
        {helmet && (
          <g>
            <path d="M-13-13Q-13-25 0-25Q12-25 14-14L17-12H-13Z" fill="#ffbf51" />
            <path d="M-5-15Q-5-24 0-25L4-25L3-15" fill="#ffde78" />
            <path d="M-13-13H17" stroke="#ffe989" strokeWidth="3.2" strokeLinecap="round" />
          </g>
        )}
      </g>
      <circle cx="21" cy="17" r="9.5" fill="#72ebc5" stroke="#142139" strokeWidth="2" />
      <path
        d="M17 17L20 20L25 14"
        fill="none"
        stroke="#0b3e42"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  )
}
