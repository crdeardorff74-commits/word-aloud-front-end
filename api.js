/**
 * Talks to the back end: sends answers and timeouts, fetches word clouds.
 *
 * The player is an anonymous random id kept in this browser. Answers that
 * can't be sent (offline, server asleep) wait in an outbox and go out later.
 */
const Api = (() => {
    const PLAYER_KEY = `${PROJECT_SLUG}_playerId`;
    const OUTBOX_KEY = `${PROJECT_SLUG}_outbox`;
    const TEST_KEY = `${PROJECT_SLUG}_test`;
    const TRACK_OPT_OUT_KEY = `${PROJECT_SLUG}_trackOptOut_v1`;
    const TIMEOUT_MS = 20000;   // A sleeping free-tier server takes a while to wake
    const OUTBOX_LIMIT = 100;

    const enabled = Boolean(AppConfig.APP_API);
    let playerId = null;
    let flushing = false;

    function read(key, fallback) {
        try {
            const value = localStorage.getItem(key);
            return value === null ? fallback : JSON.parse(value);
        } catch (e) {
            return fallback;
        }
    }

    function write(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch (e) { /* storage unavailable: lasts for this page load only */ }
    }

    function newId() {
        if (crypto.randomUUID) return crypto.randomUUID();
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
        return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    }

    /**
     * Test mode: answers are sent marked as test data, so trying things out
     * never counts as a real answer. Opening the app with ?test=true turns it
     * on for this browser until ?test=false turns it off.
     */
    function readTestMode() {
        let asked = null;
        try {
            asked = new URLSearchParams(location.search).get('test');
        } catch (e) { /* no address to read: keep what was saved */ }
        if (asked === 'true') write(TEST_KEY, true);
        if (asked === 'false') write(TEST_KEY, false);
        return read(TEST_KEY, false) === true;
    }
    /**
     * ?track=false: this browser is the developer's or a tool's, not a
     * player's. Sticks until ?track=true. No visits are counted
     * (tracking.js), and its answers are test data too.
     */
    function readTrackOptOut() {
        let asked = null;
        try {
            asked = new URLSearchParams(location.search).get('track');
        } catch (e) { /* no address to read: keep what was saved */ }
        if (asked === 'false') write(TRACK_OPT_OUT_KEY, true);
        if (asked === 'true') write(TRACK_OPT_OUT_KEY, false);
        return read(TRACK_OPT_OUT_KEY, false) === true;
    }
    const trackOptOut = readTrackOptOut();
    const testMode = readTestMode() || trackOptOut;
    const marked = (payload) => (testMode ? { ...payload, test: true } : payload);

    function getPlayerId() {
        if (playerId) return playerId;
        playerId = read(PLAYER_KEY, null);
        if (typeof playerId !== 'string' || !/^[0-9a-f-]{36}$/.test(playerId)) {
            playerId = newId();
            write(PLAYER_KEY, playerId);
        }
        return playerId;
    }

    /** Rejects with error.permanent = true when retrying can't help. */
    async function request(path, body) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
            const response = await fetch(AppConfig.APP_API + path, body === undefined ? {
                signal: controller.signal
            } : {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: controller.signal
            });
            if (!response.ok) {
                const error = new Error(`HTTP ${response.status}`);
                error.permanent = response.status >= 400 && response.status < 500 && response.status !== 429;
                throw error;
            }
            return await response.json();
        } finally {
            clearTimeout(timer);
        }
    }

    const withoutWord = (outbox, word) => outbox.filter((queued) => queued.word !== word);

    async function flushOutbox() {
        if (!enabled || flushing) return;
        flushing = true;
        try {
            for (const queued of read(OUTBOX_KEY, [])) {
                try {
                    await request(queued.timedOut ? '/api/timeouts' : '/api/answers', queued);
                } catch (error) {
                    if (!error.permanent) return;   // Still unreachable: try again later
                }
                write(OUTBOX_KEY, withoutWord(read(OUTBOX_KEY, []), queued.word));
            }
        } finally {
            flushing = false;
        }
    }

    /** Send an answer. Resolves to the word's cloud. */
    async function submit(answer) {
        const payload = marked({ ...answer, playerId: getPlayerId() });
        try {
            const cloud = await request('/api/answers', payload);
            write(OUTBOX_KEY, withoutWord(read(OUTBOX_KEY, []), payload.word));
            flushOutbox();
            return cloud;
        } catch (error) {
            if (!error.permanent) {
                write(OUTBOX_KEY, [...withoutWord(read(OUTBOX_KEY, []), payload.word), payload].slice(-OUTBOX_LIMIT));
            }
            throw error;
        }
    }

    /**
     * Record that the player ran out of time on a word. Resolves to the
     * word's cloud. Like an answer, it waits in the outbox if it can't go now.
     */
    async function timedOut(details) {
        const payload = marked({ ...details, timedOut: true, playerId: getPlayerId() });
        try {
            return await request('/api/timeouts', payload);
        } catch (error) {
            if (!error.permanent) {
                write(OUTBOX_KEY, [...withoutWord(read(OUTBOX_KEY, []), payload.word), payload].slice(-OUTBOX_LIMIT));
            }
            throw error;
        }
    }

    /** A word's cloud, without answering. */
    function cloud(word) {
        // Marked in test mode, which is shown every answer, not only shared ones
        return request('/api/cloud', marked({ word, playerId: getPlayerId() }));
    }

    /** Wake a sleeping server while the player reads the start screen. */
    function wake() {
        if (!enabled) return;
        request('/').catch(() => {}).then(flushOutbox);
    }

    return { enabled, testMode, trackOptOut, playerId: getPlayerId, submit, timedOut, cloud, wake };
})();
