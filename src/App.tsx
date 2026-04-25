import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import './App.css'
import { initialAppStoreState } from './app/store'
import { transitionDeliveryState } from './app/stateMachine'
import {
  computeOrderBonusEur,
  generateMockOrder,
  type DeliveryOrder,
} from './domain/order'
import { useGeolocation } from './location/useGeolocation'
import { MapViewport } from './map/MapViewport'
import { fetchRouteWithRetry, type RouteSummary } from './map/routing'
import { distanceMeters } from './utils/geo'

interface SnackbarState {
  id: number
  message: string
}

interface OrderSummary {
  payoutEur: number
  elapsedSeconds: number
  expectedSeconds: number
  deltaSeconds: number
  bonusEur: number
  tipEur: number
  tipChance: number
}

interface CompletedOrderRecord {
  id: string
  payoutEur: number
  bonusEur: number
  tipEur: number
  actualSeconds: number
  expectedSeconds: number
  deltaSeconds: number
  completedAtIso: string
}

const OFFER_WINDOW_MS = 15000
/** Auto-dismiss order-complete celebration modal (same duration as offer window). */
const SUMMARY_AUTO_DISMISS_MS = OFFER_WINDOW_MS
const MANUAL_DECLINE_COOLDOWN_RANGE_MS: [number, number] = [4000, 8000]
const OFFER_INTERVAL_RANGE_MS: [number, number] = [20000, 100000]
const DEBUG_OFFER_INTERVAL_RANGE_MS: [number, number] = [5000, 10000]
const GEOFENCE_RADIUS_METERS = 8
const CHECKPOINT_REQUIRED_MS = 5000
const DAY_LEDGER_STORAGE_KEY = 'momolt.day-ledger.v1'
const SNACKBAR_VISIBLE_MS = 3200
const SNACKBAR_EXIT_MS = 240

function randomBetween(range: [number, number]): number {
  const [min, max] = range
  return min + Math.floor(Math.random() * (max - min + 1))
}

function formatTimer(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safeSeconds / 60)
  const seconds = safeSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function computeTipChance(deltaSeconds: number): number {
  if (deltaSeconds === 0) {
    return 0.3
  }
  if (deltaSeconds < 0) {
    const faster = Math.floor(Math.abs(deltaSeconds) / 30)
    return Math.min(0.8, 0.3 + faster * 0.05)
  }
  const slowerMinutes = Math.floor(deltaSeconds / 60)
  return Math.max(0, 0.3 - slowerMinutes * 0.025)
}

function rollTipAmount(chance: number): number {
  if (Math.random() > chance) {
    return 0
  }
  const tier = Math.random()
  if (tier < 0.25) {
    return 1
  }
  if (tier < 0.75) {
    return 3
  }
  return 6
}

function loadDayLedger(): {
  totalEarnedEur: number
  onlineSeconds: number
  completedOrders: CompletedOrderRecord[]
} {
  try {
    const raw = window.localStorage.getItem(DAY_LEDGER_STORAGE_KEY)
    if (!raw) {
      return { totalEarnedEur: 0, onlineSeconds: 0, completedOrders: [] }
    }
    const parsed = JSON.parse(raw) as {
      totalEarnedEur?: number
      onlineSeconds?: number
      completedOrders?: CompletedOrderRecord[]
    }
    return {
      totalEarnedEur: parsed.totalEarnedEur ?? 0,
      onlineSeconds: parsed.onlineSeconds ?? 0,
      completedOrders: parsed.completedOrders ?? [],
    }
  } catch {
    return { totalEarnedEur: 0, onlineSeconds: 0, completedOrders: [] }
  }
}

