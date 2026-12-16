import type { SessionCookie } from '@shared/createAccount'

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const REQUEST_TIMEOUT = 30_000
const MAX_REDIRECTS = 10
const RATE_LIMIT_STATUS = 429
const RATE_LIMIT_RETRIES = 6
const RATE_LIMIT_BASE_DELAY = 2_000
const RATE_LIMIT_MAX_DELAY = 60_000

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const rateLimitDelay = (retryAfter: string | null, attempt: number) => {
  const seconds = Number(retryAfter)
  if (retryAfter && Number.isFinite(seconds)) return seconds * 1000
  const date = retryAfter ? Date.parse(retryAfter) : NaN
  if (Number.isFinite(date)) return Math.max(date - Date.now(), 0)
  return RATE_LIMIT_BASE_DELAY * 2 ** attempt
}

export class RateLimitError extends Error {
  constructor(url: string) {
    super(`Site is rate limiting requests (HTTP 429) at ${new URL(url).pathname}`)
    this.name = 'RateLimitError'
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  followRedirects?: boolean
}

export interface HttpResponse {
  status: number
  url: string
  text: string
  location: string | null
}

export interface SiteResult {
  code: number
  message?: string | null
  isSuccessful?: boolean
}

const readSetCookies = (headers: Headers): string[] => {
  const withGetter = headers as Headers & { getSetCookie?: () => string[] }
  if (typeof withGetter.getSetCookie === 'function') return withGetter.getSetCookie()
  const joined = headers.get('set-cookie')
  return joined ? joined.split(/,(?=\s*[^;,=\s]+=)/) : []
}

const isExpired = (attributes: string[]) =>
  attributes.some((attribute) => {
    const [key, value = ''] = attribute.split('=')
    const name = key.trim().toLowerCase()
    if (name === 'max-age') return Number(value) <= 0
    if (name === 'expires') return Date.parse(value) < Date.now()
    return false
  })

export class HttpSession {
  private cookies: SessionCookie[] = []

  static fromCookies(cookies: SessionCookie[]) {
    const session = new HttpSession()
    session.cookies = cookies.map((cookie) => ({ ...cookie }))
    return session
  }

  exportCookies(): SessionCookie[] {
    return this.cookies.map((cookie) => ({ ...cookie }))
  }

  readCookie(name: string, url: string) {
    const host = new URL(url).hostname
    return this.cookies.find(
      (cookie) =>
        cookie.name === name && (host === cookie.domain || host.endsWith(`.${cookie.domain}`))
    )?.value
  }

  setCookie(name: string, value: string, url: string) {
    const domain = new URL(url).hostname
    this.cookies = this.cookies.filter(
      (cookie) => !(cookie.name === name && cookie.domain === domain)
    )
    this.cookies.push({ name, value, domain })
  }

