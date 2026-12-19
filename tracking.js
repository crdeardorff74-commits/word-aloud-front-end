/**
 * Tracking: anonymous visit counts for the admin page
 * (official-intelligence.art/admin/word-aloud/).
 *
 * Sends the same random player id answers carry, the kind of device, the
 * language, and the ?aud= / ?via= tags the page was opened with. Nothing
 * personal. Fire-and-forget: a failure never gets in the player's way.
 *
 * Nothing is sent (universal rule 0: dev loads must not reach the stats):
 *   - from localhost or a file
 *   - after ?track=false, which sticks to the browser until ?track=true
 *     (api.js reads it, and also marks that browser's answers as test data)
 *   - from automated browsers and Netlify's per-deploy preview addresses
 * Bots are dropped by the server too.
 */
const Tracking = (() => {
    let on = false;

    function decideEnabled() {
        const host = location.hostname || '';
        if (!host || location.protocol === 'file:') return false;
        if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return false;
        // Screenshot and test browsers pass for Chrome, and each arrives with
        // empty storage, so every one would count as a new visitor
        if (navigator.webdriver) return false;
        // <id>--word-aloud.netlify.app: a separate origin, and a fresh id, per deploy
        if (host.includes('--')) return false;
        return Api.enabled && !Api.trackOptOut;
    }

    function device() {
        const agent = navigator.userAgent || '';
        if (/iPad|Tablet/i.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return 'tablet';
        if (/Mobi|Android|iPhone/i.test(agent)) return 'mobile';
        return 'desktop';
    }

    function installed() {
        try {
            return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
        } catch (e) {
            return false;
        }
    }

    function post(path, body) {
        if (!on) return;
        try {
            fetch(AppConfig.APP_API + path, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...body, playerId: Api.playerId(), test: Api.testMode }),
                keepalive: true   // Lets it outlive a page that is closing
            }).catch(() => {});
        } catch (e) { /* never in the player's way */ }
    }

    function init() {
        on = decideEnabled();

        // ?via=<platform> marks an arrival through a shared link. Read it,
        // then take it (and ?track) out of the address bar, so a bookmark or
        // a re-share doesn't count later visits as arrivals too.
        let via = null;
        try {
            const params = new URLSearchParams(location.search);
            via = params.get('via');
            if (params.has('via') || params.has('track')) {
                params.delete('via');
                params.delete('track');
                const query = params.toString();
                history.replaceState(null, '', location.pathname + (query ? `?${query}` : '') + location.hash);
            }
        } catch (e) { /* no address to tidy */ }

        post('/api/visits', {
            via,
            audience: Audience.get(),   // ?aud=<tag>: family and friends links
            device: device(),
            installed: installed(),
            language: I18n.getLanguage(),
            version: PAGE_VERSION
        });
    }

    return {
        init,
        enabled: () => on,
        share: (platform) => post('/api/events', { kind: 'share', detail: platform })
    };
})();
