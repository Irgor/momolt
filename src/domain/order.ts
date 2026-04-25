import { randomOffsetPoint, type Point } from '../utils/geo'

export interface DeliveryOrder {
  id: string
  businessName: string
  collectPoint: Point
  deliverPoint: Point
  payoutEur: number
  collectEtaSeconds: number
  deliveryEtaSeconds: number
}

const TALLINN_CENTER: Point = { lat: 59.437, lon: 24.747 }

const BUSINESSES = [
  'Mama Pasta',
  'Old Town Sushi',
  'Green Bowl Kitchen',
  'Rider Burger',
  'Nordic Wrap House',
  'Bike Pizza Co',
  'Kesklinn Grill',
  'Quick Noodles',
]

function randomBusinessName(): string {
  return BUSINESSES[Math.floor(Math.random() * BUSINESSES.length)]
}

function clampMinimumPayout(value: number): number {
  return Math.max(3, Number(value.toFixed(2)))
}

export function resolveTimeMultiplier(date = new Date()): number {
  const hours = date.getHours()
  const minutes = date.getMinutes()
  const nowMinutes = hours * 60 + minutes

  const lunchStart = 11 * 60
  const lunchEnd = 14 * 60
  const dinnerStart = 16 * 60
  const dinnerEnd = 19 * 60

  if (nowMinutes >= lunchStart && nowMinutes <= lunchEnd) {
    return 1.35
  }
  if (nowMinutes >= dinnerStart && nowMinutes <= dinnerEnd) {
    return 1.45
  }
  return 1
}

export function computePayoutEur(
  distanceKm: number,
  date = new Date(),
): number {
  const baseFee = 3
  const distanceFee = 1.5
  const multiplier = resolveTimeMultiplier(date)
  return clampMinimumPayout((baseFee + distanceKm * distanceFee) * multiplier)
}

/** Added per full 30s the rider finishes faster than expected total time. */
export const BONUS_EUR_PER_30_SECONDS_FASTER = 0.5

/** Hard cap on speed bonus per single completed order (EUR). */
export const MAX_ORDER_BONUS_EUR = 3

/**
 * Speed bonus from total order time delta vs expected (negative = faster).
 * Each full 30s faster earns {@link BONUS_EUR_PER_30_SECONDS_FASTER}, capped at
 * {@link MAX_ORDER_BONUS_EUR}.
 */
export function computeOrderBonusEur(deltaSeconds: number): number {
  if (deltaSeconds >= 0) {
    return 0
  }
  const fullBlocksFaster = Math.floor(Math.abs(deltaSeconds) / 30)
  const raw = fullBlocksFaster * BONUS_EUR_PER_30_SECONDS_FASTER
  return Number(Math.min(MAX_ORDER_BONUS_EUR, raw).toFixed(2))
}

export function generateMockOrder(userPosition?: Point): DeliveryOrder {
  const center = userPosition ?? TALLINN_CENTER
  const collectPoint = randomOffsetPoint(center, 1200)
  const deliverPoint = randomOffsetPoint(collectPoint, 2200)

  const collectEtaSeconds = 240 + Math.round(Math.random() * 360)
  const deliveryEtaSeconds = 360 + Math.round(Math.random() * 540)
  const totalDistanceKm = (collectEtaSeconds + deliveryEtaSeconds) / 360

  return {
    id: `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    businessName: randomBusinessName(),
    collectPoint,
    deliverPoint,
    payoutEur: computePayoutEur(totalDistanceKm),
    collectEtaSeconds,
    deliveryEtaSeconds,
  }
}
