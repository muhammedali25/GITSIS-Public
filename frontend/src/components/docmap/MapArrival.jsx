import { useState } from 'react'
import { useInRouterContext, useLocation } from 'react-router-dom'
import { pendingArrival } from './mapArrival.js'
import { useMapArrival } from './useMapArrival.js'

function Arrival(props) {
  useMapArrival(props)
  return null
}

function RoutedArrival(props) {
  const location = useLocation()
  const [entry] = useState(() => pendingArrival(location))
  return entry ? <Arrival {...props} entry={entry} locationKey={location.key} /> : null
}

// Standalone canvases and direct links need neither a transfer nor a reader subscription.
export default function MapArrival(props) {
  return useInRouterContext() ? <RoutedArrival {...props} /> : null
}
