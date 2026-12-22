import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'

const DEFAULT_DATA_LAYERS_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../src/constants/data-layers.ts',
)

function escapeRegex(value) {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
}

/**
 * Extract WMS layer definitions from `src/constants/data-layers.ts` without
 * requiring a TypeScript transpiler or Vite path-alias resolution.
 */
export function extractLayers(source) {
  const baseUrlMatch = source.match(/const\s+BASE_URL\s*=\s*['"]([^'"]+)['"]/)
  const baseUrl = baseUrlMatch?.[1] ?? ''
  const expanded = source.replaceAll('${BASE_URL}', baseUrl)

  const layers = []
  const blockRe = /\{([^{}]*)\}/g
  for (const match of expanded.matchAll(blockRe)) {
    const block = match[1]
    const urlMatch = block.match(/\burl:\s*(?:`([^`]+)`|'([^']+)'|"([^"]+)")/)
    const layersMatch = block.match(/\blayers:\s*['"]([^'"]+)['"]/)
    if (!urlMatch || !layersMatch) continue

    const nameMatch = block.match(/\bname:\s*['"]([^'"]+)['"]/)
    const stylesMatch = block.match(/\bstyles:\s*['"]([^'"]+)['"]/)
    const url = urlMatch[1] ?? urlMatch[2] ?? urlMatch[3]

    layers.push({
      name: nameMatch?.[1] ?? layersMatch[1],
      url,
      layers: layersMatch[1],
      styles: stylesMatch?.[1],
    })
  }
  return layers
}

export function buildCapabilitiesUrl(layerUrl) {
  const url = new URL(layerUrl)
  url.searchParams.set('service', 'WMS')
  url.searchParams.set('request', 'GetCapabilities')
  return url.toString()
}

function extractMatchingLayerBlock(xml, layerName) {
  const nameToken = new RegExp(
    String.raw`<Name>\s*${escapeRegex(layerName)}\s*</Name>`,
  )
  const tagRe = /<\/?Layer\b[^>]*>/g
  const stack = []

  for (const match of xml.matchAll(tagRe)) {
    const tag = match[0]
    if (tag.startsWith('</')) {
      const start = stack.pop()
      if (start === undefined) continue
      const block = xml.slice(start, match.index + tag.length)
      // Match the direct <Name> of this <Layer>, ignoring child <Layer> elements
      const childIdx = block.indexOf('<Layer', 1)
      const directHeader = childIdx === -1 ? block : block.slice(0, childIdx)
      if (nameToken.test(directHeader)) {
        return block
      }
    } else if (!tag.endsWith('/>')) {
      stack.push(match.index)
    }
  }
  return null
}

/**
 * Validate a WMS GetCapabilities XML document for one layer (and optional style).
 * Returns a list of human-readable errors (empty when valid).
 */
export function checkCapabilitiesXml(xml, layerName, styleId) {
  if (/<(?:Service)?ExceptionReport\b/i.test(xml)) {
    const msgMatch = xml.match(
      /<(?:Service)?Exception(?:\s[^>]*)?>([\s\S]*?)<\/(?:Service)?Exception>/i,
    )
    const detail = msgMatch
      ? msgMatch[1].replaceAll(/\s+/g, ' ').trim()
      : 'WMS exception report'
    return [detail]
  }

  const layerBlock = extractMatchingLayerBlock(xml, layerName)
  if (!layerBlock) {
    return [`layer '${layerName}' not found in GetCapabilities`]
  }

  if (styleId) {
    const styleRe = new RegExp(
      String.raw`<Style\b[^>]*>\s*<Name>\s*${escapeRegex(styleId)}\s*</Name>`,
    )
    if (!styleRe.test(layerBlock)) {
      return [`style '${styleId}' not found for layer '${layerName}'`]
    }
  }

  return []
}

export async function checkDataLayers(
  layers,
  { fetchFn = fetch, timeoutMs = 20_000 } = {},
) {
  const uniqueUrls = [...new Set(layers.map((layer) => layer.url))]
  const capabilitiesByUrl = new Map()

  await Promise.all(
    uniqueUrls.map(async (layerUrl) => {
      const capUrl = buildCapabilitiesUrl(layerUrl)
      try {
        const res = await fetchFn(capUrl, {
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!res.ok) {
          capabilitiesByUrl.set(layerUrl, {
            error: `HTTP ${res.status} from ${capUrl}`,
          })
          return
        }
        const xml = await res.text()
        capabilitiesByUrl.set(layerUrl, { xml })
      } catch (err) {
        capabilitiesByUrl.set(layerUrl, {
          error: `request failed for ${capUrl}: ${err instanceof Error ? err.message : String(err)}`,
        })
      }
    }),
  )

  const failures = []
  for (const layer of layers) {
    const entry = capabilitiesByUrl.get(layer.url)
    if (entry.error) {
      failures.push({ ...layer, reason: entry.error })
      continue
    }
    const errors = checkCapabilitiesXml(entry.xml, layer.layers, layer.styles)
    for (const reason of errors) {
      failures.push({ ...layer, reason })
    }
  }

  return {
    checkedUrls: uniqueUrls.length,
    checkedLayers: layers.length,
    failures,
  }
}

async function main() {
  const filePath = process.argv[2]
    ? resolve(process.argv[2])
    : DEFAULT_DATA_LAYERS_PATH
  const source = await readFile(filePath, 'utf8')
  const layers = extractLayers(source)
  if (layers.length === 0) {
    console.error(`ERROR: no layers extracted from ${filePath}`)
    process.exitCode = 1
    return
  }

  const { checkedUrls, checkedLayers, failures } = await checkDataLayers(layers)
  if (failures.length > 0) {
    console.error(
      `FAIL: ${failures.length} of ${checkedLayers} layers failed (${checkedUrls} unique WMS endpoints checked):`,
    )
    for (const f of failures) {
      console.error(`  - ${f.name} (${f.layers}, style=${f.styles ?? 'none'}): ${f.reason}`)
    }
    process.exitCode = 1
    return
  }

  console.log(
    `PASS: ${checkedLayers} layers verified across ${checkedUrls} unique GeoBC WMS endpoints.`,
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  await main()
}
