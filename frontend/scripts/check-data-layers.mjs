import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'

const DEFAULT_DATA_LAYERS_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../src/constants/data-layers.ts',
)

const MAX_CONCURRENCY = 4

function escapeRegex(value) {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
}

function matchQuotedField(block, fieldName) {
  const re = new RegExp(
    String.raw`\b${escapeRegex(fieldName)}:\s*(['"\x60])((?:(?!\1)[\s\S])*)\1`,
  )
  return block.match(re)?.[2]
}

/**
 * Extract WMS layer definitions from `src/constants/data-layers.ts` without
 * requiring a TypeScript transpiler or Vite path-alias resolution.
 */
export function extractLayers(source) {
  const baseUrlMatch = source.match(
    /const\s+BASE_URL\s*=\s*(['"`])((?:(?!\1)[\s\S])*)\1/,
  )
  const baseUrl = baseUrlMatch?.[2] ?? ''
  if (source.includes('${BASE_URL}') && !baseUrl) {
    throw new Error('data-layers source uses ${BASE_URL} but BASE_URL was not found')
  }
  const expanded = baseUrl ? source.replaceAll('${BASE_URL}', baseUrl) : source

  const layers = []
  const blockRe = /\{([^{}]*)\}/g
  for (const match of expanded.matchAll(blockRe)) {
    const block = match[1]
    const url = matchQuotedField(block, 'url')
    const layerId = matchQuotedField(block, 'layers')
    if (!url || !layerId) continue

    layers.push({
      name: matchQuotedField(block, 'name') ?? layerId,
      url,
      layers: layerId,
      styles: matchQuotedField(block, 'styles'),
    })
  }
  return layers
}

export function buildCapabilitiesUrl(layerUrl) {
  const url = new URL(layerUrl)
  for (const key of [...url.searchParams.keys()]) {
    if (/^(service|request)$/i.test(key)) {
      url.searchParams.delete(key)
    }
  }
  url.searchParams.set('service', 'WMS')
  url.searchParams.set('request', 'GetCapabilities')
  return url.toString()
}

function stripDelimited(input, openToken, closeToken) {
  let out = ''
  let pos = 0
  while (pos < input.length) {
    const start = input.indexOf(openToken, pos)
    if (start === -1) {
      out += input.slice(pos)
      break
    }
    out += input.slice(pos, start)
    const end = input.indexOf(closeToken, start + openToken.length)
    if (end === -1) break
    pos = end + closeToken.length
  }
  return out
}

function stripCommentsAndCdata(xml) {
  return stripDelimited(stripDelimited(xml, '<!--', '-->'), '<![CDATA[', ']]>')
}

function unwrapCdata(text) {
  let out = ''
  let pos = 0
  while (pos < text.length) {
    const start = text.indexOf('<![CDATA[', pos)
    if (start === -1) {
      out += text.slice(pos)
      break
    }
    out += text.slice(pos, start)
    const contentStart = start + '<![CDATA['.length
    const end = text.indexOf(']]>', contentStart)
    if (end === -1) {
      out += text.slice(contentStart)
      break
    }
    out += text.slice(contentStart, end)
    pos = end + ']]>'.length
  }
  return out
}

function extractDirectHeader(block) {
  // Slice up to the first nested child <Layer> (ignoring the opening tag at 0)
  const childMatch = block.slice(1).match(/<(?:\w+:)?Layer\b/)
  return childMatch ? block.slice(0, childMatch.index + 1) : block
}

function extractMatchingLayerHeader(xml, layerName) {
  const nameToken = new RegExp(
    String.raw`<(?:\w+:)?Name>\s*${escapeRegex(layerName)}\s*</(?:\w+:)?Name>`,
  )
  const tagRe = /<\/?(?:\w+:)?Layer\b[^>]*>/g
  const stack = []

  for (const match of xml.matchAll(tagRe)) {
    const tag = match[0]
    if (tag.startsWith('</')) {
      const start = stack.pop()
      if (start === undefined) continue
      const block = xml.slice(start, match.index + tag.length)
      const directHeader = extractDirectHeader(block)
      // Exclude <Style>...</Style> when checking the layer's own <Name>
      const headerWithoutStyles = directHeader.replaceAll(
        /<(?:\w+:)?Style\b[^>]*>[\s\S]*?<\/(?:\w+:)?Style>/g,
        '',
      )
      if (nameToken.test(headerWithoutStyles)) {
        return directHeader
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
  const withoutComments = stripDelimited(xml, '<!--', '-->')

  if (/<(?:\w+:)?(?:Service)?ExceptionReport\b/i.test(withoutComments)) {
    const msgMatch = withoutComments.match(
      /<(?:\w+:)?(?:Service)?Exception(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?(?:Service)?Exception>/i,
    )
    const detail =
      (msgMatch ? unwrapCdata(msgMatch[1]) : '')
        .replaceAll(/\s+/g, ' ')
        .trim() || 'WMS exception report'
    return [detail]
  }

  const cleaned = stripCommentsAndCdata(xml)
  const layerHeader = extractMatchingLayerHeader(cleaned, layerName)
  if (!layerHeader) {
    return [`layer '${layerName}' not found in GetCapabilities`]
  }

  if (styleId) {
    const styleRe = new RegExp(
      String.raw`<(?:\w+:)?Style\b[^>]*>\s*<(?:\w+:)?Name>\s*${escapeRegex(styleId)}\s*</(?:\w+:)?Name>`,
    )
    if (!styleRe.test(layerHeader)) {
      return [`style '${styleId}' not found for layer '${layerName}'`]
    }
  }

  return []
}

function formatError(err) {
  if (!(err instanceof Error)) return String(err)
  if (!err.cause) return err.message
  const cause = err.cause instanceof Error ? err.cause.message : String(err.cause)
  return `${err.message} (${cause})`
}

export async function checkDataLayers(
  layers,
  { fetchFn = fetch, timeoutMs = 20_000, concurrency = MAX_CONCURRENCY } = {},
) {
  const uniqueUrls = [...new Set(layers.map((layer) => layer.url))]
  const capabilitiesByUrl = new Map()
  let nextIndex = 0

  const workerCount = Math.min(Math.max(1, concurrency), uniqueUrls.length)
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < uniqueUrls.length) {
        const layerUrl = uniqueUrls[nextIndex]
        nextIndex += 1
        try {
          const capUrl = buildCapabilitiesUrl(layerUrl)
          const res = await fetchFn(capUrl, {
            signal: AbortSignal.timeout(timeoutMs),
          })
          if (!res.ok) {
            capabilitiesByUrl.set(layerUrl, {
              error: `HTTP ${res.status} from ${capUrl}`,
            })
            continue
          }
          const xml = await res.text()
          capabilitiesByUrl.set(layerUrl, { xml })
        } catch (err) {
          capabilitiesByUrl.set(layerUrl, {
            error: `request failed for ${layerUrl}: ${formatError(err)}`,
          })
        }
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
