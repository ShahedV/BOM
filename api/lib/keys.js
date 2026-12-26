// Key resolution: server-side env vars are the default; browser-provided keys (if any)
// override them for that single request. Nothing here is ever echoed back to the client.

const ENV_MAP = {
  mouser: 'MOUSER_KEY',
  digikeyClientId: 'DIGIKEY_CLIENT_ID',
  digikeySecret: 'DIGIKEY_CLIENT_SECRET',
  tmeClientId: 'TME_CLIENT_ID',
  tmeClientSecret: 'TME_CLIENT_SECRET',
  farnell: 'FARNELL_KEY',
};

export function resolveKeys(payloadKeys) {
  const out = {};
  for (const [field, envName] of Object.entries(ENV_MAP)) {
    out[field] = (process.env[envName] || '').trim();
  }
  for (const [field, value] of Object.entries(payloadKeys || {})) {
    if (typeof value === 'string' && value.trim()) out[field] = value.trim();
  }
  return out;
}

export function configured(keys) {
  return {
    mouser: !!keys.mouser,
    digikey: !!(keys.digikeyClientId && keys.digikeySecret),
    tme: !!(keys.tmeClientId && keys.tmeClientSecret),
    farnell: !!keys.farnell,
  };
}

export function serverConfigured() {
  return configured(resolveKeys({}));
}

// Non-secret diagnostics: lengths only, plus the endpoint hosts actually in use.
// Handy for checking that the right env var landed and whether a value looks truncated.
export function diagnostics() {
  const k = resolveKeys({});
  const host = (u) => { try { return new URL(u).host; } catch (e) { return String(u); } };
  return {
    mouser: { keyLength: (k.mouser || '').length },
    digikey: {
      clientIdLength: (k.digikeyClientId || '').length,
      secretLength: (k.digikeySecret || '').length,
      base: host(process.env.DIGIKEY_BASE || 'https://api.digikey.com'),
      apiVersion: String(process.env.DIGIKEY_API_VERSION || 'v4'),
    },
    tme: {
      clientIdLength: (k.tmeClientId || '').length,
      secretLength: (k.tmeClientSecret || '').length,
      base: host(process.env.TME_BASE || 'https://api.tme.eu'),
      country: process.env.TME_COUNTRY || 'PL',
    },
    farnell: { keyLength: (k.farnell || '').length },
    fx: true,
  };
}
