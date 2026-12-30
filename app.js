/**
 * Entry point and game flow: start -> (round -> result with cloud) per word
 * -> summary. Loaded last, at the end of <body>, so the DOM is ready.
 */
const App = (() => {
    const ANSWER_LANG = 'en-US';   // The word list is English only for now
    const LIMIT_MS = 5000;         // Time to start speaking or typing
    const CLOUD_ROOM = 20;         // Cloud width in em when the page can't be measured
    const FEW_ANSWERS = 10;        // Below this, explain why the cloud looks empty
    const SEEN_KEY = `${PROJECT_SLUG}_seen`;
    const PROGRESS_KEY = `${PROJECT_SLUG}_progress`;   // Before v0.14; see loadSeen()

    const $ = (id) => document.getElementById(id);
    const t = I18n.t;

    let screen = 'start';
    let mode = 'speech';     // 'speech' or 'typing'; sticky between words
    let index = 0;           // Position in WORDS
    let seen = new Set();    // Words this browser has been shown; see loadSeen()
    let entries = [];        // By word index, for words reached this visit; see newEntry()
    let listener = null;     // Active Speech.listen() handle
    let askedForMicrophone = false;   // The app asks for the microphone itself only once
    let typingTimer = null;
    let typingReadyAt = 0;
    let typingReactionMs = null;
    let cloudToken = 0;      // Identifies the newest cloud request; older ones are ignored

    // ─── Helpers ───

    function showScreen(name) {
        screen = name;
        ['start', 'round', 'result', 'summary'].forEach((id) => {
            $(id).hidden = id !== name;
        });
        $('shareCorner').hidden = name === 'start';
    }

    function newEntry(word) {
        return {
            word,
            answer: '',        // What the player settled on
            firstHeard: null,  // First speech attempt; '' if nothing was recognized
            reactionMs: null,
            repeated: false,   // Not understood at first, so said or typed again
            alternatives: []   // The recognizer's other guesses for the answer
        };
    }

    const entry = () => entries[index];

    const seconds = (ms) => (ms / 1000).toLocaleString(I18n.getLanguage(), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1
    });

    // The player's own count, whatever the word's position in the list
    const progress = () => t('round.progress', { current: seen.size + (seen.has(WORDS[index]) ? 0 : 1) });

    /**
     * Carry data saved under an earlier name of the app over to the current
     * one, so a renamed app still knows its player and their place. Only works
     * while the site's address is unchanged: storage belongs to the address.
     */
    function migrateStorage() {
        try {
            LEGACY_SLUGS.forEach((slug) => {
                ['playerId', 'progress', 'seen', 'outbox', 'lang'].forEach((name) => {
                    const saved = localStorage.getItem(`${slug}_${name}`);
                    if (saved === null) return;
                    if (localStorage.getItem(`${PROJECT_SLUG}_${name}`) === null) {
                        localStorage.setItem(`${PROJECT_SLUG}_${name}`, saved);
                    }
                    localStorage.removeItem(`${slug}_${name}`);
                });
            });
        } catch (e) { /* storage unavailable: nothing to carry over */ }
    }

    /** The next word this browser hasn't had yet; starts over after the last. */
    /**
     * The words this browser has been shown, by the word itself and not by
     * position, so words can be added anywhere in the list without anyone
     * losing their place or being shown a word twice.
     */
    function loadSeen() {
        let words = null;
        try {
            words = JSON.parse(localStorage.getItem(SEEN_KEY));
            if (!Array.isArray(words)) {
                // Until v0.13 the place was a number: that many of the 500
                // words there were before the 2026-12-19 insertions
                const place = parseInt(localStorage.getItem(PROGRESS_KEY), 10);
                const original = WORDS.filter((word) => !WORDS_INSERTED.has(word));
                words = place > 0 && place < original.length ? original.slice(0, place) : [];
                localStorage.removeItem(PROGRESS_KEY);
            }
        } catch (e) {
            words = Array.isArray(words) ? words : [];
        }
        seen = new Set(words.filter((word) => WORDS.includes(word)));
        saveSeen();
    }

    function saveSeen() {
        try {
            localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
        } catch (e) { /* starts from the first word next visit */ }
    }

    /** The player has had their one chance at the current word. */
    function markSeen() {
        seen.add(WORDS[index]);
        saveSeen();
    }

    /** Position of the first word not seen yet, from a position on; -1 if none. */
    function nextUnseen(from) {
        for (let i = from; i < WORDS.length; i++) {
            if (!seen.has(WORDS[i])) return i;
        }
        return -1;
    }

    /** 'running' restarts the countdown, 'held' freezes it, '' hides it. */
    function setTimerBar(state) {
        const bar = $('timerBar');
        if (state !== 'held') {
            bar.classList.remove('running', 'held');
            void bar.offsetWidth;   // Restarts the CSS animation
        }
        if (state) bar.classList.add(state);
    }

    // ─── Round ───

    /** Drop whatever the current round is waiting for. */
    function stopRound() {
        if (listener) listener.cancel();
        listener = null;
        clearTimeout(typingTimer);
    }

    function startRound() {
        stopRound();
        if (!entries[index]) entries[index] = newEntry(WORDS[index]);

        $('roundProgress').textContent = progress();
        $('roundNotice').textContent = '';
        $('allowMic').hidden = true;
        $('interim').textContent = '';
        showScreen('round');

        if (mode === 'speech') startSpeaking();
        else startTyping();
    }

    function startSpeaking() {
        // The word stays hidden until the microphone is live, so a permission
        // prompt or a slow start doesn't use up (or add) thinking time.
        $('cue').textContent = '';
        $('status').textContent = t('round.preparing');
        $('typeForm').hidden = true;
        $('switchMode').hidden = false;
        $('switchMode').textContent = t('start.type');
        setTimerBar('');

        const current = Speech.listen({
            lang: ANSWER_LANG,
            limitMs: LIMIT_MS,
            onReady() {
                Tracking.mic('live');
                $('cue').textContent = entry().word;
                $('status').textContent = t('round.listening');
                setTimerBar('running');
            },
            onSpeech() {
                $('status').textContent = t('round.hearing');
                setTimerBar('held');
            },
            onInterim(text) {
                $('interim').textContent = text;
            }
        });
        listener = current;

        current.result.then((result) => {
            if (listener !== current) return;
            listener = null;
            if (result.status === 'error') {
                if (result.reason === 'denied' && canAskForMicrophone()) {
                    showMicrophoneBlocked(result.code);
                    return;
                }
                mode = 'typing';
                startRound();
                // In another app's built-in browser the fix is to leave it.
                // Otherwise say what went wrong, with the recognizer's own
                // word for it, so a player can pass it on.
                const key = result.reason !== 'denied' && Tracking.inApp() ? 'error.inApp' : `error.${result.reason}`;
                // Refused again after the app itself asked: only settings can undo that
                const text = result.reason === 'denied' && askedForMicrophone ? t('error.deniedSteps') : t(key);
                $('roundNotice').textContent = `${text} (${result.code || result.reason})`;
                if (result.reason === 'denied') reportSpeechError(result.code);
                else Tracking.speechError(result.code || result.reason);
                return;
            }
            // People read the word out before answering it: drop it from the
            // front of what was heard, here and in the recognizer's other guesses
            const said = new Set();
            const texts = (result.texts || []).map((text) => Speech.withoutCue(text, entry().word)).filter((text) => {
                const key = text.toLowerCase();
                return key && !said.has(key) && said.add(key);
            });
            // Only the word itself was heard: that is not an answer, so it is
            // handled as one that wasn't caught, and they may say it again
            if (result.status === 'ok' && !texts.length) result = { ...result, status: 'unheard' };
            // A timeout says nothing about recognition quality, so only real
            // attempts count toward "heard right the first time".
            if (result.status !== 'timeout' && entry().firstHeard === null) {
                entry().firstHeard = result.status === 'ok' ? texts[0] : '';
            }
            // A repeated answer keeps the reaction time of its first attempt
            if (entry().reactionMs === null && result.reactionMs != null) {
                entry().reactionMs = result.reactionMs;
            }
            if (result.status === 'ok') {
                Tracking.mic('heard');
                entry().answer = texts[0];
                entry().alternatives = texts.slice(1, 5);
                showAnswer('result.youSaid', texts.slice(1, 4), false);
            } else if (result.status === 'unheard') {
                // Answered in time; the recognizer failed, so they may repeat it
                entry().repeated = true;
                showNoAnswer('result.unheard', true);
            } else {
                showNoAnswer('result.timeout', false);
            }
        });
    }

    /** A page can ask for the microphone itself, once, which raises the browser's prompt. */
    function canAskForMicrophone() {
        return !askedForMicrophone && Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    }

    /**
     * The recognizer was refused the microphone. The word stays hidden and no
     * clock runs: the player either lets the app ask for the microphone
     * (allowMicrophone) or chooses to type.
     */
    function showMicrophoneBlocked(code) {
        $('status').textContent = '';
        $('roundNotice').textContent = t('error.micOff');
        $('allowMic').hidden = false;
        $('allowMic').focus();
        reportSpeechError(code);
    }

    /** Ask for the microphone directly; if it is given, the word starts again by voice. */
    function allowMicrophone() {
        askedForMicrophone = true;
        $('allowMic').hidden = true;
        $('roundNotice').textContent = t('error.asking');
        const word = index;
        const stillHere = () => screen === 'round' && index === word && !listener;
        // Asked, then how it ended: an 'asked' with nothing after it is a
        // request the browser never answered
        Tracking.speechError('mic-asked');
        navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
            // Only the permission was wanted: free the microphone for the recognizer
            stream.getTracks().forEach((track) => track.stop());
            Tracking.speechError('mic-ok');
            if (stillHere()) startRound();
        }, (error) => {
            const code = microphoneRefusal(error);
            Tracking.speechError(code);
            if (!stillHere()) return;
            mode = 'typing';
            startRound();
            $('roundNotice').textContent = `${t(code === 'mic-denied-by-system' ? 'error.deniedPhone' : 'error.deniedSteps')} (${code})`;
        });
    }

    /**
     * Why the browser refused the microphone. Chrome says "by system" when the
     * phone itself hasn't let the browser use the microphone, which no site
     * setting can fix.
     */
    function microphoneRefusal(error) {
        const message = String((error && error.message) || '').toLowerCase();
        if (message.includes('system')) return 'mic-denied-by-system';
        if (message.includes('dismiss')) return 'mic-dismissed';
        const name = String((error && error.name) || 'error').toLowerCase().replace(/[^a-z]/g, '');
        return `mic-${name}`.slice(0, 22);
    }

    /** Send a speech failure, with the browser's own view of the permission when it has one. */
    function reportSpeechError(code) {
        const send = (state) => Tracking.speechError(state ? `${code}-${state}` : code);
        try {
            navigator.permissions.query({ name: 'microphone' }).then((status) => send(status.state), () => send(''));
        } catch (e) {
            send('');
        }
    }

    function startTyping() {
        $('cue').textContent = entry().word;
        $('status').textContent = t('round.typing');
        $('typeForm').hidden = false;
        $('switchMode').hidden = !Speech.supported;
        $('switchMode').textContent = t('round.speakInstead');
        setTimerBar('running');

        const input = $('typeInput');
        input.value = '';
        input.focus();

        typingReadyAt = performance.now();
        typingReactionMs = null;
        typingTimer = setTimeout(() => showNoAnswer('result.timeout', false), LIMIT_MS);
    }

    function onTypeInput() {
        if (typingReactionMs !== null || !$('typeInput').value.trim()) return;
        typingReactionMs = Math.round(performance.now() - typingReadyAt);
        clearTimeout(typingTimer);
        setTimerBar('held');
    }

    function onTypeSubmit(event) {
        event.preventDefault();
        const text = Speech.clean($('typeInput').value);
        if (!text) return;
        clearTimeout(typingTimer);
        entry().answer = text;
        entry().reactionMs = typingReactionMs;
        showAnswer('result.youTyped', [], false);
    }

    function switchMode() {
        mode = mode === 'speech' ? 'typing' : 'speech';
        Tracking.mic(mode === 'typing' ? 'to-typing' : 'speech');
        startRound();
    }

    // ─── Cloud ───

    /** Show a cloud once load() resolves. counted: the player's answer is in it. */
    function requestCloud(load, counted) {
        if (!Api.enabled) return;
        const token = ++cloudToken;
        $('cloudBox').hidden = false;
        $('cloudNote').textContent = t('cloud.loading');
        $('cloudDetail').textContent = '';
        $('cloud').replaceChildren();
        load().then((data) => {
            if (token === cloudToken) renderCloud(data, counted);
        }, () => {
            if (token !== cloudToken) return;
            $('cloudNote').textContent = counted
                ? `${t('cloud.failed')} ${t('cloud.later')}` : t('cloud.failed');
        });
    }

    /** A function giving a text's width in em, in the cloud's own font. */
    function textMeasurer(cloud) {
        const estimate = (text) => 0.56 * text.length;
        try {
            const style = getComputedStyle(cloud);
            const context = document.createElement('canvas').getContext('2d');
            context.font = `${style.fontWeight} 100px ${style.fontFamily}`;
            // A little spare, so a rounding difference never clips a word
            return (text) => context.measureText(text).width / 100 * 1.04;
        } catch (e) {
            return estimate;
        }
    }

    /** How wide the cloud may be, in em of its own unscaled font size. */
    function roomFor(cloud) {
        try {
            const box = $('cloudBox');
            const em = parseFloat(getComputedStyle(box).fontSize);
            const room = box.clientWidth / em;
            return room > 4 ? room : CLOUD_ROOM;
        } catch (e) {
            return CLOUD_ROOM;
        }
    }

    function renderCloud(data, counted) {
        // The player's own entry is shown in the form they gave ("lights"),
        // even when it was counted together with another form ("light")
        const own = data.yoursText || data.yours;
        const items = data.items.map((item) => (
            item.text === data.yours ? { text: own, count: item.count, mine: true } : item));
        // The player always sees their own answer, public yet or not
        if (data.yours && !items.some((item) => item.mine)) {
            items.push({ text: own, count: Math.max(1, data.yoursCount), mine: true });
        }
        const few = data.total < FEW_ANSWERS;
        if (!counted) $('cloudNote').textContent = t('cloud.notCounted');
        // The server kept an earlier answer to this word instead of this one
        else if (data.saved === false && data.yours) $('cloudNote').textContent = t('cloud.alreadyAnswered', { answer: own });
        else $('cloudNote').textContent = few ? t('cloud.first') : t('cloud.total', { count: data.total });
        // Only explain the two-person rule while the server is applying it
        $('cloudDetail').textContent = data.minCount > 1 ? t('cloud.rule') : '';

        const max = Math.max(1, ...items.map((item) => item.count));
        const size = (count) => 0.9 + 1.7 * (max > 1 ? Math.log(count) / Math.log(max) : 0);
        const cloud = $('cloud');
        const layout = CloudLayout.place(
            items.map((item) => ({ ...item, size: size(item.count) })), textMeasurer(cloud), roomFor(cloud));

        // Sized in its own em and shrunk to the width there is; words sit at
        // percentages of it, so the cloud keeps its shape at any size
        cloud.style.width = `${layout.width.toFixed(3)}em`;
        cloud.style.height = `${layout.height.toFixed(3)}em`;
        cloud.style.fontSize = `min(1em, ${(100 / Math.max(layout.width, 1)).toFixed(3)}cqw)`;
        cloud.replaceChildren(...layout.words.map((word) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = word.mine ? 'cloud-word mine' : 'cloud-word';
            button.lang = 'en';
            button.textContent = word.text;
            button.style.fontSize = `${word.size.toFixed(3)}em`;
            button.style.left = `${(100 * word.x / layout.width).toFixed(2)}%`;
            button.style.top = `${(100 * word.y / layout.height).toFixed(2)}%`;
            button.addEventListener('click', () => {
                $('cloudDetail').textContent = `${word.text}: ${word.count}`;
            });
            return button;
        }));
    }

    function sendAnswer(corrected) {
        const sent = entry();
        Ads.answered();   // Google Ads: this visit produced a player (once per load)
        requestCloud(() => Api.submit({
            word: sent.word,
            answer: sent.answer,
            // Lets the server prefer an answer others gave that sounds the same
            alternatives: corrected ? [] : sent.alternatives,
            reactionMs: sent.reactionMs,
            mode,
            repeated: sent.repeated,
            corrected,
            firstHeard: sent.firstHeard,
            version: PAGE_VERSION,
            language: I18n.getBrowserLanguage()
        }).then((data) => {
            // "made" was taken to be "maid", which others had said
            if (data.heardAs && sent.answer !== data.heardAs) {
                sent.answer = data.heardAs;
                if (entry() === sent) $('answer').textContent = sent.answer;
            }
            return data;
        }), true);
    }

    // ─── Result ───

    function showResult() {
        cloudToken += 1;   // Whatever was loading belongs to an earlier screen
        $('cloudBox').hidden = true;
        $('resultProgress').textContent = progress();
        $('resultCue').textContent = entry().word;
        $('fixForm').hidden = true;
        $('fix').hidden = false;
        $('alternatives').hidden = true;
        showScreen('result');
        $('next').focus();
    }

    /** corrected: the player changed an answer that was already sent. */
    function showAnswer(labelKey, alternatives, corrected) {
        $('resultLabel').textContent = t(labelKey);
        $('answer').textContent = entry().answer;
        $('next').textContent = t('result.next');
        $('retry').hidden = true;
        $('fix').textContent = t('result.fix');
        showResult();

        $('alternatives').hidden = alternatives.length === 0;
        $('alternativeList').replaceChildren(...alternatives.map((text) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'chip';
            button.lang = 'en';
            button.textContent = text;
            button.addEventListener('click', () => useCorrection(text));
            return button;
        }));

        markSeen();
        sendAnswer(corrected);
    }

    /**
     * Too slow means no second chance: a considered answer isn't a gut one.
     * The player still sees the cloud, without adding to it. canRepeat is
     * only for an answer given in time that wasn't understood.
     */
    function showNoAnswer(messageKey, canRepeat) {
        stopRound();
        $('resultLabel').textContent = t(messageKey);
        $('answer').textContent = '';
        $('next').textContent = t(canRepeat ? 'result.skip' : 'result.next');
        $('fix').textContent = t('result.typeIt');
        showResult();
        $('retry').hidden = !canRepeat;
        $('fix').hidden = !canRepeat;
        $(canRepeat ? 'retry' : 'next').focus();

        if (!canRepeat) {
            markSeen();
            const word = entry().word;
            // Running out of time is recorded; looking away from the page isn't
            const ranOut = messageKey === 'result.timeout';
            requestCloud(() => (ranOut ? Api.timedOut({
                word, mode, version: PAGE_VERSION, language: I18n.getBrowserLanguage()
            }) : Api.cloud(word)), false);
        }
    }

    /** A different answer than first shown; the reaction time still stands. */
    function useCorrection(text) {
        const corrected = entry().answer !== '';   // Otherwise it's "Type it" after not being understood
        entry().answer = text;
        showAnswer(mode === 'speech' ? 'result.youSaid' : 'result.youTyped', [], corrected);
    }

    function openFix() {
        $('fix').hidden = true;
        $('alternatives').hidden = true;
        $('fixForm').hidden = false;
        $('fixInput').value = entry().answer;
        $('fixInput').focus();
        $('fixInput').select();
    }

    function onFixSubmit(event) {
        event.preventDefault();
        const text = Speech.clean($('fixInput').value);
        if (text) useCorrection(text);
    }

    /** Spoke in time, was never understood, and gave up: worth knowing about. */
    function reportGivenUp() {
        const left = entry();
        if (!Api.enabled || !left || !left.repeated || left.answer || left.reported) return;
        left.reported = true;
        Api.timedOut({
            word: left.word, kind: 'unheard', mode, version: PAGE_VERSION, language: I18n.getBrowserLanguage()
        }).catch(() => {});
    }

    function next() {
        reportGivenUp();
        markSeen();
        index = nextUnseen(index + 1);
        if (index >= 0) {
            startRound();
        } else {
            // Through the whole list: the next visit starts over
            index = WORDS.length;
            seen = new Set();
            saveSeen();
            showSummary();
        }
    }

    // ─── Start and summary ───

    function start(startMode) {
        mode = startMode;
        Tracking.mic(mode);
        loadSeen();
        index = Math.max(0, nextUnseen(0));
        entries = [];
        startRound();
    }

    function showStart() {
        $('how').textContent = t('start.how', { seconds: LIMIT_MS / 1000 });
        $('englishNote').hidden = I18n.getLanguage() === 'en';
        $('unsupported').hidden = Speech.supported;
        $('privacy').hidden = !Speech.supported;
        $('saved').hidden = !Api.enabled;
        $('testMode').hidden = !(Api.enabled && Api.testMode);
        $('policyLink').href = AppConfig.PRIVACY_URL;
        $('madeBy').href = AppConfig.ABOUT_URL;
        // What the privacy policy asks for when someone wants their answers deleted
        $('playerId').hidden = !Api.enabled;
        $('playerId').textContent = Api.enabled ? t('start.yourId', { id: Api.playerId() }) : '';
        $('startSpeech').hidden = !Speech.supported;
        showScreen('start');
        $(Speech.supported ? 'startSpeech' : 'startTyping').focus();
    }

    function showSummary() {
        reportGivenUp();
        stopRound();
        const played = entries.filter(Boolean);
        const spoken = played.filter((e) => e.firstHeard !== null);
        const right = spoken.filter((e) => e.firstHeard && e.firstHeard === e.answer);
        $('accuracy').hidden = spoken.length === 0;
        $('accuracy').textContent = t('summary.accuracy', { right: right.length, total: spoken.length });

        $('summaryList').replaceChildren(...played.map((e) => {
            const item = document.createElement('li');
            const word = document.createElement('span');
            word.className = 'summary-word';
            word.lang = 'en';
            word.textContent = e.word;
            const answer = document.createElement('span');
            answer.className = 'summary-answer';
            answer.textContent = e.answer || t('summary.none');
            item.append(word, answer);
            if (e.firstHeard && e.firstHeard !== e.answer) {
                const heard = document.createElement('span');
                heard.className = 'summary-heard';
                heard.textContent = t('summary.heard', { text: e.firstHeard });
                item.append(heard);
            }
            return item;
        }));
        showScreen('summary');
        $('restart').focus();
    }

    // ─── Wiring ───

    function init() {
        migrateStorage();   // Before anything reads saved data
        I18n.init();
        document.title = PROJECT_NAME;
        ControlsConfig.init();
        initTouchControls();
        Api.wake();
        Tracking.init();
        Share.init();
        ['aria-label', 'title'].forEach((name) => $('shareCorner').setAttribute(name, t('share.button')));
        $('shareCorner').addEventListener('click', () => {
            // Mid-word, the clock can't keep running behind the popup: the
            // word is set aside, as when the player looks away from the page
            if (screen === 'round') showNoAnswer('result.paused', false);
            Share.open($('shareCorner'));
        });
        Install.init();

        $('startSpeech').addEventListener('click', () => start('speech'));
        $('startTyping').addEventListener('click', () => start('typing'));
        $('switchMode').addEventListener('click', switchMode);
        $('allowMic').addEventListener('click', allowMicrophone);
        $('typeInput').addEventListener('input', onTypeInput);
        $('typeForm').addEventListener('submit', onTypeSubmit);
        $('next').addEventListener('click', next);
        $('retry').addEventListener('click', startRound);
        $('fix').addEventListener('click', openFix);
        $('fixForm').addEventListener('submit', onFixSubmit);
        $('restart').addEventListener('click', showStart);
        $('timerBar').style.setProperty('--limit', `${LIMIT_MS}ms`);

        // A held Enter repeats, and focus moves to a new button on every
        // screen, so without this it would race through the words.
        document.addEventListener('keydown', (event) => {
            if (event.repeat && event.key === 'Enter') event.preventDefault();
        });

        // Don't keep listening, or run the clock down, in a hidden tab
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && screen === 'round') showNoAnswer('result.paused', false);
        });

        showStart();
        console.log(`${PROJECT_NAME} v${PAGE_VERSION} ready`);
    }

    init();

    return {
        /** True when reloading the page would lose nothing. */
        isIdle: () => screen === 'start'
    };
})();
