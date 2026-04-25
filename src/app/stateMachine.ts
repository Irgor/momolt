import type { AppMode } from '../domain/types'

export interface DeliveryStateMachineState {
  mode: AppMode
  activeOrderId: string | null
  offeredOrderId: string | null
}

export type DeliveryStateMachineEvent =
  | { type: 'GO_ONLINE' }
  | { type: 'GO_OFFLINE' }
  | { type: 'RECEIVE_ORDER'; orderId: string }
  | { type: 'ACCEPT_ORDER' }
  | { type: 'DECLINE_ORDER' }
  | { type: 'OFFER_TIMEOUT' }
  | { type: 'PICKUP_CONFIRMED' }
  | { type: 'DROPOFF_CONFIRMED' }
  | { type: 'ROUTE_FAILED' }
  | { type: 'DISMISS_ORDER_SUMMARY' }

export const initialDeliveryState: DeliveryStateMachineState = {
  mode: 'offline',
  activeOrderId: null,
  offeredOrderId: null,
}

function hasActiveOrder(state: DeliveryStateMachineState): boolean {
  return state.activeOrderId !== null
}

export function transitionDeliveryState(
  state: DeliveryStateMachineState,
  event: DeliveryStateMachineEvent,
): DeliveryStateMachineState {
  switch (event.type) {
    case 'GO_ONLINE':
      if (state.mode !== 'offline' || hasActiveOrder(state)) {
        return state
      }
      return { ...state, mode: 'online_waiting_order' }

    case 'GO_OFFLINE':
      if (state.mode !== 'online_waiting_order') {
        // Guard: online/offline toggle is locked during active order flow.
        return state
      }
      return { ...state, mode: 'offline', offeredOrderId: null }

    case 'RECEIVE_ORDER':
      if (
        state.mode !== 'online_waiting_order' ||
        hasActiveOrder(state) ||
        state.offeredOrderId !== null
      ) {
        // Guard: only one active order, and only one visible offer.
        return state
      }
      return { ...state, mode: 'order_offer', offeredOrderId: event.orderId }

    case 'ACCEPT_ORDER':
      if (
        state.mode !== 'order_offer' ||
        state.offeredOrderId === null ||
        hasActiveOrder(state)
      ) {
        return state
      }
      return {
        ...state,
        mode: 'collect',
        activeOrderId: state.offeredOrderId,
        offeredOrderId: null,
      }

    case 'DECLINE_ORDER':
    case 'OFFER_TIMEOUT':
      if (state.mode !== 'order_offer') {
        return state
      }
      return { ...state, mode: 'online_waiting_order', offeredOrderId: null }

    case 'PICKUP_CONFIRMED':
      if (state.mode !== 'collect' || !hasActiveOrder(state)) {
        return state
      }
      return { ...state, mode: 'deliver' }

    case 'DROPOFF_CONFIRMED':
      if (state.mode !== 'deliver' || !hasActiveOrder(state)) {
        return state
      }
      return { ...state, mode: 'order_complete' }

    case 'ROUTE_FAILED':
      if (
        (state.mode !== 'collect' && state.mode !== 'deliver') ||
        !hasActiveOrder(state)
      ) {
        return state
      }
      return {
        ...state,
        mode: 'online_waiting_order',
        activeOrderId: null,
        offeredOrderId: null,
      }

    case 'DISMISS_ORDER_SUMMARY':
      if (state.mode !== 'order_complete') {
        return state
      }
      // Guard: successful delivery flow ends in offline mode.
      return {
        ...state,
        mode: 'offline',
        activeOrderId: null,
        offeredOrderId: null,
      }
  }
}
