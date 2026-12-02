import crypto from 'node:crypto';

// Visits are approximate page loads, not unique people; no cookies or visitor IDs.
export async function recordStoreView({ req, db, env = process.env, now = new Date() }) {
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'production') return { disabled: true };
  const ip = req.headers['x-real-ip'];
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const origin = req.headers.origin;
  if (!env.SESSION_SECRET || typeof ip !== 'string' || !ip || ip.length > 100 ||
      !host || origin !== `https://${host}` || !['www.armoniaconnect.com', 'armoniaconnect.com'].includes(host)) {
    return { rejected: true };
  }
  if (/bot|crawler|spider|preview|headless|slurp/i.test(String(req.headers['user-agent'] || ''))) return { ignored: true };
  // Rotate once per UTC day: the hash cannot track the same IP across days.
  const hash = crypto.createHmac('sha256', env.SESSION_SECRET).update(`store-views:${now.toISOString().slice(0, 10)}:${ip}`).digest('hex');
  const { data, error } = await db.rpc('record_store_view', { p_client_hash: hash });
  if (error || typeof data !== 'boolean') throw new Error('Store view recording unavailable');
  return { recorded: data };
}

export async function readStoreViews(db) {
  const { data, error } = await db.rpc('get_store_views');
  if (error || !data || !['total', 'today', 'last7Days'].every(k => Number.isSafeInteger(data[k]) && data[k] >= 0)) throw new Error('Store view statistics unavailable');
  return data;
}