  async getBuffer(url: string, referer?: string): Promise<Buffer> {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
      headers: {
        'user-agent': USER_AGENT,
        accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        ...(referer ? { referer } : {}),
        cookie: this.cookieHeader(url)
      }
    })
    this.storeCookies(response.headers, url)
    if (response.status !== 200) {
      await response.arrayBuffer()
      throw new Error(`Cannot load ${new URL(url).pathname} (HTTP ${response.status})`)
    }
    return Buffer.from(await response.arrayBuffer())
  }

  async request(url: string, options: RequestOptions = {}): Promise<HttpResponse> {
    const { followRedirects = true } = options
    let currentUrl = url
    let method = options.method ?? 'GET'
    let headers = options.headers ?? {}
    let body = options.body
    let hops = 0
    let rateLimited = 0

    while (hops <= MAX_REDIRECTS) {
      const response = await fetch(currentUrl, {
        method,
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT),
        headers: {
          'user-agent': USER_AGENT,
          'accept-language': 'en-US,en;q=0.9',
          ...headers,
          cookie: this.cookieHeader(currentUrl)
        }
      })
      this.storeCookies(response.headers, currentUrl)

      if (response.status === RATE_LIMIT_STATUS) {
        await response.arrayBuffer()
        if (rateLimited >= RATE_LIMIT_RETRIES) throw new RateLimitError(currentUrl)
        const delay = Math.min(
          rateLimitDelay(response.headers.get('retry-after'), rateLimited),
          RATE_LIMIT_MAX_DELAY
        )
        rateLimited++
        console.log(
          `[CreateAccount] HTTP 429 on ${new URL(currentUrl).pathname}, retry in ${Math.round(delay / 1000)}s`
        )
        await sleep(delay)
        continue
      }

      const location = response.headers.get('location')
      const isRedirect = response.status >= 300 && response.status < 400 && !!location
      if (!followRedirects || !isRedirect) {
        return { status: response.status, url: currentUrl, text: await response.text(), location }
      }

      await response.arrayBuffer()
      hops++
      const keepBody = response.status === 307 || response.status === 308
      currentUrl = new URL(location, currentUrl).href
      method = keepBody ? method : 'GET'
      body = keepBody ? body : undefined
      headers = keepBody ? headers : {}
    }

    throw new Error(`Too many redirects from ${url}`)
  }

  getPage(url: string, referer?: string) {
    return this.request(url, {
      headers: {
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ...(referer ? { referer } : {})
      }
    })
  }

  async getJson<T>(url: string, referer?: string): Promise<T> {
    const response = await this.request(url, {
      headers: {
        accept: 'application/json, text/plain, */*',
        'x-requested-with': 'XMLHttpRequest',
        ...(referer ? { referer } : {})
      }
    })
    return parseJson<T>(response, url)
  }

  async postAjax<T>(
    url: string,
    data: Record<string, string>,
    token: string,
    referer: string
  ): Promise<T> {
    const response = await this.request(url, {
      method: 'POST',
      followRedirects: false,
      headers: {
        accept: 'application/json, text/javascript, */*; q=0.01',
        'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'x-requested-with': 'XMLHttpRequest',
        requestverificationtoken: token,
        origin: new URL(url).origin,
        referer
      },
      body: new URLSearchParams(data).toString()
    })
    return parseJson<T>(response, url)
  }

  async postJson<T>(url: string, data: unknown, token: string, referer: string): Promise<T> {
    const response = await this.request(url, {
      method: 'POST',
      followRedirects: false,
      headers: {
        accept: 'application/json, text/plain, */*',
        'content-type': 'application/json',
        'x-requested-with': 'XMLHttpRequest',
        requestverificationtoken: token,
        __requestverificationtoken: token,
        origin: new URL(url).origin,
        referer
      },
      body: JSON.stringify(data)
    })
    return parseJson<T>(response, url)
  }

  postForm(url: string, data: Record<string, string>, referer: string) {
    return this.request(url, {
      method: 'POST',
      headers: {
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'content-type': 'application/x-www-form-urlencoded',
        origin: new URL(url).origin,
        referer
      },
      body: new URLSearchParams(data).toString()
    })
  }

  private cookieHeader(url: string) {
    const host = new URL(url).hostname
    return this.cookies
      .filter((cookie) => host === cookie.domain || host.endsWith(`.${cookie.domain}`))
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join('; ')
  }

  private storeCookies(headers: Headers, url: string) {
    const host = new URL(url).hostname
    for (const raw of readSetCookies(headers)) {
      const [pair, ...rest] = raw.split(';')
      const separator = pair.indexOf('=')
      if (separator <= 0) continue

      const name = pair.slice(0, separator).trim()
      const value = pair.slice(separator + 1).trim()
      const attributes = rest.map((attribute) => attribute.trim())
      const domainAttribute = attributes.find((attribute) => /^domain=/i.test(attribute))
      const domain = domainAttribute
        ? domainAttribute
            .slice(domainAttribute.indexOf('=') + 1)
            .replace(/^\./, '')
            .toLowerCase()
        : host

      this.cookies = this.cookies.filter(
        (cookie) => !(cookie.name === name && cookie.domain === domain)
      )
      if (!isExpired(attributes)) this.cookies.push({ name, value, domain })
    }
  }
}

export const parseJson = <T>(response: HttpResponse, url: string): T => {
  try {
    return JSON.parse(response.text) as T
  } catch {
    const path = new URL(url).pathname
    throw new Error(`Unexpected response from ${path} (HTTP ${response.status})`)
  }
}

export const expectSuccess = (result: SiteResult, step: string) => {
  if (result.code !== 0) {
    throw new Error(`${step}: ${result.message || `error code ${result.code}`}`)
  }
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
}

const fromCodePoint = (code: number, raw: string) => {
  try {
    return String.fromCodePoint(code)
  } catch {
    return raw
  }
}

export const decodeHtml = (text: string) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (raw, entity: string) => {
    if (entity[0] !== '#') return NAMED_ENTITIES[entity.toLowerCase()] ?? raw
    const hex = entity[1] === 'x' || entity[1] === 'X'
    return fromCodePoint(parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10), raw)
  })

export const readInput = (html: string, key: string) => {
  const pattern = new RegExp(`<input[^>]*\\b(?:id|name)="${escapeRegExp(key)}"[^>]*>`, 'i')
  const tag = html.match(pattern)?.[0]
  const value = tag?.match(/\bvalue="([^"]*)"/i)?.[1]
  return value === undefined ? null : decodeHtml(value)
}

export const requireInput = (html: string, key: string, page: string) => {
  const value = readInput(html, key)
  if (value === null) throw new Error(`${page}: missing ${key}`)
  return value
}
