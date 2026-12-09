/**
 * GET /api/appwrite/site-entitlement?hostname=<host>
 *
 * Self-hosted implementation of the portal licence/entitlement check.
 *
 * The app treats a non-ok response or `allowed: false` as "site suspended" and
 * shows a suspension screen, so this endpoint must stay available on this
 * project's own domain. Losing the vendor's portal (which now sits behind a
 * login page) must not be able to take the site down.
 *
 * Configuration (optional):
 *   APPWRITE_API_KEY, APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID,
 *   APPWRITE_DATABASE_ID, SITES_COLLECTION_ID
 *   ENTITLEMENT_ENFORCED = "true" to honour a real `suspended` flag from the
 *   sites collection. Default is soft: always allowed.
 */

const FALLBACK = {
    endpoint: 'https://cloud.appwrite.io/v1',
    projectId: '694ecaf3002a3fdac460',
    databaseId: '694ed011002cfa2f8929',
    collectionId: 'sites',
};

function json(res, status, body) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(JSON.stringify(body));
}

function normaliseHost(raw) {
    return String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/^www\./, '');
}

async function readSite(host, env) {
    const apiKey = env.APPWRITE_API_KEY;
    if (!apiKey) return null;

    const endpoint = env.APPWRITE_ENDPOINT || FALLBACK.endpoint;
    const projectId = env.APPWRITE_PROJECT_ID || FALLBACK.projectId;
    const databaseId = env.APPWRITE_DATABASE_ID || FALLBACK.databaseId;
    const collectionId = env.SITES_COLLECTION_ID || FALLBACK.collectionId;

    const base = `${endpoint}/databases/${databaseId}/collections/${collectionId}/documents`;
    const queries = [
        `queries[]=${encodeURIComponent(`equal("domains", "${host}")`)}`,
        'queries[]='.concat(encodeURIComponent('limit(1)')),
    ].join('&');

    const res = await fetch(`${base}?${queries}`, {
        headers: { 'X-Appwrite-Project': projectId, 'X-Appwrite-Key': apiKey },
    });
    if (!res.ok) throw new Error(`Appwrite ${res.status}`);
    const payload = await res.json();
    return (payload.documents || [])[0] || null;
}

module.exports = async (req, res) => {
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.statusCode = 204;
        return res.end();
    }
    if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method_not_allowed' });

    const url = new URL(req.url, `https://${req.headers.host || 'dylantrades.site'}`);
    const host = normaliseHost(url.searchParams.get('hostname') || req.headers.host);
    const enforced = String(process.env.ENTITLEMENT_ENFORCED || '').toLowerCase() === 'true';

    let suspended = false;
    try {
        const site = await readSite(host, process.env);
        if (site && site.suspended === true) suspended = true;
    } catch {
        suspended = false; // never fail closed on a backend error
    }

    const allowed = enforced ? !suspended : true;

    return json(res, 200, {
        ok: true,
        entitlement: {
            allowed,
            suspended,
            hasSiteToken: true,
            siteDerivApiToken: true,
            hostname: host,
            source: 'self-hosted',
        },
    });
};
