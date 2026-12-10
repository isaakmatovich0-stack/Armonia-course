import crypto from 'node:crypto';

const sections = new Set(['home', 'course', 'store', 'transcription', 'other']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function recordAnalytics({ req, db, section, lessonId = null, env = process.env, now = new Date() }) {
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'production') return { disabled:true };
  const headers = req.headers || {};
  if (headers.dnt === '1' || headers['sec-gpc'] === '1') return { ignored:true };
  if ((section === 'lesson' && (typeof lessonId !== 'string' || !uuid.test(lessonId))) || (section !== 'lesson' && (!sections.has(section) || lessonId !== null))) return { rejected:true };
  const ip = headers['x-real-ip']; const host = headers['x-forwarded-host'] || headers.host;
  if (!env.SESSION_SECRET || typeof ip !== 'string' || !ip || ip.length > 100 || !['www.armoniaconnect.com','armoniaconnect.com'].includes(host) || headers.origin !== `https://${host}`) return { rejected:true };
  if (/bot|crawler|spider|preview|headless|slurp/i.test(String(headers['user-agent'] || ''))) return { ignored:true };
  const hash = crypto.createHmac('sha256', env.SESSION_SECRET).update(`site-analytics:${now.toISOString().slice(0,10)}:${ip}`).digest('hex');
  const { data, error } = await db.rpc('record_site_analytics', { p_client_hash:hash, p_section:section, p_lesson_id:lessonId });
  if (error || typeof data !== 'boolean') throw new Error('Analytics recording unavailable');
  return { recorded:data };
}
export async function readAnalytics(db) {
  const {data,error} = await db.rpc('get_site_analytics');
  if (error || !data || !['total','today','last7Days'].every(key => Number.isSafeInteger(data[key]) && data[key] >= 0) || !Array.isArray(data.sections) || !Array.isArray(data.lessons)) throw new Error('Analytics unavailable');
  return data;
}
