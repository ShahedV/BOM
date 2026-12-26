// GET /api/config — tells the UI which providers have keys configured on the server.
// Never returns key values, only booleans.

import { serverConfigured, diagnostics } from './lib/keys.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });
  const conf = serverConfigured();
  return res.status(200).json({
    providers: [
      { id: 'mouser', label: 'Mouser', configured: conf.mouser },
      { id: 'digikey', label: 'DigiKey', configured: conf.digikey },
      { id: 'tme', label: 'TME', configured: conf.tme },
      { id: 'farnell', label: 'Farnell', configured: conf.farnell },
    ],
    anyConfigured: Object.values(conf).some(Boolean),
    diagnostics: diagnostics(),
  });
}
