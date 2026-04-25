export type AppMode =
  | 'offline'
  | 'online_waiting_order'
  | 'order_offer'
  | 'collect'
  | 'deliver'
  | 'order_complete'

export interface SessionSummary {
  totalEarnedEur: number
  onlineSeconds: number
  ordersCompleted: number
}

export interface UiSnapshot {
  appMode: AppMode
  leftTimerLabel: string
  rightTimerLabel: string
  speedLabel: string
  targetSpeedLabel: string
}

export interface DaySummary {
  totalEarnedEur: number
  onlineSeconds: number
  ordersCompleted: number
}
