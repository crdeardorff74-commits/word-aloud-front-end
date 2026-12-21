/**
 * Tracking: anonymous visit counts for the admin page
 * (official-intelligence.art/admin/word-aloud/).
 *
 * Sends the same random player id answers carry, the kind of device, the
 * language, and the ?aud= / ?via= tags the page was opened with. Also what
 * the page is running on (system, browser, phone model) and how far the
 * player got toward answering by voice, to tell where the microphone works.
 * Nothing personal. Fire-and-forget: a failure never gets in the player's way.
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

    /** The kind of browser, for telling which ones can't recognize speech. */
    function browser() {
        const agent = navigator.userAgent || '';
        if (inApp()) return 'webview';
        if (/SamsungBrowser/i.test(agent)) return 'samsung';
        if (/EdgA?\//i.test(agent)) return 'edge';
        if (/OPR\/|Opera/i.test(agent)) return 'opera';
        if (/Firefox|FxiOS/i.test(agent)) return 'firefox';
        if (/Chrome|CriOS/i.test(agent)) return 'chrome';
        if (/Safari/i.test(agent)) return 'safari';
        return 'other';
    }

    /**
     * Inside another app's built-in browser (a link tapped in Messenger,
     * Instagram, the Google app, a mail app...). Those usually can't use the
     * microphone, so speech fails there however often it is tried.
     */
    function inApp() {
        const agent = navigator.userAgent || '';
        return /; wv\)|\bFBAN\b|\bFBAV\b|FB_IAB|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly|GSA\/|Pinterest|LinkedInApp/i.test(agent);
    }

    /** [system, version] from the user agent. */
    function system() {
        const agent = navigator.userAgent || '';
        let found = /Android ([\d.]+)/i.exec(agent);
        if (found) return ['android', found[1]];
        if (/Android/i.test(agent)) return ['android', ''];
        found = /(?:iPhone|iPad|iPod).*? OS ([\d_]+)/i.exec(agent);
        if (found) return ['ios', found[1].replace(/_/g, '.')];
        // An iPad asking for the desktop site calls itself a Mac
        if (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1) return ['ios', ''];
        found = /Windows NT ([\d.]+)/i.exec(agent);
        if (found) return ['windows', found[1]];
        if (/CrOS/.test(agent)) return ['chromeos', ''];
        found = /Mac OS X ([\d_.]+)/i.exec(agent);
        if (found) return ['mac', found[1].replace(/_/g, '.')];
        if (/Linux/i.test(agent)) return ['linux', ''];
        return ['other', ''];
    }

    function browserVersion() {
        const agent = navigator.userAgent || '';
        const marks = {
            samsung: /SamsungBrowser\/([\d.]+)/i, edge: /EdgA?\/(\d+)/i, opera: /OPR\/(\d+)/i,
            firefox: /(?:Firefox|FxiOS)\/(\d+)/i, chrome: /(?:Chrome|CriOS)\/(\d+)/i,
            webview: /Chrome\/(\d+)/i, safari: /Version\/([\d.]+)/i
        };
        const found = marks[browser()] && marks[browser()].exec(agent);
        return found ? found[1] : '';
    }

    /**
     * The phone's model. Chrome now writes "K" in the user agent for every
     * Android phone and gives the real model only when asked, so ask.
     */
    function hardware() {
        const agent = navigator.userAgent || '';
        const found = /Android [\d.]+; ([^;)]+?)(?: Build|\))/i.exec(agent);
        const fromAgent = { model: found && found[1].trim() !== 'K' ? found[1].trim() : '', version: '' };
        try {
            return navigator.userAgentData.getHighEntropyValues(['model', 'platformVersion']).then(
                (hints) => ({ model: hints.model || fromAgent.model, version: hints.platformVersion || '' }),
                () => fromAgent);
        } catch (e) {
            return Promise.resolve(fromAgent);
        }
    }

    /** The site's microphone permission as the browser reports it: 'prompt', 'granted', 'denied' or ''. */
    function microphoneState() {
        try {
            return navigator.permissions.query({ name: 'microphone' }).then((status) => status.state, () => '');
        } catch (e) {
            return Promise.resolve('');
        }
    }

    function sendDevice() {
        if (!on) return;
        Promise.all([hardware(), microphoneState()]).then(([phone, micState]) => {
            const [os, osVersion] = system();
            post('/api/devices', {
                os,
                // On Android the browser's own answer is the real version; elsewhere it is not comparable
                osVersion: (os === 'android' && phone.version) || osVersion,
                browser: browser(),
                browserVersion: browserVersion(),
                model: phone.model,
                installed: installed(),
                speech: Speech.supported,
                canAsk: Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
                micState,
                version: PAGE_VERSION
            });
        }).catch(() => {});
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
        sendDevice();
        watchForATouch();
    }

    /**
     * The first tap, click or key press of this page load, sent once. Link
     * checkers and ad platforms' page reviewers load the app looking like an
     * ordinary browser and never touch it; the statistics count as visitors
     * only the browsers that did something.
     */
    function watchForATouch() {
        if (!on || !window.addEventListener) return;
        let sent = false;
        const touched = (event) => {
            if (sent || !event || event.isTrusted === false) return;   // A scripted click is not a person
            sent = true;
            post('/api/events', { kind: 'touch', detail: 'first' });
        };
        for (const type of ['pointerdown', 'keydown', 'touchstart']) {
            window.addEventListener(type, touched, { capture: true, passive: true });
        }
    }

    // Steps toward answering by voice. Each is sent once per page load, so
    // the statistics can say how many players the microphone worked for.
    const micSteps = new Set();
    function mic(step) {
        if (micSteps.has(step)) return;
        micSteps.add(step);
        post('/api/events', { kind: 'mic', detail: step });
    }

    return {
        init,
        enabled: () => on,
        inApp,
        // 'speech' / 'typing': how they started; 'live': the microphone came
        // on; 'heard': an answer was recognized; 'to-typing': gave up on speech
        mic,
        share: (platform) => post('/api/events', { kind: 'share', detail: platform }),
        // Speech recognition failed: which error, in which kind of browser
        speechError: (code) => post('/api/events', {
            kind: 'speech-error',
            detail: `${String(code || 'unknown').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 22)}|${browser()}`.slice(0, 30)
        })
    };
})();
