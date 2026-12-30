import { useState } from 'react'

// Transfer percentage is based on bytes, never elapsed time or document preparation.
export default function useTransferProgress() {
  const [progress, setProgress] = useState(null)
  const begin = () => {
    setProgress(null)
    return ({ loaded, total }) => {
      if (Number.isFinite(loaded) && Number.isFinite(total) && total > 0)
        setProgress(Math.max(0, Math.min(100, Math.floor((100 * loaded) / total))))
    }
  }
  return { progress, begin }
}
