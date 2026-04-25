import { useCallback, useEffect, useRef, useState } from 'react'

export type GeolocationStatus =
  | 'idle'
  | 'requesting'
  | 'granted'
  | 'denied'
  | 'unsupported'
  | 'error'

export interface LivePosition {
  latitude: number
  longitude: number
  accuracy: number
  speedMps: number | null
  heading: number | null
  timestamp: number
}

interface UseGeolocationResult {
  status: GeolocationStatus
  position: LivePosition | null
  errorMessage: string | null
  requestAndWatch: () => void
  stopWatching: () => void
  setSimulatedPosition: (position: LivePosition | null) => void
  pauseLiveUpdates: () => void
  resumeLiveUpdates: () => void
}

interface UseGeolocationOptions {
  onGranted?: () => void
  onBlocked?: (reasonMessage?: string) => void
}

function mapPosition(p: GeolocationPosition): LivePosition {
  return {
    latitude: p.coords.latitude,
    longitude: p.coords.longitude,
    accuracy: p.coords.accuracy,
    speedMps: p.coords.speed ?? null,
    heading: p.coords.heading ?? null,
    timestamp: p.timestamp,
  }
}

export function useGeolocation(
  options: UseGeolocationOptions = {},
): UseGeolocationResult {
  const [status, setStatus] = useState<GeolocationStatus>('idle')
  const [position, setPosition] = useState<LivePosition | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const watchIdRef = useRef<number | null>(null)
  const liveUpdatesPausedRef = useRef(false)

  const stopWatching = useCallback(() => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
    liveUpdatesPausedRef.current = false
  }, [])

  const pauseLiveUpdates = useCallback(() => {
    liveUpdatesPausedRef.current = true
  }, [])

  const resumeLiveUpdates = useCallback(() => {
    liveUpdatesPausedRef.current = false
  }, [])

  const requestAndWatch = useCallback(() => {
    if (!window.isSecureContext) {
      const reason =
        'GPS needs HTTPS (or localhost). Open this app via a secure URL.'
      setStatus('error')
      setErrorMessage(reason)
      options.onBlocked?.(reason)
      return
    }

    if (!('geolocation' in navigator)) {
      const reason = 'Geolocation is not supported on this device/browser.'
      setStatus('unsupported')
      setErrorMessage(reason)
      options.onBlocked?.(reason)
      return
    }

    setStatus('requesting')
    setErrorMessage(null)

    watchIdRef.current = navigator.geolocation.watchPosition(
      (nextPosition) => {
        if (liveUpdatesPausedRef.current) {
          return
        }
        setPosition(mapPosition(nextPosition))
        setStatus((current) => {
          if (current !== 'granted') {
            options.onGranted?.()
          }
          return 'granted'
        })
        setErrorMessage(null)
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          const reason =
            'Location permission denied. Enable location for this site and retry.'
          setStatus('denied')
          setErrorMessage(reason)
          options.onBlocked?.(reason)
          return
        }

        const reason =
          'Unable to read GPS position right now. Please check location services.'
        setStatus('error')
        setErrorMessage(reason)
        options.onBlocked?.(reason)
      },
      {
        enableHighAccuracy: true,
        maximumAge: 1000,
        timeout: 10000,
      },
    )
  }, [options])

  useEffect(() => stopWatching, [stopWatching])

  const setSimulatedPosition = useCallback((next: LivePosition | null) => {
    setPosition(next)
    if (next) {
      setStatus('granted')
      setErrorMessage(null)
    }
  }, [])

  return {
    status,
    position,
    errorMessage,
    requestAndWatch,
    stopWatching,
    setSimulatedPosition,
    pauseLiveUpdates,
    resumeLiveUpdates,
  }
}
