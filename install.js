/**
 * Install: the "Install app" button on the start screen.
 *
 * Android and desktop browsers say when the app can be installed
 * (beforeinstallprompt); the button appears then, and opens the browser's
 * own install prompt. iPhones and iPads never offer one, so there the button
 * opens the steps for Share > Add to Home Screen. Hidden once installed.
 * The same approach as Digeratist: The Soundtracks.
 */
const Install = (() => {
    const $ = (id) => document.getElementById(id);
    let deferred = null;   // The browser's saved install offer

    function isIos() {
        const agent = navigator.userAgent || '';
        return /iPhone|iPad|iPod/.test(agent) ||
            (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);   // iPads say they're Macs
    }

    function isInstalled() {
        try {
            return navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
        } catch (e) {
            return false;
        }
    }

    // The Home Screen app has its own storage, so the audience tag must be
    // in the address it opens. audience.js puts it in the manifest; it's in
    // the page's address too while the steps are up, in case iOS uses that.
    function tagAddress(on) {
        const tag = Audience.get();
        if (!tag) return;
        try {
            const params = new URLSearchParams(location.search);
            if (on) params.set('aud', tag); else params.delete('aud');
            const query = params.toString();
            history.replaceState(history.state, '', location.pathname + (query ? `?${query}` : '') + location.hash);
        } catch (e) { /* the manifest still carries it */ }
    }

    function openSteps() {
        $('installOverlay').hidden = false;
        tagAddress(true);
        $('installClose').focus();
    }

    function closeSteps() {
        $('installOverlay').hidden = true;
        tagAddress(false);
        $('installButton').focus();
    }

    function initIos() {
        if (isInstalled()) return;
        $('installButton').hidden = false;
        $('installButton').addEventListener('click', openSteps);
        $('installClose').addEventListener('click', closeSteps);
        $('installOverlay').addEventListener('click', (event) => {
            if (event.target === $('installOverlay')) closeSteps();   // Outside the box
        });
        $('installOverlay').addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeSteps();
        });
    }

    function init() {
        $('installButton').hidden = true;
        $('installOverlay').hidden = true;
        if (isIos()) {
            initIos();
            return;
        }
        if (!window.addEventListener) return;
        window.addEventListener('beforeinstallprompt', (event) => {
            event.preventDefault();   // Keep the offer for the button
            deferred = event;
            $('installButton').hidden = false;
        });
        $('installButton').addEventListener('click', async () => {
            if (!deferred) return;
            deferred.prompt();
            try { await deferred.userChoice; } catch (e) { /* dismissed */ }
            deferred = null;   // An offer can be used once
            $('installButton').hidden = true;
        });
        window.addEventListener('appinstalled', () => { $('installButton').hidden = true; });
    }

    return { init };
})();
