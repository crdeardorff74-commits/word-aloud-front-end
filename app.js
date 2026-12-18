/**
 * Entry point and game flow: start -> (round -> result) per word -> summary.
 * Loaded last, at the end of <body>, so the DOM is ready.
 *
 * Prototype: answers live in memory only and nothing is sent to a server.
 */
const App = (() => {
    const ANSWER_LANG = 'en-US';   // The word list is English only for now
    const LIMIT_MS = 5000;         // Time to start speaking or typing

    const $ = (id) => document.getElementById(id);
    const t = I18n.t;

    let screen = 'start';
    let mode = 'speech';     // 'speech' or 'typing'; sticky between words
    let index = 0;           // Position in WORDS
    let entries = [];        // One per word reached, see newEntry()
    let listener = null;     // Active Speech.listen() handle
    let typingTimer = null;
    let typingReadyAt = 0;
    let typingReactionMs = null;

    // ─── Helpers ───

    function showScreen(name) {
        screen = name;
        ['start', 'round', 'result', 'summary'].forEach((id) => {
            $(id).hidden = id !== name;
        });
    }

    function newEntry(word) {
        return {
            word,
            answer: '',        // What the player settled on
            firstHeard: null,  // First speech attempt; '' if nothing was recognized
            reactionMs: null,
            repeated: false    // Not understood at first, so said or typed again
        };
    }

    const entry = () => entries[index];

    const seconds = (ms) => (ms / 1000).toLocaleString(I18n.getLanguage(), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1
    });

    const progress = () => t('round.progress', { current: index + 1, total: WORDS.length });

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
                mode = 'typing';
                startRound();
                $('roundNotice').textContent = t(`error.${result.reason}`);
                return;
            }
            // A timeout says nothing about recognition quality, so only real
            // attempts count toward "heard right the first time".
            if (result.status !== 'timeout' && entry().firstHeard === null) {
                entry().firstHeard = result.status === 'ok' ? result.texts[0] : '';
            }
            // A repeated answer keeps the reaction time of its first attempt
            if (entry().reactionMs === null && result.reactionMs != null) {
                entry().reactionMs = result.reactionMs;
            }
            if (result.status === 'ok') {
                entry().answer = result.texts[0];
                showAnswer('result.youSaid', result.texts.slice(1, 4));
            } else if (result.status === 'unheard') {
                // Answered in time; the recognizer failed, so they may repeat it
                entry().repeated = true;
                showNoAnswer('result.unheard', true);
            } else {
                showNoAnswer('result.timeout', false);
            }
        });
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
        typingTimer = setTimeout(() => showNoAnswer('result.timeout'), LIMIT_MS);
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
        showAnswer('result.youTyped', []);
    }

    function switchMode() {
        mode = mode === 'speech' ? 'typing' : 'speech';
        startRound();
    }

    // ─── Result ───

    function showResult() {
        $('resultProgress').textContent = progress();
        $('resultCue').textContent = entry().word;
        $('fixForm').hidden = true;
        $('fix').hidden = false;
        $('alternatives').hidden = true;
        showScreen('result');
        $('next').focus();
    }

    function showAnswer(labelKey, alternatives) {
        $('resultLabel').textContent = t(labelKey);
        $('answer').textContent = entry().answer;
        $('reaction').textContent = entry().reactionMs === null
            ? '' : t('result.reaction', { seconds: seconds(entry().reactionMs) });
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
    }

    /**
     * Too slow means no second chance: a considered answer isn't a gut one.
     * canRepeat is only for an answer given in time that wasn't understood.
     */
    function showNoAnswer(messageKey, canRepeat) {
        stopRound();
        $('resultLabel').textContent = t(messageKey);
        $('answer').textContent = '';
        $('reaction').textContent = '';
        $('next').textContent = t(canRepeat ? 'result.skip' : 'result.next');
        $('fix').textContent = t('result.typeIt');
        showResult();
        $('retry').hidden = !canRepeat;
        $('fix').hidden = !canRepeat;
        $(canRepeat ? 'retry' : 'next').focus();
    }

    /** The player corrected what was heard; the reaction time still stands. */
    function useCorrection(text) {
        entry().answer = text;
        showAnswer(mode === 'speech' ? 'result.youSaid' : 'result.youTyped', []);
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

    function next() {
        index += 1;
        if (index < WORDS.length) startRound();
        else showSummary();
    }

    // ─── Start and summary ───

    function start(startMode) {
        mode = startMode;
        index = 0;
        entries = [];
        startRound();
    }

    function showStart() {
        $('how').textContent = t('start.how', { seconds: LIMIT_MS / 1000 });
        $('englishNote').hidden = I18n.getLanguage() === 'en';
        $('unsupported').hidden = Speech.supported;
        $('privacy').hidden = !Speech.supported;
        $('startSpeech').hidden = !Speech.supported;
        showScreen('start');
        $(Speech.supported ? 'startSpeech' : 'startTyping').focus();
    }

    function showSummary() {
        stopRound();
        const spoken = entries.filter((e) => e.firstHeard !== null);
        const right = spoken.filter((e) => e.firstHeard && e.firstHeard === e.answer);
        $('accuracy').hidden = spoken.length === 0;
        $('accuracy').textContent = t('summary.accuracy', { right: right.length, total: spoken.length });

        $('summaryList').replaceChildren(...entries.map((e) => {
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
        I18n.init();
        document.title = PROJECT_NAME;
        ControlsConfig.init();
        initTouchControls();

        $('startSpeech').addEventListener('click', () => start('speech'));
        $('startTyping').addEventListener('click', () => start('typing'));
        $('switchMode').addEventListener('click', switchMode);
        $('typeInput').addEventListener('input', onTypeInput);
        $('typeForm').addEventListener('submit', onTypeSubmit);
        $('next').addEventListener('click', next);
        $('retry').addEventListener('click', startRound);
        $('fix').addEventListener('click', openFix);
        $('fixForm').addEventListener('submit', onFixSubmit);
        $('finish').addEventListener('click', showSummary);
        $('restart').addEventListener('click', showStart);
        $('timerBar').style.setProperty('--limit', `${LIMIT_MS}ms`);

        // A held Enter repeats, and focus moves to a new button on every
        // screen, so without this it would race through the words.
        document.addEventListener('keydown', (event) => {
            if (event.repeat && event.key === 'Enter') event.preventDefault();
        });

        // Don't keep listening, or run the clock down, in a hidden tab
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && screen === 'round') showNoAnswer('result.paused');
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
