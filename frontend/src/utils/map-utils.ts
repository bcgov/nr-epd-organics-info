import L, { LatLngTuple, LatLngExpression } from 'leaflet'

import { DataLayer } from '@/interfaces/data-layers'

/**
 * Builds an OGC WMS GetLegendGraphic URL for a GeoBC data layer.
 */
export function getLegendGraphicUrl(layer: DataLayer): string | undefined {
  if (!layer.url || !layer.layers) {
    return undefined
  }
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.1.1',
    REQUEST: 'GetLegendGraphic',
    FORMAT: 'image/png',
    LAYER: layer.layers,
  })
  // GeoServer adds extra blank height to some legends (e.g. Aquifers) when TRANSPARENT=true;
  // only request transparency for layers with CSS filters (wl-pod-*) so white backgrounds aren't darkened.
  if (layer.className) {
    params.set('TRANSPARENT', 'true')
  }
  if (layer.styles) {
    params.set('STYLE', layer.styles)
  }
  const separator = layer.url.includes('?') ? '&' : '?'
  return `${layer.url}${separator}${params.toString()}`
}

export function distanceTo(
  start: LatLngExpression,
  end: LatLngExpression,
  digits = 0,
): number {
  const latlng = L.latLng(start)
  return Number(latlng.distanceTo(end).toFixed(digits))
}

/**
 * Uses Ray Casting algorithm to determine if a point is inside a polygon.
 * Copied from https://stackoverflow.com/questions/31790344/determine-if-a-point-reside-inside-a-leaflet-polygon
 */
export function isPointInsidePolygon(
  point: LatLngTuple,
  polygon: LatLngTuple[],
): boolean {
  const [lat, lng] = point
  let inside = false

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [lati, lngi] = polygon[i]
    const [latj, lngj] = polygon[j]
    const intersect =
      lngi > lng != lngj > lng &&
      lat < ((latj - lati) * (lng - lngi)) / (lngj - lngi) + lati
    if (intersect) {
      inside = !inside
    }
  }

  return inside
}
