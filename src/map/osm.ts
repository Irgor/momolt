import type { LivePosition } from '../location/useGeolocation'

const DEFAULT_CENTER = {
  lat: 59.437,
  lon: 24.747,
}

export function buildEmbedUrl(center?: LivePosition): string {
  const lat = center?.latitude ?? DEFAULT_CENTER.lat
  const lon = center?.longitude ?? DEFAULT_CENTER.lon

  const delta = 0.03
  const left = lon - delta
  const right = lon + delta
  const top = lat + delta
  const bottom = lat - delta

  return `https://www.openstreetmap.org/export/embed.html?bbox=${left}%2C${bottom}%2C${right}%2C${top}&layer=mapnik&marker=${lat}%2C${lon}`
}
