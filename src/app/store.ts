import type { SessionSummary, UiSnapshot } from '../domain/types'
import {
  initialDeliveryState,
  type DeliveryStateMachineState,
} from './stateMachine'

export interface AppStoreState {
  session: SessionSummary
  ui: UiSnapshot
  machine: DeliveryStateMachineState
}

export const initialAppStoreState: AppStoreState = {
  session: {
    totalEarnedEur: 0,
    onlineSeconds: 0,
    ordersCompleted: 0,
  },
  ui: {
    appMode: 'offline',
    leftTimerLabel: '00:00',
    rightTimerLabel: '--:--',
    speedLabel: '0 km/h',
    targetSpeedLabel: '0 km/h',
  },
  machine: initialDeliveryState,
}
