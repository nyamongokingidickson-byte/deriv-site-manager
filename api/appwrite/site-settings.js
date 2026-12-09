/**
 * GET /api/appwrite/site-settings?hostname=<host>
 *
 * Self-hosted implementation of the portal endpoint the app calls to learn its
 * per-domain settings (branding, OAuth app ids, suspension state).
 *
 * Runs on this project's own domain, so the app no longer depends on the
 * vendor's portal (www.derivsitemanager.site), which is behind a login page.
 *
 * Configuration (optional):
 *   APPWRITE_ENDPOINT    default https://cloud.appwrite.io/v1
 *   APPWRITE_PROJECT_ID  default inlined below (public project id)
 *   APPWRITE_DATABASE_ID default inlined below
 *   APPWRITE_API_KEY     required to read the sites collection (server-side only)
 *   SITES_COLLECTION_ID  default "sites"
 *
 * If no API key is configured, this returns a working settings document built
 * from site config instead of failing, so the app still boots.
 */

const FALLBACK = {
    endpoint: 'https://cloud.appwrite.io/v1',
    projectId: '694ecaf3002a3fdac460',
    databaseId: '694ed011002cfa2f8929',
    collectionId: 'sites',
};

const APP_ID = '34J0u7zObmeCX5lnl8zm7';
const PORTAL = 'https://dylantrades.site';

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

async function queryAppwrite(host, env) {
    const endpoint = env.APPWRITE_ENDPOINT || FALLBACK.endpoint;
    const projectId = env.APPWRITE_PROJECT_ID || FALLBACK.projectId;
    const databaseId = env.APPWRITE_DATABASE_ID || FALLBACK.databaseId;
    const collectionId = env.SITES_COLLECTION_ID || FALLBACK.collectionId;
    const apiKey = env.APPWRITE_API_KEY;
    if (!apiKey) return null;

    const headers = { 'X-Appwrite-Project': projectId, 'X-Appwrite-Key': apiKey };
    const base = `${endpoint}/databases/${databaseId}/collections/${collectionId}/documents`;
    const queries = [
        `queries[]=${encodeURIComponent(`equal("domains", "${host}")`)}`,
        'queries[]='.concat(encodeURIComponent('limit(1)')),
    ].join('&');

    const res = await fetch(`${base}?${queries}`, { headers });
    if (!res.ok) throw new Error(`Appwrite ${res.status}`);
    const payload = await res.json();
    const doc = (payload.documents || [])[0];
    return doc || null;
}

function shape(doc, host) {
    if (doc) {
        const copy = { ...doc };
        if (copy.$createdAt) copy.createdAt = copy.$createdAt;
        return copy;
    }
    return {
        name: 'Dylantrades',
        brandName: 'Dylantrades',
        domainList: host,
        domains: [host, `www.${host}`],
        suspended: false,
        siteTitle: 'Dylantrades',
        appId: APP_ID,
        newAppId: APP_ID,
        new_app_id: APP_ID,
        oauthScope: 'trade',
        portalUrl: PORTAL,
        signupUrl: 'https://track.deriv.com/_2yZaBZhr48dMjdsyM5hasGNd7ZgqdRLk/1/',
    };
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

    let doc = null;
    let source = 'fallback';
    try {
        doc = await queryAppwrite(host, process.env);
        if (doc) source = 'appwrite';
    } catch (err) {
        // Never break the app because the settings backend is unavailable.
        source = 'fallback_after_error';
    }

    return json(res, 200, { ok: true, source, hostname: host, site: shape(doc, host) });
};
