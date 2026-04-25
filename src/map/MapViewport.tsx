import { useMemo } from 'react'
import {
  MapContainer,
  Marker,
  Polyline,
  TileLayer,
  useMap,
} from 'react-leaflet'
import { divIcon, type LatLngExpression } from 'leaflet'
import type { LivePosition } from '../location/useGeolocation'

interface MapViewportProps {
  position: LivePosition | null
  routePoints?: LatLngExpression[]
  onRecenter?: () => void
}

const DEFAULT_CENTER: LatLngExpression = [59.437, 24.747]

const riderIcon = divIcon({
  className: 'rider-marker',
  html: '<span></span>',
  iconSize: [20, 20],
})

function RecenterButton({
  position,
  onRecenter,
}: {
  position: LivePosition | null
  onRecenter?: () => void
}) {
  const map = useMap()

  const handleRecenter = () => {
    const nextCenter: LatLngExpression = position
      ? [position.latitude, position.longitude]
      : DEFAULT_CENTER
    map.setView(nextCenter, 18, { animate: true })
    onRecenter?.()
  }

  return (
    <button type="button" className="map-recenter-btn" onClick={handleRecenter}>
      Recenter
    </button>
  )
}

export function MapViewport({
  position,
  routePoints,
  onRecenter,
}: MapViewportProps) {
  const center = useMemo<LatLngExpression>(() => {
    if (!position) {
      return DEFAULT_CENTER
    }
    return [position.latitude, position.longitude]
  }, [position])

  const markerPosition = position
    ? ([position.latitude, position.longitude] as LatLngExpression)
    : null

  return (
    <div className="map-canvas" aria-label="map viewport">
      <MapContainer
        center={center}
        zoom={15}
        scrollWheelZoom={true}
        className="leaflet-map"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {markerPosition ? (
          <Marker position={markerPosition} icon={riderIcon} />
        ) : null}
        {routePoints && routePoints.length > 1 ? (
          <Polyline positions={routePoints} color="#22c55e" weight={5} />
        ) : null}
        <RecenterButton position={position} onRecenter={onRecenter} />
      </MapContainer>
      <div className="noise-layer" aria-hidden="true" />
    </div>
  )
}
