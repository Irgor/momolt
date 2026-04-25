import type { LatLngExpression } from 'leaflet'

export const DEFAULT_ROUTING_BASE_URL = 'https://router.project-osrm.org'

export interface RouteSummary {
  distanceMeters: number
  durationSeconds: number
  points: LatLngExpression[]
}

interface OsrmRouteResponse {
  code: string
  routes: Array<{
    distance: number
    duration: number
    geometry: {
      coordinates: number[][]
    }
  }>
}

function toPolyline(coords: number[][]): LatLngExpression[] {
  return coords.map(([lon, lat]) => [lat, lon] as LatLngExpression)
}

export async function fetchRoute(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  signal?: AbortSignal,
): Promise<RouteSummary> {
  const url = `${DEFAULT_ROUTING_BASE_URL}/route/v1/bike/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`

  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`Routing request failed with status ${response.status}`)
  }

  const payload = (await response.json()) as OsrmRouteResponse
  if (payload.code !== 'Ok' || payload.routes.length === 0) {
    throw new Error('No route returned by backend')
  }

  const route = payload.routes[0]
  return {
    distanceMeters: route.distance,
    durationSeconds: route.duration,
    points: toPolyline(route.geometry.coordinates),
  }
}

export async function fetchRouteWithRetry(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  options: {
    maxRetryWindowMs?: number
    retryDelayMs?: number
    signal?: AbortSignal
  } = {},
): Promise<RouteSummary> {
  const startedAt = Date.now()
  const maxRetryWindowMs = options.maxRetryWindowMs ?? 10000
  const retryDelayMs = options.retryDelayMs ?? 1500

  // Retry loop bounded by configured window.
  while (Date.now() - startedAt <= maxRetryWindowMs) {
    try {
      return await fetchRoute(from, to, options.signal)
    } catch (error) {
      if (Date.now() - startedAt > maxRetryWindowMs) {
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs))
    }
  }

  throw new Error('Routing retry window exhausted')
}
