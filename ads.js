/**
 * Google Ads conversion tag (gtag.js): loader and conversion sender.
 *
 * Why it exists: the app is advertised on Google, and a campaign that
 * bids for conversions needs to be told when a click turned into someone
 * who played. The conversion here is the first answer of a visit.
 *
 * What it loads: Google's conversion tag only. No Google Analytics, no
 * remarketing list, no ads shown. gtag sets a first-party `_gcl_au` cookie.
 * The same approach, and the same four gates, as the other Official
 * Intelligence games (circuitousness-front-end/ads.js); the privacy policy
 * says where the tag does not run, so each gate has to stay true.
 *
 * Nothing loads unless all of these pass:
 *   1. Configured: GOOGLE_ADS_ID is set (config.js).
 *   2. Our own address: https on official-intelligence.art or a subdomain.
 *      Covers localhost, files and Netlify's own addresses for free.
 *   3. Not installed: an ad click always lands in a browser tab, so the
 *      installed app never needs the tag.
 *   4. Not the EEA, UK or Switzerland: we don't advertise there, so no
 *      advertising cookie is set there and no consent banner is needed.
 *      Judged by time zone; it over-blocks on purpose and blocks when the
 *      time zone can't be read.
 * And not for a browser in test mode or opted out with ?track=false
 * (api.js works both out, which is why this script loads after it).
 */
const Ads = (() => {
    const ID = (typeof GOOGLE_ADS_ID === 'string') ? GOOGLE_ADS_ID.trim() : '';
    const LABEL = (typeof GOOGLE_ADS_ANSWER_LABEL === 'string') ? GOOGLE_ADS_ANSWER_LABEL.trim() : '';

    let sent = false;   // One conversion per page load, however many answers

    function isOwnOrigin() {
        try {
            if (location.protocol !== 'https:') return false;
            // Anchored, so official-intelligence.art.example.com can't match
            return /(^|\.)official-intelligence\.art$/i.test(location.hostname || '');
        } catch (e) {
            return false;
        }
    }

    function isInstalled() {
        try {
            if (navigator.standalone === true) return true;   // iPhone Home Screen
            return window.matchMedia('(display-mode: standalone)').matches ||
                window.matchMedia('(display-mode: fullscreen)').matches;
        } catch (e) {
            return false;
        }
    }

    // EEA and EFTA territories outside the Europe/ time zones
    const EEA_ZONES = [
        'Atlantic/Azores', 'Atlantic/Madeira', 'Atlantic/Canary', 'Atlantic/Faroe',
        'Atlantic/Reykjavik', 'Atlantic/Jan_Mayen', 'Arctic/Longyearbyen',
        'Indian/Reunion', 'Indian/Mayotte', 'America/Guadeloupe', 'America/Martinique',
        'America/Cayenne', 'America/Miquelon', 'America/Marigot', 'America/St_Barthelemy'
    ];
    function isEEA() {
        let zone = null;
        try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* unreadable */ }
        if (!zone) return true;
        return zone.indexOf('Europe/') === 0 || EEA_ZONES.indexOf(zone) !== -1;
    }

    function isOptedOut() {
        return typeof Api === 'undefined' || !Api.enabled || Api.testMode;
    }

    const active = Boolean(ID) && isOwnOrigin() && !isInstalled() && !isEEA() && !isOptedOut();

    if (active) {
        window.dataLayer = window.dataLayer || [];
        window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
        window.gtag('js', new Date());
        // Conversion measurement only: no ad-personalization signals
        window.gtag('config', ID, { allow_ad_personalization_signals: false });
        const script = document.createElement('script');
        script.async = true;
        script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(ID);
        (document.head || document.documentElement).appendChild(script);
    }

    /** Tell Google Ads that this visit produced a player. Sent once per page load. */
    function answered() {
        if (!active || !LABEL || sent) return;
        sent = true;
        try {
            window.gtag('event', 'conversion', { send_to: ID + '/' + LABEL, value: 1.0, currency: 'USD' });
        } catch (e) { /* never in the player's way */ }
    }

    return { answered, isActive: () => active };
})();
