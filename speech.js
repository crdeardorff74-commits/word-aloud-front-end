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

    const ONES = ('zero one two three four five six seven eight nine ten eleven twelve thirteen ' +
        'fourteen fifteen sixteen seventeen eighteen nineteen').split(' ');
    const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
    const under100 = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10) - 2] + (n % 10 ? ` ${ONES[n % 10]}` : ''));
    const under1000 = (n) => (n < 100 ? under100(n)
        : `${ONES[Math.floor(n / 100)]} hundred` + (n % 100 ? ` ${under100(n % 100)}` : ''));

    /**
     * Digits as people usually say them: "911" is "nine eleven". The
     * recognizer writes a spoken number in digits, and someone typing writes
     * words; this makes them one answer. It can't know that a caller meant
     * "nine one one". Keep in step with spoken_number in the back end's cloud.py.
     */
    function spokenNumber(digits) {
        const size = digits.length;
        const one = (i) => ONES[Number(digits[i])];
        if ((size > 1 && digits[0] === '0') || size > 7) {
            return [...digits].map((d) => (d === '0' ? 'oh' : ONES[Number(d)])).join(' ');
        }
        const n = Number(digits);
        if (size <= 2) return under100(n);
        if (size === 3) {
            const rest = digits.slice(1);
            if (rest === '00') return `${one(0)} hundred`;
            if (rest[0] === '0') return `${one(0)} oh ${one(2)}`;
            return `${one(0)} ${under100(Number(rest))}`;
        }
        if (size === 4) {
            const front = under100(Number(digits.slice(0, 2)));
            if (digits.slice(1) === '000') return `${one(0)} thousand`;
            if (digits.slice(2) === '00') return `${front} hundred`;
            if (digits.slice(1, 3) === '00') return `${one(0)} thousand ${one(3)}`;
            if (digits[2] === '0') return `${front} oh ${one(3)}`;
            return `${front} ${under100(Number(digits.slice(2)))}`;
        }
        if (n % 1000000 === 0) return `${under1000(n / 1000000)} million`;
        if (n % 1000 === 0) return `${under1000(n / 1000)} thousand`;
        return [...digits].map((d) => ONES[Number(d)]).join(' ');
    }

    /** "9/11" and "911" become "nine eleven"; "7up" and "1st" are left alone. */
    function numbersAsWords(text) {
        // No lookbehind: older iPhones can't parse it
        return text
            .replace(/(\d)[/:-](?=\d)/g, '$1 ')
            .replace(/(^|[^\w'-])(\d+)(?![\w'-])/g, (all, before, digits) => before + spokenNumber(digits));
    }

    /**
     * Tidy what was heard or typed: some browsers add sentence punctuation to
     * a single spoken word, and "uh... TV" should be "TV". A filler alone
     * ("um") is kept: it is an answer in its own right.
     */
    function clean(text) {
        const tidy = numbersAsWords(text.replace(/\s+/g, ' ').replace(/[\s.,!?;:…]+$/, '').trim());
        return tidy.replace(LEADING_FILLERS, '').replace(TRAILING_FILLERS, '') || tidy;
    }

    /**
     * A spoken answer without the cue word its speaker read out first:
     * "Trouble... double" to Trouble is "double". The word and nothing else
     * is '' (no answer: they read it out and never got to answering).
     * "troubled" stays: only the whole word is dropped.
     * The back end's normalize_spoken() does the same for counting.
     */
    function withoutCue(text, word) {
        const cue = String(word || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+');
        if (!cue) return text;
        const rest = text.replace(new RegExp(`^(?:${cue}(?:[\\s.,…!?;:-]+|$))+`, 'i'), '');
        if (rest === text) return text;
        return rest ? (clean(rest) || text) : '';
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
     *   { status: 'error', reason, code }    'denied', 'noMic' or 'unavailable';
     *                                        code is the recognizer's own word for it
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
        let code = null;      // What the recognizer itself said went wrong, for diagnosis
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
            if (reason) return { status: 'error', reason, code };
            // Ended before the microphone was ever live, with no explanation
            if (readyAt === null) return { status: 'error', reason: 'unavailable', code: 'ended-unstarted' };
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
                code = String(event.error || 'unknown');
            }
            finishSoon();
        };

        recognizer.onend = finish;

        try {
            recognizer.start();
        } catch (e) {
            reason = 'unavailable';
            code = 'start-threw';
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

    return { supported: Boolean(Recognition), listen, clean, withoutCue };
})();
