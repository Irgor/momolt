import {
  initialDeliveryState,
  transitionDeliveryState,
  type DeliveryStateMachineState,
} from './stateMachine'

function walkToOrderComplete(orderId = 'order-1'): DeliveryStateMachineState {
  let state = transitionDeliveryState(initialDeliveryState, {
    type: 'GO_ONLINE',
  })
  state = transitionDeliveryState(state, { type: 'RECEIVE_ORDER', orderId })
  state = transitionDeliveryState(state, { type: 'ACCEPT_ORDER' })
  state = transitionDeliveryState(state, { type: 'PICKUP_CONFIRMED' })
  return transitionDeliveryState(state, { type: 'DROPOFF_CONFIRMED' })
}

describe('delivery state machine - valid transitions', () => {
  it('walks main lifecycle from offline to order complete', () => {
    let state = transitionDeliveryState(initialDeliveryState, {
      type: 'GO_ONLINE',
    })
    expect(state.mode).toBe('online_waiting_order')

    state = transitionDeliveryState(state, {
      type: 'RECEIVE_ORDER',
      orderId: 'order-1',
    })
    expect(state.mode).toBe('order_offer')
    expect(state.offeredOrderId).toBe('order-1')

    state = transitionDeliveryState(state, { type: 'ACCEPT_ORDER' })
    expect(state.mode).toBe('collect')
    expect(state.activeOrderId).toBe('order-1')
    expect(state.offeredOrderId).toBeNull()

    state = transitionDeliveryState(state, { type: 'PICKUP_CONFIRMED' })
    expect(state.mode).toBe('deliver')

    state = transitionDeliveryState(state, { type: 'DROPOFF_CONFIRMED' })
    expect(state.mode).toBe('order_complete')
  })

  it('returns to offline and clears active order on summary dismiss', () => {
    const completeState = walkToOrderComplete()
    const finalState = transitionDeliveryState(completeState, {
      type: 'DISMISS_ORDER_SUMMARY',
    })

    expect(finalState.mode).toBe('offline')
    expect(finalState.activeOrderId).toBeNull()
    expect(finalState.offeredOrderId).toBeNull()
  })

  it('supports manual decline from order offer', () => {
    let state = transitionDeliveryState(initialDeliveryState, {
      type: 'GO_ONLINE',
    })
    state = transitionDeliveryState(state, {
      type: 'RECEIVE_ORDER',
      orderId: 'order-1',
    })

    state = transitionDeliveryState(state, { type: 'DECLINE_ORDER' })
    expect(state.mode).toBe('online_waiting_order')
    expect(state.offeredOrderId).toBeNull()
  })

  it('supports timeout decline from order offer', () => {
    let state = transitionDeliveryState(initialDeliveryState, {
      type: 'GO_ONLINE',
    })
    state = transitionDeliveryState(state, {
      type: 'RECEIVE_ORDER',
      orderId: 'order-1',
    })

    state = transitionDeliveryState(state, { type: 'OFFER_TIMEOUT' })
    expect(state.mode).toBe('online_waiting_order')
    expect(state.offeredOrderId).toBeNull()
  })
})

describe('delivery state machine - guards and invalid transitions', () => {
  it('blocks toggling offline during active order flow', () => {
    let state = transitionDeliveryState(initialDeliveryState, {
      type: 'GO_ONLINE',
    })
    state = transitionDeliveryState(state, {
      type: 'RECEIVE_ORDER',
      orderId: 'order-1',
    })
    state = transitionDeliveryState(state, { type: 'ACCEPT_ORDER' })

    const result = transitionDeliveryState(state, { type: 'GO_OFFLINE' })
    expect(result).toEqual(state)
    expect(result.mode).toBe('collect')
  })

  it('allows go offline only from online waiting mode', () => {
    let state = transitionDeliveryState(initialDeliveryState, {
      type: 'GO_ONLINE',
    })
    state = transitionDeliveryState(state, { type: 'GO_OFFLINE' })
    expect(state.mode).toBe('offline')
  })

  it('blocks receiving a second order while an order is active', () => {
    let state = transitionDeliveryState(initialDeliveryState, {
      type: 'GO_ONLINE',
    })
    state = transitionDeliveryState(state, {
      type: 'RECEIVE_ORDER',
      orderId: 'order-1',
    })
    state = transitionDeliveryState(state, { type: 'ACCEPT_ORDER' })

    const result = transitionDeliveryState(state, {
      type: 'RECEIVE_ORDER',
      orderId: 'order-2',
    })
    expect(result).toEqual(state)
    expect(result.activeOrderId).toBe('order-1')
  })

  it('blocks accepting order when no visible offer exists', () => {
    const state = transitionDeliveryState(initialDeliveryState, {
      type: 'ACCEPT_ORDER',
    })
    expect(state).toEqual(initialDeliveryState)
  })

  it('blocks delivery completion event outside deliver mode', () => {
    let state = transitionDeliveryState(initialDeliveryState, {
      type: 'GO_ONLINE',
    })
    state = transitionDeliveryState(state, {
      type: 'RECEIVE_ORDER',
      orderId: 'order-1',
    })
    state = transitionDeliveryState(state, { type: 'ACCEPT_ORDER' })

    const result = transitionDeliveryState(state, { type: 'DROPOFF_CONFIRMED' })
    expect(result).toEqual(state)
    expect(result.mode).toBe('collect')
  })

  it('returns to online waiting when route fails during collect', () => {
    let state = transitionDeliveryState(initialDeliveryState, {
      type: 'GO_ONLINE',
    })
    state = transitionDeliveryState(state, {
      type: 'RECEIVE_ORDER',
      orderId: 'order-1',
    })
    state = transitionDeliveryState(state, { type: 'ACCEPT_ORDER' })

    const result = transitionDeliveryState(state, { type: 'ROUTE_FAILED' })
    expect(result.mode).toBe('online_waiting_order')
    expect(result.activeOrderId).toBeNull()
  })
})
