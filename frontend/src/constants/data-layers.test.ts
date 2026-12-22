import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DATA_LAYER_GROUPS } from './data-layers'
import {
  buildCapabilitiesUrl,
  checkCapabilitiesXml,
  checkDataLayers,
  extractLayers,
} from '../../scripts/check-data-layers.mjs'

const ALL_LAYERS = DATA_LAYER_GROUPS.flatMap((group) => group.layers)

const sampleCapabilities = (layerName: string, styleNames: string[] = []) => `
<?xml version="1.0" encoding="UTF-8"?>
<WMS_Capabilities>
  <Service><Name>WMS</Name></Service>
  <Capability>
    <Layer>
      <Title>DataBC Public Web Map Service</Title>
      <Layer queryable="1">
        <Name>${layerName}</Name>
        <Title>Example Layer</Title>
        ${styleNames
          .map((s) => `<Style><Name>${s}</Name><Title>Style ${s}</Title></Style>`)
          .join('\n')}
      </Layer>
    </Layer>
  </Capability>
</WMS_Capabilities>
`

describe('DATA_LAYER_GROUPS', () => {
  it('defines valid GeoBC WMS URLs, matching layer names, and catalogue URLs', () => {
    expect(ALL_LAYERS.length).toBeGreaterThan(0)
    for (const layer of ALL_LAYERS) {
      expect(layer.name.trim(), 'layer name').not.toBe('')
      expect(layer.url, `${layer.name} url`).toMatch(
        /^https:\/\/openmaps\.gov\.bc\.ca\/geo\/pub\/[^/]+\/ows$/,
      )
      const expectedLayerId = layer.url
        .replace('https://openmaps.gov.bc.ca/geo/pub/', '')
        .replace('/ows', '')
      expect(layer.layers, `${layer.name} layers`).toBe(
        `pub:${expectedLayerId}`,
      )
      expect(layer.webUrl, `${layer.name} webUrl`).toMatch(
        /^https:\/\/catalogue\.data\.gov\.bc\.ca\/dataset\//,
      )
    }
  })

  it('matches what scripts/check-data-layers.mjs extracts from data-layers.ts', () => {
    const source = readFileSync(
      resolve(__dirname, 'data-layers.ts'),
      'utf8',
    )
    const extracted = extractLayers(source)
    expect(extracted).toEqual(
      ALL_LAYERS.map(({ name, url, layers, styles }) => ({
        name,
        url,
        layers,
        styles,
      })),
    )
  })
})

describe('check-data-layers helpers', () => {
  it('builds a GetCapabilities URL without duplicating query params', () => {
    expect(
      buildCapabilitiesUrl('https://openmaps.gov.bc.ca/geo/pub/LAYER/ows'),
    ).toBe(
      'https://openmaps.gov.bc.ca/geo/pub/LAYER/ows?service=WMS&request=GetCapabilities',
    )
  })

  it('accepts a capabilities document containing the layer and style', () => {
    const xml = sampleCapabilities('pub:LAYER_SP', ['7261'])
    expect(checkCapabilitiesXml(xml, 'pub:LAYER_SP', '7261')).toEqual([])
  })

  it('reports missing or renamed layer names', () => {
    const xml = sampleCapabilities('pub:LAYER_SP', ['7261'])
    expect(checkCapabilitiesXml(xml, 'pub:LAYER_SV', '7261')).toEqual([
      "layer 'pub:LAYER_SV' not found in GetCapabilities",
    ])
  })

  it('reports missing style IDs', () => {
    const xml = sampleCapabilities('pub:LAYER_SP', ['1830'])
    expect(checkCapabilitiesXml(xml, 'pub:LAYER_SP', '7261')).toEqual([
      "style '7261' not found for layer 'pub:LAYER_SP'",
    ])
  })

  it('reports WMS exception reports', () => {
    const xml =
      '<ServiceExceptionReport><ServiceException>Layer not defined</ServiceException></ServiceExceptionReport>'
    expect(checkCapabilitiesXml(xml, 'pub:LAYER_SV', '7261')).toEqual([
      'Layer not defined',
    ])
  })

  it('deduplicates fetches per unique URL and reports HTTP failures', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes('MISSING')) {
        return new Response('not found', { status: 404 })
      }
      return new Response(sampleCapabilities('pub:SHARED', ['1', '2']), {
        status: 200,
      })
    })

    const result = await checkDataLayers(
      [
        {
          name: 'Shared Style 1',
          url: 'https://openmaps.gov.bc.ca/geo/pub/SHARED/ows',
          layers: 'pub:SHARED',
          styles: '1',
        },
        {
          name: 'Shared Style 2',
          url: 'https://openmaps.gov.bc.ca/geo/pub/SHARED/ows',
          layers: 'pub:SHARED',
          styles: '2',
        },
        {
          name: 'Missing Layer',
          url: 'https://openmaps.gov.bc.ca/geo/pub/MISSING/ows',
          layers: 'pub:MISSING',
          styles: '9',
        },
      ],
      { fetchFn: fetchMock },
    )

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.checkedUrls).toBe(2)
    expect(result.checkedLayers).toBe(3)
    expect(result.failures).toHaveLength(1)
    expect(result.failures[0].name).toBe('Missing Layer')
    expect(result.failures[0].reason).toContain('HTTP 404')
  })
})
