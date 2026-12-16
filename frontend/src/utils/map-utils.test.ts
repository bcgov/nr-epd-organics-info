import L, { LatLngTuple } from 'leaflet'

import {
  distanceTo,
  getLegendGraphicUrl,
  isPointInsidePolygon,
} from '@/utils/map-utils'

describe('Test suite for map-utils', () => {
  it('should test distanceTo', () => {
    expect(distanceTo([48, -123], [48, -123])).toBe(0)
    expect(distanceTo({ lat: 48, lng: -123 }, [48, -123])).toBe(0)
    expect(distanceTo(L.latLng([48, -123]), [48, -123])).toBe(0)
  })

  it('should test isPointInsidePolygon', () => {
    let point: LatLngTuple = [48, -123]
    let polygon: LatLngTuple[] = []
    expect(isPointInsidePolygon(point, polygon)).toBe(false)

    polygon = [
      [48, -123],
      [49, -123],
    ]
    expect(isPointInsidePolygon(point, polygon)).toBe(false)

    polygon = [
      [47, -122],
      [49, -123],
      [47, -124],
    ]
    expect(isPointInsidePolygon(point, polygon)).toBe(true)

    expect(isPointInsidePolygon([22, -33], polygon)).toBe(false)
  })

  it('should build WMS GetLegendGraphic URL', () => {
    expect(
      getLegendGraphicUrl({
        name: 'Test Layer',
        url: 'https://openmaps.gov.bc.ca/geo/pub/TEST/ows',
        layers: 'pub:TEST',
        styles: '1778',
        webUrl: 'https://example.com',
      }),
    ).toBe(
      'https://openmaps.gov.bc.ca/geo/pub/TEST/ows?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetLegendGraphic&FORMAT=image%2Fpng&LAYER=pub%3ATEST&STYLE=1778',
    )

    expect(
      getLegendGraphicUrl({
        name: 'Filtered Layer',
        url: 'https://openmaps.gov.bc.ca/geo/pub/TEST/ows',
        layers: 'pub:TEST',
        styles: '1835',
        className: 'wl-pod-sources',
        webUrl: 'https://example.com',
      }),
    ).toBe(
      'https://openmaps.gov.bc.ca/geo/pub/TEST/ows?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetLegendGraphic&FORMAT=image%2Fpng&LAYER=pub%3ATEST&TRANSPARENT=true&STYLE=1835',
    )

    expect(
      getLegendGraphicUrl({
        name: 'No Styles',
        url: 'https://openmaps.gov.bc.ca/geo/pub/TEST/ows?foo=bar',
        layers: 'pub:TEST',
        webUrl: 'https://example.com',
      }),
    ).toBe(
      'https://openmaps.gov.bc.ca/geo/pub/TEST/ows?foo=bar&SERVICE=WMS&VERSION=1.1.1&REQUEST=GetLegendGraphic&FORMAT=image%2Fpng&LAYER=pub%3ATEST',
    )

    expect(
      getLegendGraphicUrl({
        name: 'Missing layers',
        url: 'https://openmaps.gov.bc.ca/geo/pub/TEST/ows',
        webUrl: 'https://example.com',
      }),
    ).toBeUndefined()
  })
})
