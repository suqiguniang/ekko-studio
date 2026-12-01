import { config } from '../../public/config'
import { readAppConfig, writeAppConfig } from '../config/app-config'

// Device interconnection entry: the LAN address this Studio is reachable on,
// or an operator-provided DDNS host/port used from outside the local network.
export type AppAccessRoute = 'lan' | 'ddns'

export const DEFAULT_APP_ACCESS_ROUTE: AppAccessRoute = 'lan'

export type AppAccessScheme = 'http' | 'https'

export interface AppAccessDdns {
  host: string
  port: number
  scheme: AppAccessScheme
}

export interface AppAccessSettings {
  route: AppAccessRoute
  ddns: AppAccessDdns
}

const HOST_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/

export function isAppAccessRoute(value: unknown): value is AppAccessRoute {
  return value === 'lan' || value === 'ddns'
}

export function isAppAccessScheme(value: unknown): value is AppAccessScheme {
  return value === 'http' || value === 'https'
}

export function normalizeAccessScheme(value: unknown, fallback: AppAccessScheme = 'http'): AppAccessScheme {
  const scheme = String(value ?? '').trim().toLowerCase()
  return isAppAccessScheme(scheme) ? scheme : fallback
}

/** Scheme hinted inside a pasted value, when one was given. */
export function schemeFromInput(value: unknown): AppAccessScheme | null {
  const match = String(value ?? '').trim().toLowerCase().match(/^(https?):\/\//)
  return match ? (match[1] as AppAccessScheme) : null
}

/** Accepts `host`, `host:port`, or a pasted `http(s)://host[:port]/...` URL. */
export function normalizeDdnsHost(value: unknown): string {
  let host = String(value ?? '').trim().toLowerCase()
  if (!host) return ''
  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
  host = host.split('/')[0].split('?')[0].split('#')[0]
  if (host.includes(':')) {
    const [name, port] = host.split(':')
    if (!/^\d{1,5}$/.test(port || '')) return ''
    host = name
  }
  if (!host) return ''
  if (IPV4_RE.test(host)) {
    const octets = host.split('.').map(Number)
    return octets.every(octet => octet >= 0 && octet <= 255) ? host : ''
  }
  return HOST_RE.test(host) ? host : ''
}

export function normalizeDdnsPort(value: unknown, fallback = config.port): number {
  const port = Number(value)
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : fallback
}

/** Port hinted inside the pasted value, when one was given. */
export function ddnsPortFromInput(value: unknown): number | null {
  const raw = String(value ?? '').trim()
  const match = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').match(/^[^/:?#]+:(\d{1,5})(?:[/?#]|$)/i)
  if (!match) return null
  const port = Number(match[1])
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null
}

export async function getAppAccessSettings(): Promise<AppAccessSettings> {
  const stored = await readAppConfig()
  const route = isAppAccessRoute(stored.appAccessRoute) ? stored.appAccessRoute : DEFAULT_APP_ACCESS_ROUTE
  return {
    route,
    ddns: {
      host: String(stored.appAccessDdnsHost || '').trim(),
      port: normalizeDdnsPort(stored.appAccessDdnsPort),
      scheme: normalizeAccessScheme(stored.appAccessDdnsScheme),
    },
  }
}

export async function setAppAccessSettings(input: {
  route?: unknown
  ddns?: { host?: unknown; port?: unknown; scheme?: unknown }
}): Promise<AppAccessSettings> {
  const current = await getAppAccessSettings()
  const route = input.route === undefined
    ? current.route
    : (isAppAccessRoute(input.route) ? input.route : null)
  if (!route) throw new Error('invalid_app_access_route')

  let host = current.ddns.host
  let port = current.ddns.port
  let scheme = current.ddns.scheme
  if (input.ddns) {
    if (input.ddns.host !== undefined) {
      host = normalizeDdnsHost(input.ddns.host)
      if (!host && String(input.ddns.host).trim()) throw new Error('invalid_app_access_ddns_host')
      // A pasted URL also carries the scheme and an optional port.
      const pastedScheme = schemeFromInput(input.ddns.host)
      if (pastedScheme && input.ddns.scheme === undefined) scheme = pastedScheme
      const pastedPort = ddnsPortFromInput(input.ddns.host)
      if (pastedPort && input.ddns.port === undefined) port = pastedPort
    }
    if (input.ddns.port !== undefined) port = normalizeDdnsPort(input.ddns.port)
    if (input.ddns.scheme !== undefined) {
      if (!isAppAccessScheme(String(input.ddns.scheme).trim().toLowerCase())) throw new Error('invalid_app_access_ddns_scheme')
      scheme = normalizeAccessScheme(input.ddns.scheme)
    }
  }
  if (route === 'ddns' && !host) throw new Error('app_access_ddns_host_required')

  await writeAppConfig({
    appAccessRoute: route,
    appAccessDdnsHost: host,
    appAccessDdnsPort: port,
    appAccessDdnsScheme: scheme,
  })
  return { route, ddns: { host, port, scheme } }
}

/** `scheme://host:port` for a configured DDNS entry, or '' when unset. */
export function appAccessDdnsUrl(ddns: Pick<AppAccessDdns, 'host' | 'port' | 'scheme'> | { host: string; port: number; scheme?: unknown }, origin = ''): string {
  if (!ddns.host) return ''
  const fallback: AppAccessScheme = String(origin || '').trim().toLowerCase().startsWith('https://') ? 'https' : 'http'
  const scheme = normalizeAccessScheme(ddns.scheme, fallback)
  return `${scheme}://${ddns.host}:${ddns.port}`
}

/** URL advertised to App devices for the selected entry. */
export async function resolveAppAccessUrl(lanUrl: string, origin = ''): Promise<string> {
  const settings = await getAppAccessSettings()
  if (settings.route === 'ddns') {
    const url = appAccessDdnsUrl(settings.ddns, origin)
    if (url) return url
  }
  return lanUrl
}
