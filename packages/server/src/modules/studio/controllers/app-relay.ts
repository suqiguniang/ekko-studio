import type { Context } from 'koa'
import { getAppRelayClient } from '../services/app-relay/client'
import {
  APP_RELAY_CONNECTION_ID,
  ensureAppRelayHostClient,
  stopAppRelayHostClient,
} from '../services/app-relay/connection'
import { getAppRelayDeviceIdentity } from '../public/system-info'
import {
  appRelayUrlForRoute,
  getAppRelayRoute,
  isAppRelayRoute,
} from '../services/app-relay/route'
import {
  appAccessDdnsUrl,
  getAppAccessSettings,
  setAppAccessSettings,
} from '../services/app-relay/access-route'
import { getLanBackendUrlForRequest } from '../services/network/lan-discovery'
import { config } from '../public/config'

function appRelayResponse(relay: Record<string, unknown>) {
  return { relay }
}

export async function getAppRelayStatusController(ctx: Context) {
  const client = getAppRelayClient(APP_RELAY_CONNECTION_ID)
  const route = await getAppRelayRoute()
  ctx.body = appRelayResponse(
    {
      ...(client?.status() || {
        connected: false,
        machineId: (await getAppRelayDeviceIdentity()).device_id,
        pairingCode: '',
        pairingExpiresAt: 0,
      }),
      route,
      relayUrl: appRelayUrlForRoute(route),
    },
  )
}

export async function connectAppRelayController(ctx: Context) {
  const requestedRoute = (ctx.request?.body as Record<string, unknown> | undefined)?.route
  if (requestedRoute != null && !isAppRelayRoute(requestedRoute)) {
    ctx.status = 400
    ctx.body = { error: 'invalid_app_relay_route' }
    return
  }
  const client = await ensureAppRelayHostClient(isAppRelayRoute(requestedRoute) ? requestedRoute : undefined)
  if (!client || !await client.waitForConnected(8000)) {
    ctx.status = 502
    ctx.body = { error: 'Failed to connect App relay' }
    return
  }

  const pairing = await client.requestPairingCode(8000)
  const route = await getAppRelayRoute()
  ctx.body = appRelayResponse({ ...client.status(), ...pairing, route, relayUrl: appRelayUrlForRoute(route) })
}

export async function updateAppRelayRouteController(ctx: Context) {
  const requestedRoute = (ctx.request?.body as Record<string, unknown> | undefined)?.route
  if (!isAppRelayRoute(requestedRoute)) {
    ctx.status = 400
    ctx.body = { error: 'invalid_app_relay_route' }
    return
  }
  const client = await ensureAppRelayHostClient(requestedRoute)
  if (!client || !await client.waitForConnected(8000)) {
    ctx.status = 502
    ctx.body = { error: 'app_relay_unavailable' }
    return
  }
  ctx.body = appRelayResponse({
    ...client.status(),
    route: requestedRoute,
    relayUrl: appRelayUrlForRoute(requestedRoute),
  })
}

export async function refreshAppRelayPairingController(ctx: Context) {
  const client = getAppRelayClient(APP_RELAY_CONNECTION_ID)
  if (!client?.isConnected()) {
    ctx.status = 409
    ctx.body = { error: 'App relay is not connected' }
    return
  }
  const pairing = await client.requestPairingCode(8000)
  ctx.body = appRelayResponse({ ...client.status(), ...pairing })
}

export async function disconnectAppRelayController(ctx: Context) {
  stopAppRelayHostClient()
  const route = await getAppRelayRoute()
  ctx.body = appRelayResponse({
    connected: false,
    machineId: (await getAppRelayDeviceIdentity()).device_id,
    pairingCode: '',
    pairingExpiresAt: 0,
    route,
    relayUrl: appRelayUrlForRoute(route),
  })
}


function requestEntryUrls(ctx: Context) {
  const remoteAddress = String(ctx.req?.socket?.remoteAddress || ctx.ip || '')
  const forwardedProto = String(typeof ctx.get === 'function' ? ctx.get('x-forwarded-proto') : '').split(',')[0]?.trim().toLowerCase()
  const protocol = forwardedProto === 'https' || ctx.protocol === 'https' ? 'https' : 'http'
  const host = String(ctx.host || (typeof ctx.get === 'function' ? ctx.get('host') : '') || '').trim()
  const requestOrigin = host ? `${protocol}://${host}` : ''
  return {
    origin: requestOrigin,
    // The LAN entry must be a local address even when this page is opened
    // through a DDNS/reverse-proxy host.
    lanUrl: getLanBackendUrlForRequest(remoteAddress, '', config.port),
  }
}

async function appAccessPayload(ctx: Context) {
  const settings = await getAppAccessSettings()
  const { origin, lanUrl } = requestEntryUrls(ctx)
  const ddnsUrl = appAccessDdnsUrl(settings.ddns, origin)
  return {
    route: settings.route,
    ddns: settings.ddns,
    lan_url: lanUrl,
    ddns_url: ddnsUrl,
    resolved_url: settings.route === 'ddns' && ddnsUrl ? ddnsUrl : lanUrl,
  }
}

/** GET /api/app-relay/access - device interconnection entry (LAN or DDNS). */
export async function getAppAccessController(ctx: Context) {
  ctx.body = { access: await appAccessPayload(ctx) }
}

/** PUT /api/app-relay/access - select the entry and store the DDNS host/port. */
export async function updateAppAccessController(ctx: Context) {
  const body = (ctx.request?.body || {}) as Record<string, unknown>
  try {
    await setAppAccessSettings({
      route: body.route,
      ddns: body.ddns && typeof body.ddns === 'object'
        ? body.ddns as { host?: unknown; port?: unknown }
        : undefined,
    })
  } catch (error) {
    const code = error instanceof Error ? error.message : 'invalid_app_access_route'
    ctx.status = 400
    ctx.body = { error: code }
    return
  }
  ctx.body = { access: await appAccessPayload(ctx) }
}