function App() {
  const initialLedger = loadDayLedger()
  const [machine, setMachine] = useState(initialAppStoreState.machine)
  const [snackbar, setSnackbar] = useState<SnackbarState | null>(null)
  const [currentOrder, setCurrentOrder] = useState<DeliveryOrder | null>(null)
  const [orderSummary, setOrderSummary] = useState<OrderSummary | null>(null)
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null)
  const [completedOrders, setCompletedOrders] = useState<
    CompletedOrderRecord[]
  >(initialLedger.completedOrders)
  const [onlineSeconds, setOnlineSeconds] = useState(
    initialLedger.onlineSeconds,
  )
  const [totalEarnedEur, setTotalEarnedEur] = useState(
    initialLedger.totalEarnedEur,
  )
  const [isRouting, setIsRouting] = useState(false)
  const [offerExpiresAt, setOfferExpiresAt] = useState<number | null>(null)
  const [nextOfferAt, setNextOfferAt] = useState<number | null>(null)
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null)
  const [acceptedAtMs, setAcceptedAtMs] = useState<number | null>(null)
  const [deliveryStartedAtMs, setDeliveryStartedAtMs] = useState<number | null>(
    null,
  )
  const [prepareReadyAtMs, setPrepareReadyAtMs] = useState<number | null>(null)
  const [collectCheckpointStartedAtMs, setCollectCheckpointStartedAtMs] =
    useState<number | null>(null)
  const [deliverCheckpointStartedAtMs, setDeliverCheckpointStartedAtMs] =
    useState<number | null>(null)
  const [deliveryExpectedSeconds, setDeliveryExpectedSeconds] = useState<
    number | null
  >(null)
  const [nowMs, setNowMs] = useState(0)
  const [declineReason, setDeclineReason] = useState<
    'manual' | 'timeout' | null
  >(null)
  const [debugMode, setDebugMode] = useState(false)
  const [liveLocationPaused, setLiveLocationPaused] = useState(false)
  const offerTimerRef = useRef<number | null>(null)
  const summaryAutoCloseTimerRef = useRef<number | null>(null)
  const summaryModalHideRef = useRef<number | null>(null)
  const summaryDismissInProgressRef = useRef(false)
  const orderCardHideRef = useRef<number | null>(null)
  const snackbarHideRef = useRef<number | null>(null)
  const snackbarRemoveRef = useRef<number | null>(null)
  const [displayOrderCard, setDisplayOrderCard] = useState(false)
  const [orderCardExiting, setOrderCardExiting] = useState(false)
  const [displaySummaryModal, setDisplaySummaryModal] = useState(false)
  const [summaryModalExiting, setSummaryModalExiting] = useState(false)
  const [summaryExpiresAt, setSummaryExpiresAt] = useState<number | null>(null)
  const [snackbarExiting, setSnackbarExiting] = useState(false)
  const [displayDayReportModal, setDisplayDayReportModal] = useState(false)
  const [dayReportModalExiting, setDayReportModalExiting] = useState(false)
  const dayReportModalHideRef = useRef<number | null>(null)
  const dayReportCloseInProgressRef = useRef(false)

  const showSnackbar = useCallback((message: string) => {
    if (snackbarHideRef.current !== null) {
      window.clearTimeout(snackbarHideRef.current)
      snackbarHideRef.current = null
    }
    if (snackbarRemoveRef.current !== null) {
      window.clearTimeout(snackbarRemoveRef.current)
      snackbarRemoveRef.current = null
    }
    setSnackbarExiting(false)
    setSnackbar({ id: Date.now(), message })
  }, [])

  const dismissSnackbar = useCallback(() => {
    if (!snackbar) {
      return
    }
    if (snackbarHideRef.current !== null) {
      window.clearTimeout(snackbarHideRef.current)
      snackbarHideRef.current = null
    }
    if (snackbarRemoveRef.current !== null) {
      window.clearTimeout(snackbarRemoveRef.current)
      snackbarRemoveRef.current = null
    }
    setSnackbarExiting(true)
    const snackbarId = snackbar.id
    snackbarRemoveRef.current = window.setTimeout(() => {
      setSnackbar((current) => (current?.id === snackbarId ? null : current))
      setSnackbarExiting(false)
      snackbarRemoveRef.current = null
    }, SNACKBAR_EXIT_MS)
  }, [snackbar])

  const handleGpsGranted = useCallback(() => {
    setMachine((previous) =>
      transitionDeliveryState(previous, { type: 'GO_ONLINE' }),
    )
    showSnackbar('GPS active and streaming live position.')
  }, [showSnackbar])

  const handleGpsBlocked = useCallback(
    (reasonMessage?: string) => {
      setMachine((previous) =>
        transitionDeliveryState(previous, { type: 'GO_OFFLINE' }),
      )
      showSnackbar(
        reasonMessage ??
          'GPS is unavailable. You were switched to offline mode.',
      )
    },
    [showSnackbar],
  )

  const geo = useGeolocation({
    onGranted: handleGpsGranted,
    onBlocked: handleGpsBlocked,
  })

  const modeLabel = useMemo(
    () => machine.mode.replaceAll('_', ' '),
    [machine.mode],
  )

  const speedKmh = useMemo(() => {
    if (geo.position?.speedMps == null) {
      return '0.0 km/h'
    }
    return `${(geo.position.speedMps * 3.6).toFixed(1)} km/h`
  }, [geo.position])

  useEffect(() => {
    if (
      !geo.position ||
      (machine.mode !== 'collect' && machine.mode !== 'deliver') ||
      !currentOrder
    ) {
      return
    }

    let active = true
    const currentPosition = geo.position

    const run = async () => {
      setIsRouting(true)
      const destination =
        machine.mode === 'collect'
          ? currentOrder.collectPoint
          : currentOrder.deliverPoint

      try {
        const summary = await fetchRouteWithRetry(
          { lat: currentPosition.latitude, lon: currentPosition.longitude },
          destination,
          { maxRetryWindowMs: 10000, retryDelayMs: 1500 },
        )
        if (!active) {
          return
        }
        setRouteSummary(summary)
        if (machine.mode === 'deliver' && deliveryExpectedSeconds === null) {
          setDeliveryExpectedSeconds(
            Math.round(summary.durationSeconds + 5 * 60),
          )
        }
      } catch {
        if (!active) {
          return
        }
        showSnackbar('Route unavailable. Order canceled.')
        setMachine((previous) =>
          transitionDeliveryState(previous, { type: 'ROUTE_FAILED' }),
        )
        setCurrentOrder(null)
        setOfferExpiresAt(null)
        setAcceptedAtMs(null)
        setDeliveryStartedAtMs(null)
        setPrepareReadyAtMs(null)
        setDeliveryExpectedSeconds(null)
      } finally {
        if (active) {
          setIsRouting(false)
        }
      }
    }

    void run()

    return () => {
      active = false
    }
  }, [
    currentOrder,
    deliveryExpectedSeconds,
    geo.position,
    machine.mode,
    showSnackbar,
  ])

  useEffect(() => {
    setNowMs(Date.now())
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now())
    }, 250)
    return () => window.clearInterval(intervalId)
  }, [])

  useEffect(() => {
    if (machine.mode === 'offline') {
      return
    }
    const id = window.setInterval(() => {
      setOnlineSeconds((current) => current + 1)
    }, 1000)
    return () => window.clearInterval(id)
  }, [machine.mode])

  useEffect(() => {
    if (machine.mode !== 'online_waiting_order') {
      setNextOfferAt(null)
      return
    }
    if (nextOfferAt !== null || cooldownUntil !== null) {
      return
    }
    const intervalRange = debugMode
      ? DEBUG_OFFER_INTERVAL_RANGE_MS
      : OFFER_INTERVAL_RANGE_MS
    const at = Date.now() + randomBetween(intervalRange)
    setNextOfferAt(at)
  }, [cooldownUntil, debugMode, machine.mode, nextOfferAt])

  useEffect(() => {
    if (
      machine.mode === 'online_waiting_order' &&
      cooldownUntil !== null &&
      nowMs >= cooldownUntil
    ) {
      setCooldownUntil(null)
    }
  }, [cooldownUntil, machine.mode, nowMs])

  useEffect(() => {
    if (
      machine.mode !== 'online_waiting_order' ||
      nextOfferAt === null ||
      nowMs < nextOfferAt
    ) {
      return
    }
    const order = generateMockOrder(
      geo.position
        ? { lat: geo.position.latitude, lon: geo.position.longitude }
        : undefined,
    )
    setCurrentOrder(order)
    setMachine((previous) =>
      transitionDeliveryState(previous, {
        type: 'RECEIVE_ORDER',
        orderId: order.id,
      }),
    )
    setRouteSummary(null)
    setOfferExpiresAt(Date.now() + OFFER_WINDOW_MS)
    setNextOfferAt(null)
    showSnackbar('New order offer available.')
  }, [geo.position, machine.mode, nextOfferAt, nowMs, showSnackbar])

  useEffect(() => {
    if (machine.mode !== 'order_offer' || offerExpiresAt === null) {
      return
    }
    if (offerTimerRef.current !== null) {
      window.clearTimeout(offerTimerRef.current)
    }
    const remaining = offerExpiresAt - Date.now()
    if (remaining <= 0) {
      setMachine((previous) =>
        transitionDeliveryState(previous, { type: 'OFFER_TIMEOUT' }),
      )
      setOfferExpiresAt(null)
      setDeclineReason('timeout')
      return
    }
    offerTimerRef.current = window.setTimeout(() => {
      setMachine((previous) =>
        transitionDeliveryState(previous, { type: 'OFFER_TIMEOUT' }),
      )
      setOfferExpiresAt(null)
      setDeclineReason('timeout')
    }, remaining)

    return () => {
      if (offerTimerRef.current !== null) {
        window.clearTimeout(offerTimerRef.current)
      }
    }
  }, [machine.mode, offerExpiresAt])

  useEffect(() => {
    if (machine.mode === 'order_offer') {
      setDisplayOrderCard(true)
      setOrderCardExiting(false)
      if (orderCardHideRef.current !== null) {
        window.clearTimeout(orderCardHideRef.current)
        orderCardHideRef.current = null
      }
      return
    }

    if (!displayOrderCard) {
      return
    }

    setOrderCardExiting(true)
    orderCardHideRef.current = window.setTimeout(() => {
      setDisplayOrderCard(false)
      setOrderCardExiting(false)
      orderCardHideRef.current = null
    }, 240)
  }, [displayOrderCard, machine.mode])

  useEffect(() => {
    if (declineReason === null) {
      return
    }
    if (declineReason === 'manual') {
      setCooldownUntil(
        Date.now() + randomBetween(MANUAL_DECLINE_COOLDOWN_RANGE_MS),
      )
      showSnackbar('Order declined. Waiting cooldown before next offer.')
    } else {
      showSnackbar('Order expired. Waiting for next offer.')
    }
    setCurrentOrder(null)
    setDeclineReason(null)
  }, [declineReason, showSnackbar])

  useEffect(() => {
    if (!geo.position || !currentOrder || machine.mode !== 'collect') {
      setCollectCheckpointStartedAtMs(null)
      return
    }
    const currentPoint = {
      lat: geo.position.latitude,
      lon: geo.position.longitude,
    }
    const inside =
      distanceMeters(currentPoint, {
        lat: currentOrder.collectPoint.lat,
        lon: currentOrder.collectPoint.lon,
      }) <= GEOFENCE_RADIUS_METERS
    if (!inside) {
      if (collectCheckpointStartedAtMs !== null) {
        setCollectCheckpointStartedAtMs(null)
      }
      return
    }
    if (collectCheckpointStartedAtMs === null) {
      setCollectCheckpointStartedAtMs(nowMs)
      return
    }
    if (nowMs - collectCheckpointStartedAtMs >= CHECKPOINT_REQUIRED_MS) {
      setMachine((previous) =>
        transitionDeliveryState(previous, { type: 'PICKUP_CONFIRMED' }),
      )
      setDeliveryStartedAtMs(Date.now())
      setCollectCheckpointStartedAtMs(null)
      showSnackbar('Pickup complete. Delivery phase started.')
    }
  }, [
    collectCheckpointStartedAtMs,
    currentOrder,
    geo.position,
    machine.mode,
    nowMs,
    showSnackbar,
  ])

  useEffect(() => {
    if (machine.mode === 'deliver') {
      setRouteSummary(null)
    }
  }, [machine.mode])

  useEffect(() => {
    if (!geo.position || !currentOrder || machine.mode !== 'deliver') {
      setDeliverCheckpointStartedAtMs(null)
      return
    }
    const currentPoint = {
      lat: geo.position.latitude,
      lon: geo.position.longitude,
    }
    const inside =
      distanceMeters(currentPoint, {
        lat: currentOrder.deliverPoint.lat,
        lon: currentOrder.deliverPoint.lon,
      }) <= GEOFENCE_RADIUS_METERS
    if (!inside) {
      if (deliverCheckpointStartedAtMs !== null) {
        setDeliverCheckpointStartedAtMs(null)
      }
      return
    }
    if (deliverCheckpointStartedAtMs === null) {
      setDeliverCheckpointStartedAtMs(nowMs)
      return
    }
    if (nowMs - deliverCheckpointStartedAtMs >= CHECKPOINT_REQUIRED_MS) {
      setMachine((previous) =>
        transitionDeliveryState(previous, { type: 'DROPOFF_CONFIRMED' }),
      )
      if (acceptedAtMs !== null && currentOrder) {
        const elapsedSeconds = Math.floor((Date.now() - acceptedAtMs) / 1000)
        const expectedDeliverySeconds =
          deliveryExpectedSeconds ??
          Math.max(
            60,
            Math.round(
              routeSummary?.durationSeconds ?? currentOrder.deliveryEtaSeconds,
            ),
          )
        const expectedTotalSeconds =
          Math.floor(currentOrder.collectEtaSeconds) + expectedDeliverySeconds
        const deltaSeconds = elapsedSeconds - expectedTotalSeconds
        const bonusEur = computeOrderBonusEur(deltaSeconds)
        const tipChance = computeTipChance(deltaSeconds)
        const tipEur = rollTipAmount(tipChance)
        setOrderSummary({
          payoutEur: currentOrder.payoutEur,
          elapsedSeconds,
          expectedSeconds: expectedTotalSeconds,
          deltaSeconds,
          bonusEur,
          tipEur,
          tipChance,
        })
      }
      setDeliverCheckpointStartedAtMs(null)
      showSnackbar('Delivery complete.')
    }
  }, [
    acceptedAtMs,
    currentOrder,
    deliverCheckpointStartedAtMs,
    deliveryExpectedSeconds,
    geo.position,
    machine.mode,
    nowMs,
    routeSummary?.durationSeconds,
    showSnackbar,
  ])

  const rightTimerLabel = useMemo(() => {
    if (machine.mode === 'collect') {
      if (!prepareReadyAtMs) {
        return '--:--'
      }
      return formatTimer((prepareReadyAtMs - nowMs) / 1000)
    }
    if (machine.mode === 'deliver') {
      if (!deliveryStartedAtMs || !deliveryExpectedSeconds) {
        return '--:--'
      }
      const remaining =
        deliveryExpectedSeconds -
        Math.floor((nowMs - deliveryStartedAtMs) / 1000)
      return formatTimer(remaining)
    }
    return geo.status === 'granted' ? 'GPS OK' : 'GPS --'
  }, [
    deliveryExpectedSeconds,
    deliveryStartedAtMs,
    geo.status,
    machine.mode,
    nowMs,
    prepareReadyAtMs,
  ])

  const leftTimerLabel = useMemo(() => {
    if (
      machine.mode === 'collect' ||
      machine.mode === 'deliver' ||
      machine.mode === 'order_complete'
    ) {
      if (!acceptedAtMs) {
        return '00:00'
      }
      return formatTimer((nowMs - acceptedAtMs) / 1000)
    }
    return isRouting ? 'ROUTING' : machine.mode === 'offline' ? '00:00' : 'LIVE'
  }, [acceptedAtMs, isRouting, machine.mode, nowMs])

  const handleGoOnline = () => {
    showSnackbar('Requesting GPS access...')
    setLiveLocationPaused(false)
    geo.resumeLiveUpdates()
    geo.requestAndWatch()
  }

  const handleGoOffline = () => {
    geo.stopWatching()
    setLiveLocationPaused(false)
    if (summaryModalHideRef.current !== null) {
      window.clearTimeout(summaryModalHideRef.current)
      summaryModalHideRef.current = null
    }
    if (summaryAutoCloseTimerRef.current !== null) {
      window.clearTimeout(summaryAutoCloseTimerRef.current)
      summaryAutoCloseTimerRef.current = null
    }
    summaryDismissInProgressRef.current = false
    setSummaryExpiresAt(null)
    setDisplaySummaryModal(false)
    setSummaryModalExiting(false)
    if (dayReportModalHideRef.current !== null) {
      window.clearTimeout(dayReportModalHideRef.current)
      dayReportModalHideRef.current = null
    }
    setDisplayDayReportModal(false)
    setDayReportModalExiting(false)
    dayReportCloseInProgressRef.current = false
    setMachine((previous) =>
      transitionDeliveryState(previous, { type: 'GO_OFFLINE' }),
    )
    setRouteSummary(null)
    setCurrentOrder(null)
    setOfferExpiresAt(null)
    setAcceptedAtMs(null)
    setDeliveryStartedAtMs(null)
    setPrepareReadyAtMs(null)
    setDeliveryExpectedSeconds(null)
    showSnackbar('You are offline.')
  }

  const handleAcceptOrder = () => {
    if (!currentOrder || machine.mode !== 'order_offer') {
      return
    }
    const acceptedAt = Date.now()
    setMachine((previous) =>
      transitionDeliveryState(previous, { type: 'ACCEPT_ORDER' }),
    )
    setOfferExpiresAt(null)
    setAcceptedAtMs(acceptedAt)
    const prepareSeconds = Math.max(
      60,
      currentOrder.collectEtaSeconds + Math.round((Math.random() * 6 - 3) * 60),
    )
    setPrepareReadyAtMs(acceptedAt + prepareSeconds * 1000)
    setDeliveryExpectedSeconds(null)
    showSnackbar('Order accepted. Head to pickup.')
  }

  const handleDeclineOrder = () => {
    if (machine.mode !== 'order_offer') {
      return
    }
    setMachine((previous) =>
      transitionDeliveryState(previous, { type: 'DECLINE_ORDER' }),
    )
    setOfferExpiresAt(null)
    setDeclineReason('manual')
  }

  const finalizeOrderSummaryDismissal = useCallback(
    (options: { showSnackbar: boolean }) => {
      if (orderSummary && currentOrder) {
        const earnedThisOrder =
          orderSummary.payoutEur + orderSummary.bonusEur + orderSummary.tipEur
        setCompletedOrders((current) => [
          ...current,
          {
            id: currentOrder.id,
            payoutEur: orderSummary.payoutEur,
            bonusEur: orderSummary.bonusEur,
            tipEur: orderSummary.tipEur,
            actualSeconds: orderSummary.elapsedSeconds,
            expectedSeconds: orderSummary.expectedSeconds,
            deltaSeconds: orderSummary.deltaSeconds,
            completedAtIso: new Date().toISOString(),
          },
        ])
        setTotalEarnedEur((current) =>
          Number((current + earnedThisOrder).toFixed(2)),
        )
      }
      setMachine((previous) =>
        transitionDeliveryState(previous, { type: 'DISMISS_ORDER_SUMMARY' }),
      )
      setOrderSummary(null)
      setCurrentOrder(null)
      setRouteSummary(null)
      setAcceptedAtMs(null)
      setDeliveryStartedAtMs(null)
      setPrepareReadyAtMs(null)
      setDeliveryExpectedSeconds(null)
      setSummaryExpiresAt(null)
      if (options.showSnackbar) {
        showSnackbar('Order summary closed.')
      }
    },
    [currentOrder, orderSummary, showSnackbar],
  )

  const beginOrderSummaryDismissal = useCallback(
    (options: { showSnackbar: boolean }) => {
      if (machine.mode !== 'order_complete') {
        return
      }
      if (summaryDismissInProgressRef.current) {
        return
      }
      summaryDismissInProgressRef.current = true
      setSummaryExpiresAt(null)
      if (summaryAutoCloseTimerRef.current !== null) {
        window.clearTimeout(summaryAutoCloseTimerRef.current)
        summaryAutoCloseTimerRef.current = null
      }
      setSummaryModalExiting(true)
      if (summaryModalHideRef.current !== null) {
        window.clearTimeout(summaryModalHideRef.current)
      }
      summaryModalHideRef.current = window.setTimeout(() => {
        summaryModalHideRef.current = null
        finalizeOrderSummaryDismissal(options)
        setDisplaySummaryModal(false)
        setSummaryModalExiting(false)
        summaryDismissInProgressRef.current = false
      }, 240)
    },
    [finalizeOrderSummaryDismissal, machine.mode],
  )

  useEffect(() => {
    if (machine.mode !== 'order_complete') {
      return
    }
    summaryDismissInProgressRef.current = false
    setDisplaySummaryModal(true)
    setSummaryModalExiting(false)
    setSummaryExpiresAt(Date.now() + SUMMARY_AUTO_DISMISS_MS)
  }, [machine.mode])

  useEffect(() => {
    if (machine.mode !== 'order_complete' || summaryExpiresAt === null) {
      return
    }
    if (summaryAutoCloseTimerRef.current !== null) {
      window.clearTimeout(summaryAutoCloseTimerRef.current)
    }
    const remaining = summaryExpiresAt - Date.now()
    if (remaining <= 0) {
      beginOrderSummaryDismissal({ showSnackbar: false })
      return
    }
    summaryAutoCloseTimerRef.current = window.setTimeout(() => {
      beginOrderSummaryDismissal({ showSnackbar: false })
    }, remaining)

    return () => {
      if (summaryAutoCloseTimerRef.current !== null) {
        window.clearTimeout(summaryAutoCloseTimerRef.current)
        summaryAutoCloseTimerRef.current = null
      }
    }
  }, [beginOrderSummaryDismissal, machine.mode, summaryExpiresAt])

  const isOffline = machine.mode === 'offline'
  const canGoOnline = machine.mode === 'offline'
  const canGoOffline = machine.mode === 'online_waiting_order'
  const canOpenRouteInGoogleMaps =
    (machine.mode === 'collect' || machine.mode === 'deliver') &&
    Boolean(currentOrder && geo.position && routeSummary)

  const handleRecenter = () => {
    showSnackbar('Map recentered on your live position.')
  }

  const toggleDebugMode = () => {
    const next = !debugMode
    setDebugMode(next)
    setNextOfferAt(null)
    showSnackbar(
      next
        ? 'Debug mode on: orders spawn between 5-10 seconds.'
        : 'Debug mode off: orders spawn between 20-100 seconds.',
    )
  }

  const handleMoveToTarget = () => {
    if (!currentOrder) {
      showSnackbar('No active order target to move to.')
      return
    }
    const target =
      machine.mode === 'collect'
        ? currentOrder.collectPoint
        : currentOrder.deliverPoint
    if (machine.mode !== 'collect' && machine.mode !== 'deliver') {
      showSnackbar('Move action is available only in collect/deliver phases.')
      return
    }
    geo.setSimulatedPosition({
      latitude: target.lat,
      longitude: target.lon,
      accuracy: 3,
      speedMps: 3.8,
      heading: null,
      timestamp: Date.now(),
    })
    if (!liveLocationPaused) {
      geo.pauseLiveUpdates()
      setLiveLocationPaused(true)
      showSnackbar('Moved to target and paused live GPS (debug).')
      return
    }
    showSnackbar('Moved to target location (debug).')
  }

  const toggleLiveLocationPause = () => {
    if (!liveLocationPaused) {
      geo.pauseLiveUpdates()
      setLiveLocationPaused(true)
      showSnackbar('Live GPS paused (debug).')
      return
    }
    setLiveLocationPaused(false)
    geo.resumeLiveUpdates()
    showSnackbar('Live GPS resumed (debug).')
  }

  const handleFinishDay = () => {
    dayReportCloseInProgressRef.current = false
    setDayReportModalExiting(false)
    setDisplayDayReportModal(true)
  }

  const beginDayReportClose = useCallback(() => {
    if (dayReportCloseInProgressRef.current) {
      return
    }
    dayReportCloseInProgressRef.current = true
    if (dayReportModalHideRef.current !== null) {
      window.clearTimeout(dayReportModalHideRef.current)
    }
    setDayReportModalExiting(true)
    dayReportModalHideRef.current = window.setTimeout(() => {
      setDisplayDayReportModal(false)
      setDayReportModalExiting(false)
      dayReportModalHideRef.current = null
      dayReportCloseInProgressRef.current = false
    }, 240)
  }, [])

  const handleEraseDayData = useCallback(() => {
    if (!debugMode) {
      return
    }
    if (
      !window.confirm(
        'Erase all saved day data (earnings, orders, online time)? This cannot be undone.',
      )
    ) {
      return
    }
    try {
      window.localStorage.removeItem(DAY_LEDGER_STORAGE_KEY)
    } catch {
      // ignore storage errors
    }
    setCompletedOrders([])
    setOnlineSeconds(0)
    setTotalEarnedEur(0)
    showSnackbar('Day data cleared. You can start fresh.')
  }, [debugMode, showSnackbar])

  const handleOpenGoogleMaps = useCallback(() => {
    if (!currentOrder || !geo.position || !routeSummary) {
      showSnackbar('Need a live position and route to open Maps.')
      return
    }
    const originLat = geo.position.latitude
    const originLon = geo.position.longitude
    const dest =
      machine.mode === 'collect'
        ? currentOrder.collectPoint
        : currentOrder.deliverPoint
    const url = `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLon}&destination=${dest.lat},${dest.lon}&travelmode=bicycling`
    window.open(url, '_blank', 'noopener,noreferrer')
    showSnackbar('Opening Google Maps…')
  }, [currentOrder, geo.position, machine.mode, routeSummary, showSnackbar])

  const formattedOnlineTime = formatTimer(onlineSeconds)

  const exportDayData = useMemo(() => {
    const totalBonus = completedOrders.reduce((sum, o) => sum + o.bonusEur, 0)
    const totalTips = completedOrders.reduce((sum, o) => sum + o.tipEur, 0)
    const actualSeconds = completedOrders.reduce(
      (sum, o) => sum + o.actualSeconds,
      0,
    )
    const expectedSeconds = completedOrders.reduce(
      (sum, o) => sum + o.expectedSeconds,
      0,
    )
    const averageOrderSeconds =
      completedOrders.length === 0 ? 0 : actualSeconds / completedOrders.length
    const benchmarkHourly = 14
    const actualHourly =
      onlineSeconds > 0 ? (totalEarnedEur / onlineSeconds) * 3600 : 0

    return {
      totals: {
        orders: completedOrders.length,
        totalEarnedEur,
        totalBonusEur: Number(totalBonus.toFixed(2)),
        totalTipsEur: Number(totalTips.toFixed(2)),
        onlineSeconds,
        actualSeconds,
        expectedSeconds,
        averageOrderSeconds: Number(averageOrderSeconds.toFixed(2)),
      },
      benchmarkComparison: {
        expectedEarningsPerHour: benchmarkHourly,
        actualEarningsPerHour: Number(actualHourly.toFixed(2)),
        deltaEarningsPerHour: Number(
          (actualHourly - benchmarkHourly).toFixed(2),
        ),
      },
      orders: completedOrders,
    }
  }, [completedOrders, onlineSeconds, totalEarnedEur])

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(exportDayData, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `momolt-day-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    showSnackbar('JSON export downloaded.')
  }

  const downloadCsv = () => {
    const header =
      'id,payout_eur,bonus_eur,tip_eur,actual_seconds,expected_seconds,delta_seconds,completed_at\n'
    const rows = completedOrders
      .map((o) =>
        [
          o.id,
          o.payoutEur.toFixed(2),
          o.bonusEur.toFixed(2),
          o.tipEur.toFixed(2),
          o.actualSeconds,
          o.expectedSeconds,
          o.deltaSeconds,
          o.completedAtIso,
        ].join(','),
      )
      .join('\n')
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `momolt-day-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    showSnackbar('CSV export downloaded.')
  }

  const distanceKm = routeSummary
    ? (routeSummary.distanceMeters / 1000).toFixed(2)
    : '--'
  const etaMin = routeSummary
    ? Math.round(routeSummary.durationSeconds / 60)
    : '--'
  const visibleRoutePoints =
    machine.mode === 'offline' ? undefined : routeSummary?.points

  const offerRemainingMs =
    machine.mode === 'order_offer' && offerExpiresAt
      ? Math.max(0, offerExpiresAt - nowMs)
      : 0
  const offerProgress = OFFER_WINDOW_MS
    ? Math.max(0, Math.min(1, offerRemainingMs / OFFER_WINDOW_MS))
    : 0
  const summaryRemainingMs =
    machine.mode === 'order_complete' && summaryExpiresAt !== null
      ? Math.max(0, summaryExpiresAt - nowMs)
      : 0
  const summaryProgress = SUMMARY_AUTO_DISMISS_MS
    ? Math.max(0, Math.min(1, summaryRemainingMs / SUMMARY_AUTO_DISMISS_MS))
    : 0
  const summarySecondsLeft = Math.max(0, Math.ceil(summaryRemainingMs / 1000))
  const summaryMoney = useMemo(() => {
    const payout = orderSummary?.payoutEur ?? currentOrder?.payoutEur ?? 0
    const bonus = orderSummary?.bonusEur ?? 0
    const tip = orderSummary?.tipEur ?? 0
    return {
      payout,
      bonus,
      tip,
      total: Number((payout + bonus + tip).toFixed(2)),
    }
  }, [currentOrder, orderSummary])
  const collectCheckpointSeconds =
    collectCheckpointStartedAtMs && machine.mode === 'collect'
      ? (nowMs - collectCheckpointStartedAtMs) / 1000
      : 0
  const deliverCheckpointSeconds =
    deliverCheckpointStartedAtMs && machine.mode === 'deliver'
      ? (nowMs - deliverCheckpointStartedAtMs) / 1000
      : 0
  const paceTarget = useMemo(() => {
    if (!routeSummary) {
      return '0.0 km/h'
    }
    const remainingKm = routeSummary.distanceMeters / 1000
    const remainingHours =
      machine.mode === 'collect' && currentOrder
        ? Math.max(
            1,
            currentOrder.collectEtaSeconds -
              (acceptedAtMs ? Math.max(0, (nowMs - acceptedAtMs) / 1000) : 0),
          ) / 3600
        : machine.mode === 'deliver' &&
            deliveryStartedAtMs &&
            deliveryExpectedSeconds
          ? Math.max(
              1,
              deliveryExpectedSeconds -
                Math.max(0, (nowMs - deliveryStartedAtMs) / 1000),
            ) / 3600
          : Math.max(1, routeSummary.durationSeconds) / 3600
    return `${(remainingKm / remainingHours).toFixed(1)} km/h`
  }, [
    acceptedAtMs,
    currentOrder,
    deliveryExpectedSeconds,
    deliveryStartedAtMs,
    machine.mode,
    nowMs,
    routeSummary,
  ])

  useEffect(() => {
    if (!snackbar) {
      return
    }

    if (snackbarHideRef.current !== null) {
      window.clearTimeout(snackbarHideRef.current)
      snackbarHideRef.current = null
    }
    if (snackbarRemoveRef.current !== null) {
      window.clearTimeout(snackbarRemoveRef.current)
      snackbarRemoveRef.current = null
    }

    snackbarHideRef.current = window.setTimeout(() => {
      dismissSnackbar()
    }, SNACKBAR_VISIBLE_MS)

    return () => {
      if (snackbarHideRef.current !== null) {
        window.clearTimeout(snackbarHideRef.current)
      }
      if (snackbarRemoveRef.current !== null) {
        window.clearTimeout(snackbarRemoveRef.current)
      }
    }
  }, [dismissSnackbar, snackbar])

  useEffect(() => {
    window.localStorage.setItem(
      DAY_LEDGER_STORAGE_KEY,
      JSON.stringify({
        totalEarnedEur,
        onlineSeconds,
        completedOrders,
      }),
    )
  }, [completedOrders, onlineSeconds, totalEarnedEur])

  return (
    <main className="mobile-app-shell" aria-label="momolt app shell">
      <header className="top-status">
        <div className="status-row">
          <div
            className={`status-chip ${isOffline ? 'is-offline' : 'is-online'}`}
          >
            <span className="status-dot" aria-hidden="true" />
            <span>{modeLabel}</span>
          </div>
          <button
            type="button"
            className={`debug-chip ${debugMode ? 'is-on' : ''}`}
            onClick={toggleDebugMode}
          >
            Debug {debugMode ? 'On' : 'Off'}
          </button>
        </div>
        <div className="timers-row">
          <div className="timer-chip">
            <span className="chip-label">elapsed</span>
            <strong>{leftTimerLabel}</strong>
          </div>
          <div className="timer-chip">
            <span className="chip-label">gps</span>
            <strong>{rightTimerLabel}</strong>
          </div>
        </div>
      </header>

      <MapViewport
        position={geo.position}
        routePoints={visibleRoutePoints}
        onRecenter={handleRecenter}
      />

      {displayOrderCard && currentOrder ? (
        <section
          className={`offer-modal ${orderCardExiting ? 'is-exiting' : 'is-entering'}`}
          aria-label="order offer"
        >
          <div className="offer-progress-track">
            <div
              className="offer-progress-fill"
              style={{ transform: `scaleX(${offerProgress})` }}
            />
          </div>
          <h2>{currentOrder.payoutEur.toFixed(2)} EUR</h2>
          <article className="offer-cluster">
            <h3>Pickup</h3>
            <p>{currentOrder.businessName}</p>
            <p>ETA: {Math.round(currentOrder.collectEtaSeconds / 60)} min</p>
          </article>
          <article className="offer-cluster">
            <h3>Delivery</h3>
            <p>ETA: {Math.round(currentOrder.deliveryEtaSeconds / 60)} min</p>
            <p>
              Total est:{' '}
              {Math.round(
                (currentOrder.collectEtaSeconds +
                  currentOrder.deliveryEtaSeconds) /
                  60,
              )}{' '}
              min
            </p>
          </article>
          <div className="offer-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={handleDeclineOrder}
            >
              Decline
            </button>
            <button
              type="button"
              className="primary-btn"
              onClick={handleAcceptOrder}
            >
              Accept
            </button>
          </div>
        </section>
      ) : null}

      <section className="bottom-panel" aria-label="metrics and actions panel">
        {isOffline ? (
          <div className="session-summary">
            <article>
              <span className="label">Earned today</span>
              <strong>{totalEarnedEur.toFixed(2)} EUR</strong>
            </article>
            <article>
              <span className="label">Online time</span>
              <strong>{formattedOnlineTime}</strong>
            </article>
            <article>
              <span className="label">Orders</span>
              <strong>{completedOrders.length}</strong>
            </article>
          </div>
        ) : (
          <div className="route-summary" aria-label="route stats">
            <article>
              <span className="label">Distance</span>
              <strong>{distanceKm} km</strong>
            </article>
            <article>
              <span className="label">ETA</span>
              <strong>{etaMin} min</strong>
            </article>
          </div>
        )}

        <div className="pace-row" aria-label="speed and target speed">
          <span>{speedKmh}</span>
          <span className="separator">|</span>
          <span>{paceTarget}</span>
        </div>

        {machine.mode === 'collect' ? (
          <div className="checkpoint-box">
            Picking up order: {Math.min(5, collectCheckpointSeconds).toFixed(1)}
            s / 5s
          </div>
        ) : null}

        {machine.mode === 'deliver' ? (
          <div className="checkpoint-box">
            Delivering order: {Math.min(5, deliverCheckpointSeconds).toFixed(1)}
            s / 5s
          </div>
        ) : null}

        <div className="actions-row">
          {canGoOffline ? (
            <button
              type="button"
              className="danger-btn"
              onClick={handleGoOffline}
            >
              Go Offline
            </button>
          ) : null}
          {canOpenRouteInGoogleMaps ? (
            <button
              type="button"
              className="primary-btn maps-route-btn"
              onClick={handleOpenGoogleMaps}
            >
              Open in Google Maps
            </button>
          ) : null}
          {canGoOnline ? (
            <button
              type="button"
              className="primary-btn"
              onClick={handleGoOnline}
            >
              Go Online
            </button>
          ) : null}
          {isOffline ? (
            <button
              type="button"
              className="secondary-btn"
              onClick={handleFinishDay}
            >
              Finish Day
            </button>
          ) : null}
          {debugMode &&
          (machine.mode === 'collect' || machine.mode === 'deliver') ? (
            <button
              type="button"
              className="secondary-btn"
              onClick={handleMoveToTarget}
            >
              Move to target location
            </button>
          ) : null}
          {debugMode && !isOffline ? (
            <button
              type="button"
              className="secondary-btn"
              onClick={toggleLiveLocationPause}
            >
              {liveLocationPaused
                ? 'Resume live location'
                : 'Pause live location'}
            </button>
          ) : null}
        </div>
      </section>

      {displaySummaryModal ? (
        <section
          className={`offer-modal summary-completion-modal ${summaryModalExiting ? 'is-exiting' : 'is-entering'}`}
          aria-label="order complete"
        >
          <div className="offer-progress-track" aria-hidden="true">
            <div
              className="offer-progress-fill"
              style={{ transform: `scaleX(${summaryProgress})` }}
            />
          </div>
          <p className="summary-completion-countdown" aria-live="polite">
            {summaryExpiresAt !== null ? (
              <>
                Continuing in <strong>{summarySecondsLeft}s</strong>…
              </>
            ) : (
              <>Closing…</>
            )}
          </p>
          <p className="summary-completion-kicker">Great work</p>
          <h2 className="summary-completion-title">You earned</h2>
          <div className="summary-completion-body">
            <div className="summary-money-row">
              <span className="summary-money-label">Payout</span>
              <span className="summary-money-value">
                {summaryMoney.payout.toFixed(2)} EUR
              </span>
            </div>
            <div className="summary-money-row">
              <span className="summary-money-label">Bonus</span>
              <span className="summary-money-value summary-money-bonus">
                {summaryMoney.bonus > 0 ? '+' : ''}
                {summaryMoney.bonus.toFixed(2)} EUR
              </span>
            </div>
            <div className="summary-money-row">
              <span className="summary-money-label">Tip</span>
              <span className="summary-money-value summary-money-tip">
                {summaryMoney.tip > 0 ? '+' : ''}
                {summaryMoney.tip.toFixed(2)} EUR
              </span>
            </div>
          </div>
          <div className="summary-completion-total-wrap">
            <span className="summary-completion-total-label">Total</span>
            <span className="summary-completion-total-value">
              {summaryMoney.total.toFixed(2)} EUR
            </span>
          </div>
          <button
            type="button"
            className="primary-btn summary-completion-cta"
            onClick={() => beginOrderSummaryDismissal({ showSnackbar: true })}
          >
            Continue
          </button>
        </section>
      ) : null}

      {displayDayReportModal ? (
        <section
          className={`offer-modal day-report-modal ${dayReportModalExiting ? 'is-exiting' : 'is-entering'}`}
          role="dialog"
          aria-labelledby="day-report-title"
          aria-modal="true"
        >
          <header className="day-report-header">
            <h2 id="day-report-title" className="day-report-title">
              Day report
            </h2>
            <button
              type="button"
              className="day-report-close-btn"
              onClick={beginDayReportClose}
              aria-label="Close day report"
            >
              ×
            </button>
          </header>
          <p className="day-report-subtitle">Your session at a glance</p>
          <div className="day-report-kpi-grid">
            <article className="day-report-kpi">
              <span className="day-report-kpi-label">Earned today</span>
              <strong className="day-report-kpi-value">
                {exportDayData.totals.totalEarnedEur.toFixed(2)} EUR
              </strong>
            </article>
            <article className="day-report-kpi">
              <span className="day-report-kpi-label">Online time</span>
              <strong className="day-report-kpi-value">
                {formattedOnlineTime}
              </strong>
            </article>
            <article className="day-report-kpi">
              <span className="day-report-kpi-label">Orders</span>
              <strong className="day-report-kpi-value">
                {exportDayData.totals.orders}
              </strong>
            </article>
            <article className="day-report-kpi">
              <span className="day-report-kpi-label">Avg / order</span>
              <strong className="day-report-kpi-value">
                {exportDayData.totals.orders > 0
                  ? formatTimer(
                      Math.round(
                        exportDayData.totals.actualSeconds /
                          exportDayData.totals.orders,
                      ),
                    )
                  : '—'}
              </strong>
            </article>
          </div>
          <div className="day-report-hourly-card">
            <span className="day-report-kpi-label">Hourly vs benchmark</span>
            <p className="day-report-hourly-values">
              <strong>
                {exportDayData.benchmarkComparison.actualEarningsPerHour.toFixed(
                  2,
                )}{' '}
                EUR/h
              </strong>
              <span className="day-report-hourly-sep">vs</span>
              <span>
                {exportDayData.benchmarkComparison.expectedEarningsPerHour.toFixed(
                  2,
                )}{' '}
                EUR/h
              </span>
            </p>
            <p
              className={`day-report-delta ${exportDayData.benchmarkComparison.deltaEarningsPerHour >= 0 ? 'is-positive' : 'is-negative'}`}
            >
              {exportDayData.benchmarkComparison.deltaEarningsPerHour >= 0
                ? '+'
                : ''}
              {exportDayData.benchmarkComparison.deltaEarningsPerHour.toFixed(
                2,
              )}{' '}
              EUR/h vs benchmark
            </p>
          </div>
          <div className="offer-actions day-report-exports">
            <button
              type="button"
              className="secondary-btn"
              onClick={downloadJson}
            >
              Export JSON
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={downloadCsv}
            >
              Export CSV
            </button>
          </div>
          {debugMode ? (
            <button
              type="button"
              className="danger-btn day-report-erase-btn"
              onClick={handleEraseDayData}
            >
              Erase saved day data
            </button>
          ) : null}
        </section>
      ) : null}
      {snackbar ? (
        <div
          className={`snackbar ${snackbarExiting ? 'is-exiting' : 'is-entering'}`}
          role="status"
        >
          <span>{snackbar.message}</span>
          <button
            type="button"
            className="snackbar-close-btn"
            onClick={dismissSnackbar}
            aria-label="Close notification"
          >
            ×
          </button>
        </div>
      ) : null}
    </main>
  )
}

export default App
