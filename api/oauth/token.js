/**
 * POST /api/oauth/token
 *
 * Same-origin OAuth token exchange for the PKCE authorization-code flow.
 *
 * The app posts { grant_type, client_id, code, redirect_uri, code_verifier }
 * here (TOKEN_EXCHANGE_ENDPOINT is "/api/oauth/token"). Proxying through this
 * domain keeps the exchange same-origin, so no CORS prompt, and it works with
 * the app id registered for https://www.dylantrades.site/callback.
 *
 * Deriv is a public PKCE client: the client_id travels in this request anyway,
 * and no client secret is required or stored.
 *
 * If Deriv cannot be reached the endpoint returns JSON (never HTML) with an
 * upstream error, so the app can show a meaningful message; it also keeps the
 * app's built-in direct-exchange fallback available.
 */

const TOKEN_URL = 'https://auth.deriv.com/oauth2/token';
const STAGING_TOKEN_URL = 'https://staging-auth.deriv.com/oauth2/token';
const TIMEOUT_MS = 15000;

function send(res, status, body) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(JSON.stringify(body));
}

function readBody(req) {
    return new Promise((resolve) => {
        if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return resolve(req.body);
        if (typeof req.body === 'string') {
            try {
                return resolve(JSON.parse(req.body));
            } catch {
                return resolve(Object.fromEntries(new URLSearchParams(req.body)));
            }
        }
        let raw = '';
        req.on('data', (chunk) => {
            raw += chunk;
            if (raw.length > 1e6) req.destroy();
        });
        req.on('end', () => {
            try {
                resolve(JSON.parse(raw));
            } catch {
                resolve(Object.fromEntries(new URLSearchParams(raw)));
            }
        });
        req.on('error', () => resolve({}));
    });
}

module.exports = async (req, res) => {
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.statusCode = 204;
        return res.end();
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'invalid_request', error_description: 'POST only' });

    const body = await readBody(req);
    const grantType = body.grant_type || 'authorization_code';
    const clientId = body.client_id;
    const code = body.code;
    const redirectUri = body.redirect_uri;
    const codeVerifier = body.code_verifier;

    if (!clientId || !code || !redirectUri || !codeVerifier) {
        return send(res, 400, {
            error: 'invalid_request',
            error_description: 'Missing one of client_id, code, redirect_uri, code_verifier.',
        });
    }

    const upstream = String(body.environment || '').toLowerCase() === 'staging' ? STAGING_TOKEN_URL : TOKEN_URL;

    const form = new URLSearchParams({
        grant_type: grantType,
        client_id: String(clientId),
        code: String(code),
        redirect_uri: String(redirectUri),
        code_verifier: String(codeVerifier),
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetch(upstream, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
            body: form.toString(),
            signal: controller.signal,
        });
        const text = await response.text();
        let payload;
        try {
            payload = JSON.parse(text);
        } catch {
            payload = { error: 'upstream_error', error_description: text.slice(0, 300) || `HTTP ${response.status}` };
        }
        return send(res, response.status, payload);
    } catch (err) {
        const aborted = err instanceof Error && err.name === 'AbortError';
        return send(res, aborted ? 504 : 502, {
            error: 'network_error',
            error_description: aborted
                ? 'Deriv token endpoint timed out. Please try again.'
                : 'Could not reach the Deriv token endpoint.',
        });
    } finally {
        clearTimeout(timer);
    }
};
