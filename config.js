/**
 * Central configuration for the project. Loaded before every other script.
 *
 * Also loaded into the service worker by sw.js via importScripts(), so this
 * file must stay worker-safe: no window, document or localStorage references.
 */
const PROJECT_NAME = 'Sayciety';   // Display name: titles, i18n, zip filename
const PROJECT_SLUG = 'sayciety';   // Stable ASCII id: cache and storage keys

const AppConfig = {
    // The back end's address, without a trailing slash. If empty, the app
    // still plays but saves nothing and shows no clouds.
    APP_API: 'https://sayciety-back-end.onrender.com',

    // TODO: set if the app uses Official Intelligence accounts or settings sync
    AUTH_API: ''
};
