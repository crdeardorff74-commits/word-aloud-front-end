/**
 * Central configuration for the project. Loaded before every other script.
 *
 * Also loaded into the service worker by sw.js via importScripts(), so this
 * file must stay worker-safe: no window, document or localStorage references.
 */
// The name players see. It was 'Word Aloud' until 2026-12-20 and may go back:
// the slug, the address, the repos and the back end all still say word-aloud
// on purpose. To switch, change it here, in manifest.json (name, short_name)
// and in index.html (og:title). The address people are sent to follows the
// name: SHARE_URL below and og:url / og:image in index.html. Both addresses
// serve this same site, so either keeps working.
const PROJECT_NAME = 'Word Mentality';   // Display name: titles, i18n, zip filename
const PROJECT_SLUG = 'word-aloud';   // Stable ASCII id: cache and storage keys

// Slugs this app used before. Data saved under them is carried over (app.js)
// and their caches are cleaned up (sw.js).
const LEGACY_SLUGS = ['sayciety'];

const AppConfig = {
    // The back end's address, without a trailing slash. If empty, the app
    // still plays but saves nothing and shows no clouds. The Render service
    // kept the app's earlier name; players never see this address.
    APP_API: 'https://sayciety-back-end.onrender.com',

    // Where share links point, with a trailing slash
    SHARE_URL: 'https://word-mentality.official-intelligence.art/',

    // The privacy policy, which covers this app
    PRIVACY_URL: 'https://official-intelligence.art/privacy.html',

    // TODO: set if the app uses Official Intelligence accounts or settings sync
    AUTH_API: ''
};
