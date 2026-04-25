export interface Point {
  lat: number
  lon: number
}

const EARTH_RADIUS_METERS = 6371000

function toRadians(value: number): number {
  return (value * Math.PI) / 180
}

export function distanceMeters(from: Point, to: Point): number {
  const dLat = toRadians(to.lat - from.lat)
  const dLon = toRadians(to.lon - from.lon)
  const lat1 = toRadians(from.lat)
  const lat2 = toRadians(to.lat)

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

  return EARTH_RADIUS_METERS * c
}

export function randomOffsetPoint(center: Point, radiusMeters: number): Point {
  const angle = Math.random() * 2 * Math.PI
  const distance = Math.random() * radiusMeters

  const dLat = (distance * Math.cos(angle)) / 111320
  const dLon =
    (distance * Math.sin(angle)) / (111320 * Math.cos(toRadians(center.lat)))

  return {
    lat: center.lat + dLat,
    lon: center.lon + dLon,
  }
}
