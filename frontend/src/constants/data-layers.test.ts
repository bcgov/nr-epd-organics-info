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
  it('builds a GetCapabilities URL without duplicating mixed-case query params', () => {
    expect(
      buildCapabilitiesUrl(
        'https://openmaps.gov.bc.ca/geo/pub/LAYER/ows?SERVICE=WMS&REQUEST=GetCapabilities&foo=1',
      ),
    ).toBe(
      'https://openmaps.gov.bc.ca/geo/pub/LAYER/ows?foo=1&service=WMS&request=GetCapabilities',
    )
  })

  it('accepts a capabilities document containing the layer and style (and when style is omitted)', () => {
    const xml = sampleCapabilities('pub:LAYER_SP', ['7261'])
    expect(checkCapabilitiesXml(xml, 'pub:LAYER_SP', '7261')).toEqual([])
    expect(checkCapabilitiesXml(xml, 'pub:LAYER_SP', undefined)).toEqual([])
  })

  it('does not let nested child layer names or styles satisfy parent checks', () => {
    const xml = `
      <WMS_Capabilities>
        <Capability>
          <Layer>
            <Name>pub:PARENT</Name>
            <Title>Parent &lt;LayerGroup&gt;</Title>
            <Layer>
              <Name>pub:CHILD</Name>
              <Style><Name>9999</Name></Style>
            </Layer>
          </Layer>
        </Capability>
      </WMS_Capabilities>
    `
    expect(checkCapabilitiesXml(xml, 'pub:PARENT', '9999')).toEqual([
      "style '9999' not found for layer 'pub:PARENT'",
    ])
    expect(checkCapabilitiesXml(xml, 'pub:CHILD', '9999')).toEqual([])
  })

  it('extracts double-quoted names containing apostrophes and fails when BASE_URL is missing', () => {
    const extracted = extractLayers(`
      const BASE_URL = 'https://openmaps.gov.bc.ca/geo/pub'
      const layers = [{
        name: "Owner's Reserve",
        url: \`\${BASE_URL}/LAYER/ows\`,
        layers: 'pub:LAYER',
        styles: '1',
      }]
    `)
    expect(extracted).toEqual([
      {
        name: "Owner's Reserve",
        url: 'https://openmaps.gov.bc.ca/geo/pub/LAYER/ows',
        layers: 'pub:LAYER',
        styles: '1',
      },
    ])
    expect(() =>
      extractLayers("const layers = [{ url: `${BASE_URL}/LAYER/ows`, layers: 'pub:LAYER' }]"),
    ).toThrow('BASE_URL')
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

  it('reports WMS 1.1.1, 1.3.0, and namespaced OWS exception reports', () => {
    expect(
      checkCapabilitiesXml(
        '<ServiceExceptionReport><ServiceException>Layer not defined</ServiceException></ServiceExceptionReport>',
        'pub:LAYER_SV',
        '7261',
      ),
    ).toEqual(['Layer not defined'])
    expect(
      checkCapabilitiesXml(
        '<ExceptionReport><Exception exceptionCode="InvalidParameterValue">Unknown layer</Exception></ExceptionReport>',
        'pub:LAYER_SV',
        '7261',
      ),
    ).toEqual(['Unknown layer'])
    expect(
      checkCapabilitiesXml(
        '<ows:ExceptionReport><ows:Exception>OWS failure</ows:Exception></ows:ExceptionReport>',
        'pub:LAYER_SV',
        '7261',
      ),
    ).toEqual(['OWS failure'])
    expect(
      checkCapabilitiesXml(
        '<ServiceExceptionReport><ServiceException><![CDATA[Layer not defined]]></ServiceException></ServiceExceptionReport>',
        'pub:LAYER_SV',
        '7261',
      ),
    ).toEqual(['Layer not defined'])
    expect(
      checkCapabilitiesXml(
        '<ServiceExceptionReport><ServiceException>   </ServiceException></ServiceExceptionReport>',
        'pub:LAYER_SV',
        '7261',
      ),
    ).toEqual(['WMS exception report'])
  })

  it('deduplicates fetches per unique URL and reports HTTP, network cause, and invalid URL failures', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const target = String(input)
      if (target.includes('MISSING')) {
        return new Response('not found', { status: 404 })
      }
      if (target.includes('BOOM')) {
        throw new TypeError('fetch failed', {
          cause: new Error('ENOTFOUND openmaps.gov.bc.ca'),
        })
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
        {
          name: 'Network Error',
          url: 'https://openmaps.gov.bc.ca/geo/pub/BOOM/ows',
          layers: 'pub:BOOM',
          styles: '1',
        },
        {
          name: 'Bad URL',
          url: '/relative/ows',
          layers: 'pub:BAD',
          styles: '1',
        },
      ],
      { fetchFn: fetchMock },
    )

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(result.checkedUrls).toBe(4)
    expect(result.checkedLayers).toBe(5)
    expect(result.failures).toHaveLength(3)
    expect(result.failures[0].reason).toContain('HTTP 404')
    expect(result.failures[1].reason).toContain('ENOTFOUND openmaps.gov.bc.ca')
    expect(result.failures[2].reason).toContain('Invalid URL')
  })
})
