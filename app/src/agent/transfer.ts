import { startersV1 } from './templates.ts'
import { compileRecipe, limits, type Plan, type Recipe } from './recipe.ts'

const invalid = () =>
  Error('Paste a complete PlaneToPart draft link or model JSON. The link may have been shortened.')
const large = () => Error('The draft is too large. Ask for a smaller assembly or fewer features.')
export const maxPaste = 50000

// A fragment stays out of HTTP requests. Its contents are still visible to
// anyone with the link, including the agent and the user's clipboard.
export function takeDraft() {
  if (!location.hash.startsWith('#draft=')) return
  const hash = location.hash
  try {
    history.replaceState(history.state, '', location.pathname + location.search)
  } catch {
    /* embedded file view */
  }
  return hash
}

export async function readLimited(stream: ReadableStream<Uint8Array>, max: number) {
  const reader = stream.getReader()
  const output = new Uint8Array(max)
  let position = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (position + value.length > max) {
        void reader.cancel().catch(() => {})
        throw large()
      }
      output.set(value, position)
      position += value.length
    }
    return output.slice(0, position)
  } finally {
    reader.releaseLock()
  }
}
const stream = (data: Uint8Array<ArrayBuffer>) =>
  new ReadableStream<BufferSource>({
    start(c) {
      c.enqueue(data)
      c.close()
    },
  })
function encode(raw: Uint8Array) {
  let str = ''
  for (const byte of raw) str += String.fromCharCode(byte)
  return btoa(str).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
function decode(text: string) {
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (ch) => ch.charCodeAt(0))
}

// Keep the common handoff short enough to copy through a chat. Only use a
// versioned example when it reconstructs exactly. Custom assemblies always
// travel as full recipes. Both formats work without a server or database.
function exampleFragment(recipe: Recipe) {
  const starter = startersV1.find((s) => s.model.name === recipe.name)
  if (!starter) return
  const defaults = starter.model.variables || []
  const vars = recipe.variables || []
  if (defaults.length !== vars.length || vars.some((v, i) => v.name !== defaults[i].name)) return
  const candidate = { ...starter.model, ...(vars.length ? { variables: vars } : {}) }
  if (JSON.stringify(candidate) !== JSON.stringify(recipe)) return
  const changes = vars.flatMap((v, i) => (v.formula === defaults[i].formula ? [] : [[i, v.formula]]))
  return '#draft=1e.' + starter.id + '.' + encode(new TextEncoder().encode(JSON.stringify(changes)))
}
function examplePlan(id: string, payload: string): Plan {
  const source = startersV1.find((s) => s.id === id)
  if (!source || payload.length > 9000) throw invalid()
  const model = structuredClone(source.model)
  let edits: unknown
  try {
    edits = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode(payload)))
  } catch {
    throw invalid()
  }
  if (!Array.isArray(edits) || edits.length > (model.variables?.length || 0)) throw invalid()
  let previous = -1
  for (const pair of edits) {
    if (!Array.isArray(pair) || pair.length !== 2) throw invalid()
    const [i, formula] = pair
    if (!Number.isInteger(i) || i <= previous || !model.variables?.[i] || typeof formula !== 'string')
      throw invalid()
    model.variables[i].formula = formula
    previous = i
  }
  return compileRecipe(model)
}
export async function draftHash(plan: Plan) {
  const source = new TextEncoder().encode(JSON.stringify(plan.recipe))
  if (source.length > limits.bytes) throw large()
  const short = exampleFragment(plan.recipe)
  if (short) return short
  let raw = source
  if (typeof CompressionStream !== 'undefined') {
    const packed = await readLimited(
      stream(source).pipeThrough(new CompressionStream('gzip')),
      limits.bytes + 1024,
    )
    if (packed.length < source.length) raw = packed
  }
  return '#draft=1' + (raw === source ? 'j' : 'z') + '.' + encode(raw)
}
export async function parseDraft(value: string): Promise<Plan> {
  if (value.length > maxPaste) throw large()
  const input = value.trim()
  let json: string
  if (input.startsWith('{')) json = input
  else {
    // Never fetch a pasted address. Read only its versioned payload.
    if (!input.startsWith('#draft=') && !/^https?:\/\/[^#\s]+#draft=/.test(input)) throw invalid()
    const example = /^#draft=1e\.([a-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(input.slice(input.indexOf('#')))
    if (example) return examplePlan(example[1], example[2])
    const match = /^#draft=1([jz])\.([A-Za-z0-9_-]+)$/.exec(input.slice(input.indexOf('#')))
    if (!match) throw invalid()
    try {
      let raw = decode(match[2])
      if (match[1] === 'z')
        raw = await readLimited(stream(raw).pipeThrough(new DecompressionStream('gzip')), limits.bytes)
      if (raw.length > limits.bytes) throw large()
      json = new TextDecoder('utf-8', { fatal: true }).decode(raw)
    } catch {
      throw invalid()
    }
  }
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    throw invalid()
  }
  return importRecipe(data)
}

function importRecipe(data: unknown) {
  if (data && typeof data === 'object' && Object.hasOwn(data, 'model') && Object.keys(data).length === 1)
    return compileRecipe((data as { model: unknown }).model)
  return compileRecipe(data)
}

// Pretty-printed JSON can contain more whitespace than a chat link. Limit
// the raw file before reading, then apply the normal 32 KiB model budget.
export async function readRecipeFile(file: Blob) {
  if (file.size > 256 * 1024) throw Error('Choose a JSON draft smaller than 256 KiB.')
  let data: unknown
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()))
  } catch {
    throw Error('Choose a UTF-8 JSON file containing the model recipe.')
  }
  return importRecipe(data).recipe
}
export function recipeText(recipe: Recipe) {
  const pretty = JSON.stringify(recipe, null, 2)
  return pretty.length <= maxPaste ? pretty : JSON.stringify(recipe)
}
