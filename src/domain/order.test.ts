import {
  computeOrderBonusEur,
  computePayoutEur,
  generateMockOrder,
  MAX_ORDER_BONUS_EUR,
  resolveTimeMultiplier,
} from './order'

describe('order domain', () => {
  it('applies lunch multiplier', () => {
    const date = new Date('2026-01-01T11:30:00')
    expect(resolveTimeMultiplier(date)).toBe(1.35)
  })

  it('applies dinner multiplier', () => {
    const date = new Date('2026-01-01T17:15:00')
    expect(resolveTimeMultiplier(date)).toBe(1.45)
  })

  it('keeps minimum payout of 3 EUR', () => {
    const payout = computePayoutEur(0.1, new Date('2026-01-01T09:00:00'))
    expect(payout).toBeGreaterThanOrEqual(3)
  })

  it('generates a complete mock order', () => {
    const order = generateMockOrder()
    expect(order.id).toContain('ord-')
    expect(order.businessName.length).toBeGreaterThan(0)
    expect(order.payoutEur).toBeGreaterThanOrEqual(3)
    expect(order.collectEtaSeconds).toBeGreaterThan(0)
    expect(order.deliveryEtaSeconds).toBeGreaterThan(0)
  })

  it('computes bonus from full 30s faster blocks', () => {
    expect(computeOrderBonusEur(0)).toBe(0)
    expect(computeOrderBonusEur(10)).toBe(0)
    expect(computeOrderBonusEur(-29)).toBe(0)
    expect(computeOrderBonusEur(-30)).toBe(0.5)
    expect(computeOrderBonusEur(-60)).toBe(1)
  })

  it('caps order bonus at MAX_ORDER_BONUS_EUR', () => {
    expect(computeOrderBonusEur(-600)).toBe(MAX_ORDER_BONUS_EUR)
    expect(computeOrderBonusEur(-3600)).toBe(MAX_ORDER_BONUS_EUR)
  })
})
