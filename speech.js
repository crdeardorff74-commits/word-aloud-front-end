/**
 * Speech to text. The rest of the app only uses Speech.supported and
 * Speech.listen(), so the browser's built-in recognition can be swapped for an
 * in-browser model or a cloud service without touching anything else.
 */
const Speech = (() => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    const MAX_SPEECH_MS = 6000;   // Longest answer, once speaking has started
    const SETTLE_MS = 2000;       // How long to wait for the recognizer to wrap up
    const MAX_ALTERNATIVES = 5;

    // Recognizer error -> the reason reported to the app. 'no-speech' and
    // 'aborted' are missing on purpose: they just mean nothing was heard.
    const ERRORS = {
        'not-allowed': 'denied',
        'audio-capture': 'noMic',
        'service-not-allowed': 'unavailable',
        'network': 'unavailable',
        'language-not-supported': 'unavailable'
    };

    // Thinking noises: uh, um, uhm, er, erm, hm, hmm, mm, ah. Keep in step
    // with FILLER in the back end's cloud.py.
    const FILLER = '(?:u+h+m*|u+m+|e+r+m*|h+m+|m+m+|a+h+)';
    const LEADING_FILLERS = new RegExp(`^(?:${FILLER}[\\s.,…!?-]+)+`, 'i');
    const TRAILING_FILLERS = new RegExp(`(?:[\\s.,…!?-]+${FILLER})+$`, 'i');

    /**
     * Tidy what was heard or typed: some browsers add sentence punctuation to
     * a single spoken word, and "uh... TV" should be "TV". A filler alone
     * ("um") is kept: it is an answer in its own right.
     */
    function clean(text) {
        const tidy = text.replace(/\s+/g, ' ').replace(/[\s.,!?;:…]+$/, '').trim();
        return tidy.replace(LEADING_FILLERS, '').replace(TRAILING_FILLERS, '') || tidy;
    }

    /** Distinct cleaned texts, ignoring case, in their original order. */
    function distinct(texts) {
        const seen = new Set();
        return texts.map(clean).filter((text) => {
            const key = text.toLowerCase();
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    /**
     * Listen for one answer. Call from a tap or key press: iOS requires one.
     *
     * @param {Object} options
     * @param {string} options.lang - Language tag, e.g. 'en-US'
     * @param {number} options.limitMs - Time allowed before speech must start
     * @param {Function} options.onReady - The microphone is live (permission given)
     * @param {Function} options.onSpeech - The player started speaking
     * @param {Function} options.onInterim - Called with the text heard so far
     * @returns {{result: Promise<Object>, cancel: Function}} result resolves to
     *   { status: 'ok', texts, reactionMs }  best guess first
     *   { status: 'timeout' }                nothing said in time
     *   { status: 'unheard', reactionMs }    spoke in time, but no words recognized
     *   { status: 'error', reason }          'denied', 'noMic' or 'unavailable'
     *   and never resolves after cancel().
     */
    function listen({ lang, limitMs, onReady, onSpeech, onInterim }) {
        const recognizer = new Recognition();
        let resolveResult;
        const result = new Promise((resolve) => { resolveResult = resolve; });

        let readyAt = null;
        let reactionMs = null;
        let timedOut = false;
        let reason = null;
        let interim = '';
        let finals = [];
        let done = false;
        let timer = null;

        function setTimer(ms, callback) {
            clearTimeout(timer);
            timer = setTimeout(callback, ms);
        }

        function outcome() {
            const texts = distinct(finals.length ? finals : [interim]);
            if (texts.length) return { status: 'ok', texts, reactionMs };
            if (reason) return { status: 'error', reason };
            // Ended before the microphone was ever live, with no explanation
            if (readyAt === null) return { status: 'error', reason: 'unavailable' };
            if (timedOut) return { status: 'timeout' };
            return { status: 'unheard', reactionMs };
        }

        function finish() {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolveResult(outcome());
        }

        // Some browsers never send 'end', so don't depend on it
        function finishSoon() {
            setTimer(SETTLE_MS, () => {
                finish();
                recognizer.abort();
            });
        }

        function stop() {
            recognizer.stop();
            finishSoon();
        }

        function speechStarted() {
            if (done || reactionMs !== null) return;
            reactionMs = readyAt === null ? 0 : Math.round(performance.now() - readyAt);
            setTimer(MAX_SPEECH_MS, stop);
            onSpeech();
        }

        recognizer.lang = lang;
        recognizer.continuous = false;
        recognizer.interimResults = true;
        recognizer.maxAlternatives = MAX_ALTERNATIVES;

        recognizer.onstart = () => {
            if (done || readyAt !== null) return;
            readyAt = performance.now();
            setTimer(limitMs, () => {
                timedOut = true;
                stop();
            });
            onReady();
        };

        recognizer.onspeechstart = speechStarted;

        recognizer.onresult = (event) => {
            if (done) return;
            speechStarted();
            const results = Array.from(event.results);
            interim = results.map((entry) => entry[0].transcript).join(' ');
            // Android can send several 'final' results, each a fuller version
            // of the same phrase, so the last one wins.
            const final = results.filter((entry) => entry.isFinal && clean(entry[0].transcript)).pop();
            if (final) {
                finals = Array.from(final, (alternative) => alternative.transcript);
                finishSoon();
            }
            onInterim(clean(finals[0] || interim));
        };

        recognizer.onerror = (event) => {
            if (done) return;
            if (event.error !== 'no-speech' && event.error !== 'aborted') {
                reason = ERRORS[event.error] || 'unavailable';
            }
            finishSoon();
        };

        recognizer.onend = finish;

        try {
            recognizer.start();
        } catch (e) {
            reason = 'unavailable';
            finish();
        }

        return {
            result,
            cancel() {
                if (done) return;
                done = true;
                clearTimeout(timer);
                recognizer.abort();
            }
        };
    }

    return { supported: Boolean(Recognition), listen, clean };
})();
