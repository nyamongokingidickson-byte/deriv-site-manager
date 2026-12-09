/**
 * Generates the self-hosted app config bundle from the vendor build.
 *
 * The shipped app resolves its backend portal URL and OAuth app id from compiled
 * `PORTAL_URL` / `CLIENT_ID` constants that are inlined into the main bundle at
 * build time. There is no runtime config file and no source in this repo, so we
 * derive a patched copy of the bundle at build time:
 *
 *   - PORTAL_URL  -> this site's own origin (dylantrades.site), so the app talks
 *                    to /api/appwrite/* on its own domain instead of the vendor's
 *   - CLIENT_ID   -> the operator's Deriv app id, used as the OAuth fallback
 *   - app id      -> defaulted so the app boots with a valid id on first run
 *   - redirect_uri -> <origin>/callback, matching the URL registered with Deriv
 *                     (the app hard-codes <origin>/ which Deriv rejects)
 *
 * The original bundle is kept byte-for-byte; only those literals change, and the
 * script fails loudly if an expected literal goes missing (e.g. the vendor ships
 * a new build under a different hash filename).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const STATIC_DIR = path.join(ROOT, 'static', 'js');

const PORTAL_URL = 'https://dylantrades.site';
const APP_ID = '34J0u7zObmeCX5lnl8zm7';
const SOURCE_NAMES = ['index.52e00649.js'];

function findSource() {
    for (const name of SOURCE_NAMES) {
        const candidate = path.join(STATIC_DIR, name);
        if (fs.existsSync(candidate)) return candidate;
    }
    // Fall back to the largest index.*.js, which is the app bootstrap bundle.
    const candidates = fs
        .readdirSync(STATIC_DIR)
        .filter((f) => /^index\.[0-9a-f]+\.js$/.test(f))
        .map((f) => path.join(STATIC_DIR, f))
        .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
    if (!candidates.length) throw new Error('No index.*.js bundle found in static/js');
    return candidates[0];
}

function replaceAll(haystack, needle, replacement, label) {
    const parts = haystack.split(needle);
    if (parts.length === 1) {
        throw new Error(`Expected literal not found while patching ${label}: ${needle}`);
    }
    return { value: parts.join(replacement), count: parts.length - 1 };
}

function main() {
    const source = findSource();
    let code = fs.readFileSync(source, 'utf8');
    const originalSize = code.length;
    const report = [];

    // 1. Portal (backend API) URL -> this site.
    const portalLiteral = 'PORTAL_URL:"https://www.derivsitemanager.site"';
    const portal = replaceAll(code, portalLiteral, `PORTAL_URL:"${PORTAL_URL}"`, 'PORTAL_URL');
    code = portal.value;
    report.push(`PORTAL_URL -> ${PORTAL_URL} (${portal.count} sites)`);

    // 2. OAuth client id fallback (compiled CLIENT_ID never set).
    const client = replaceAll(code, '.CLIENT_ID||', `.CLIENT_ID||"${APP_ID}"||`, 'CLIENT_ID');
    code = client.value;
    report.push(`CLIENT_ID fallback -> ${APP_ID} (${client.count} sites)`);

    // 3. OAuth redirect URI must match the URL verified with Deriv exactly.
    //    The bundle hard-codes `${window.location.origin}/`. Point it at /callback.
    const redirect = replaceAll(
        code,
        'S=()=>`${window.location.origin}/`',
        'S=()=>`${window.location.origin}${window.__DBOT_CALLBACK_PATH__||"/callback"}`',
        'redirect_uri'
    );
    code = redirect.value;
    report.push(`redirect_uri -> <origin>/callback (${redirect.count} site)`);

    // 4. Seed a default app id so the very first boot has a usable id instead of
    //    null (the app only writes config.app_id once site settings have loaded).
    const seed = `(function(){try{var k="config.app_id";localStorage.getItem(k)||localStorage.setItem(k,"${APP_ID}")}catch(e){}})();`;
    code = seed + code;
    report.push(`DEFAULT_APP_ID seeded -> ${APP_ID}`);

    const outPath = path.join(STATIC_DIR, `index.selfhosted.${APP_ID}.js`);
    fs.writeFileSync(outPath, code);

    // 5. Point index.html at the patched bundle.
    const htmlPath = path.join(ROOT, 'index.html');
    const sourceName = path.basename(source);
    let html = fs.readFileSync(htmlPath, 'utf8');
    const needle = `/static/js/${sourceName}`;
    const replacement = `/static/js/${path.basename(outPath)}`;
    if (html.includes(replacement)) {
        report.push(`index.html already points at ${replacement}`);
    } else {
        const hit = replaceAll(html, needle, replacement, 'index.html script src');
        html = hit.value;
        fs.writeFileSync(htmlPath, html);
        report.push(`index.html -> ${replacement}`);
    }

    console.log(`[selfhost-config] source: ${sourceName} (${originalSize} bytes)`);
    for (const line of report) console.log(`[selfhost-config] ${line}`);
    console.log(`[selfhost-config] wrote ${path.relative(ROOT, outPath)} (${code.length} bytes)`);
}

main();
