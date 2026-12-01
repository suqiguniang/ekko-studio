import { describe, expect, it } from 'vitest'
import {
  appAccessDdnsUrl,
  ddnsPortFromInput,
  isAppAccessRoute,
  isAppAccessScheme,
  normalizeAccessScheme,
  normalizeDdnsHost,
  normalizeDdnsPort,
  schemeFromInput,
} from '../../packages/server/src/modules/studio/services/app-relay/access-route'
import { isAppEntitlementRequired, isAppLanOpenPairing } from '../../packages/server/src/modules/studio/public/config'

describe('app access route helpers', () => {
  it('accepts only lan and ddns routes', () => {
    expect(isAppAccessRoute('lan')).toBe(true)
    expect(isAppAccessRoute('ddns')).toBe(true)
    expect(isAppAccessRoute('official')).toBe(false)
    expect(isAppAccessRoute('cloudflare')).toBe(false)
    expect(isAppAccessRoute(undefined)).toBe(false)
  })

  it('normalizes a bare host, host:port and pasted URL', () => {
    expect(normalizeDdnsHost('home.example.com')).toBe('home.example.com')
    expect(normalizeDdnsHost('Home.Example.com:8443')).toBe('home.example.com')
    expect(normalizeDdnsHost('http://home.example.com:8443/hermes')).toBe('home.example.com')
    expect(normalizeDdnsHost('192.168.1.15')).toBe('192.168.1.15')
  })

  it('rejects hosts that are not resolvable names or IPv4 literals', () => {
    expect(normalizeDdnsHost('')).toBe('')
    expect(normalizeDdnsHost('not a host')).toBe('')
    expect(normalizeDdnsHost('999.1.1.1')).toBe('')
    expect(normalizeDdnsHost('home.example.com:not-a-port')).toBe('')
    expect(normalizeDdnsHost('-bad.example.com')).toBe('')
  })

  it('keeps valid ports and falls back to the studio port', () => {
    expect(normalizeDdnsPort('8443')).toBe(8443)
    expect(normalizeDdnsPort(0)).toBe(8648)
    expect(normalizeDdnsPort(70000)).toBe(8648)
    expect(normalizeDdnsPort('abc')).toBe(8648)
  })

  it('extracts a port hint from pasted values only', () => {
    expect(ddnsPortFromInput('home.example.com:8443')).toBe(8443)
    expect(ddnsPortFromInput('https://home.example.com:9443/x')).toBe(9443)
    expect(ddnsPortFromInput('home.example.com')).toBeNull()
  })

  it('normalizes the advertised scheme', () => {
    expect(isAppAccessScheme('http')).toBe(true)
    expect(isAppAccessScheme('HTTPS')).toBe(false)
    expect(normalizeAccessScheme('HTTPS')).toBe('https')
    expect(normalizeAccessScheme('ftp')).toBe('http')
    expect(normalizeAccessScheme(undefined, 'https')).toBe('https')
    expect(schemeFromInput('https://home.example.com:8443')).toBe('https')
    expect(schemeFromInput('home.example.com')).toBeNull()
  })

  it('builds the advertised URL from the stored scheme', () => {
    expect(appAccessDdnsUrl({ host: 'home.example.com', port: 8443, scheme: 'http' }, 'https://studio.example.com'))
      .toBe('http://home.example.com:8443')
    expect(appAccessDdnsUrl({ host: 'home.example.com', port: 443, scheme: 'https' }, 'http://192.168.1.15:8648'))
      .toBe('https://home.example.com:443')
    expect(appAccessDdnsUrl({ host: 'home.example.com', port: 443 }, 'https://studio.example.com'))
      .toBe('https://home.example.com:443')
    expect(appAccessDdnsUrl({ host: '', port: 8648, scheme: 'http' }, 'http://192.168.1.15:8648')).toBe('')
  })
})

describe('app pairing gates', () => {
  it('keeps cloud entitlement opt-in and LAN pairing credentials-first by default', () => {
    expect(isAppEntitlementRequired({})).toBe(false)
    expect(isAppEntitlementRequired({ HERMES_APP_ENTITLEMENT_REQUIRED: '1' })).toBe(true)
    expect(isAppEntitlementRequired({ HERMES_APP_ENTITLEMENT_REQUIRED: 'off' })).toBe(false)
    expect(isAppLanOpenPairing({})).toBe(false)
    expect(isAppLanOpenPairing({ HERMES_APP_LAN_OPEN_PAIRING: 'true' })).toBe(true)
  })
})
