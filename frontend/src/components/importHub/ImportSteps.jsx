import { IconUpload, IconList, IconEye, IconCheckCircle, IconCheck } from '../common/Icons.jsx'
import '../../styles/interactionDetails.css'

const four = [IconUpload, IconList, IconEye, IconCheckCircle]
const three = [IconUpload, IconEye, IconCheckCircle]

// Display the wizard's actual state. No jumping past validation by clicking a step.
export default function ImportSteps({ labels, current, label }) {
  return (
    <ol
      aria-label={label}
      className="gx-import-steps flex min-w-0 flex-wrap items-center gap-2 text-[13px] max-sm:order-last max-sm:basis-full"
    >
      {labels.map((name, i) => {
        const active = current === i
        const Icon = i < current ? IconCheck : (labels.length === 4 ? four : three)[i]
        return (
          <li
            key={i}
            title={name}
            aria-current={active ? 'step' : undefined}
            className={
              'relative flex items-center gap-1.5 ' +
              (active ? 'font-bold text-ui-text' : 'text-ui-text-3')
            }
          >
            <span className="gx-import-token" data-done={i < current} aria-hidden="true">
              <span
                key={i < current ? 'done' : active ? 'active' : 'future'}
                className="gx-import-step"
              >
                <Icon size={15} />
              </span>
            </span>
            <span className={active ? '' : 'max-sm:sr-only'}>{name}</span>
            {i < labels.length - 1 && (
              <span aria-hidden="true" className="gx-import-line" data-done={i < current} />
            )}
          </li>
        )
      })}
    </ol>
  )
}
