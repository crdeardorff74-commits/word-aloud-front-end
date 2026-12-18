/**
 * Internationalization: language detection, translation lookups, and DOM
 * translation. app.js calls I18n.init().
 */
const I18n = (() => {
    const STORAGE_KEY = `${PROJECT_SLUG}_lang`;
    const RTL_LANGUAGES = ['ar'];
    let currentLang = 'en';

    const SUPPORTED_LANGUAGES = {
        en: 'English',
        es: 'Español',
        fr: 'Français',
        de: 'Deutsch',
        pt: 'Português',
        ja: '日本語',
        ko: '한국어',
        zh: '中文',
        ru: 'Русский',
        it: 'Italiano',
        nl: 'Nederlands',
        pl: 'Polski',
        tr: 'Türkçe',
        ar: 'العربية',
        hi: 'हिन्दी'
    };

    // The title is a proper name, identical in every language, so it lives in
    // `en` alone. Every other key must be added to ALL languages in the same
    // edit (universal rule 5).
    const translations = {
        en: {
            'app.title': PROJECT_NAME
        },
        es: {},
        fr: {},
        de: {},
        pt: {},
        ja: {},
        ko: {},
        zh: {},
        ru: {},
        it: {},
        nl: {},
        pl: {},
        tr: {},
        ar: {},
        hi: {}
    };

    // Priority: saved choice > browser language > English
    function detectLanguage() {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved && SUPPORTED_LANGUAGES[saved]) return saved;
        } catch (e) { /* storage unavailable (private mode) */ }

        const shortLang = getBrowserLanguage().slice(0, 2).toLowerCase();
        return SUPPORTED_LANGUAGES[shortLang] ? shortLang : 'en';
    }

    function init() {
        currentLang = detectLanguage();
        applyTranslations();
    }

    /** Look up a key, falling back to English, then to the key itself. */
    function t(key, params = {}) {
        let str = translations[currentLang][key] || translations.en[key] || key;
        for (const [name, value] of Object.entries(params)) {
            str = str.split(`{${name}}`).join(value);
        }
        return str;
    }

    /**
     * Translate the DOM:
     *   data-i18n="key"              textContent
     *   data-i18n-html="key"         innerHTML (trusted strings only)
     *   data-i18n-placeholder="key"  placeholder attribute
     *   data-i18n-tooltip="key"      data-tooltip attribute
     */
    function applyTranslations() {
        document.documentElement.lang = currentLang;
        document.documentElement.dir = RTL_LANGUAGES.includes(currentLang) ? 'rtl' : 'ltr';

        document.querySelectorAll('[data-i18n]').forEach((el) => {
            el.textContent = t(el.getAttribute('data-i18n'));
        });
        document.querySelectorAll('[data-i18n-html]').forEach((el) => {
            el.innerHTML = t(el.getAttribute('data-i18n-html'));
        });
        document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
            el.placeholder = t(el.getAttribute('data-i18n-placeholder'));
        });
        document.querySelectorAll('[data-i18n-tooltip]').forEach((el) => {
            el.setAttribute('data-tooltip', t(el.getAttribute('data-i18n-tooltip')));
        });
    }

    function setLanguage(lang) {
        if (!SUPPORTED_LANGUAGES[lang]) return;
        currentLang = lang;
        try {
            localStorage.setItem(STORAGE_KEY, lang);
        } catch (e) { /* choice lasts for this page load only */ }
        applyTranslations();
    }

    function getLanguage() {
        return currentLang;
    }

    function getLanguageName(lang) {
        return SUPPORTED_LANGUAGES[lang || currentLang] || SUPPORTED_LANGUAGES.en;
    }

    function getSupportedLanguages() {
        return { ...SUPPORTED_LANGUAGES };
    }

    /** Full browser language tag, e.g. "en-US". */
    function getBrowserLanguage() {
        return navigator.language || 'en';
    }

    return {
        init,
        t,
        setLanguage,
        getLanguage,
        getLanguageName,
        getSupportedLanguages,
        getBrowserLanguage,
        applyTranslations
    };
})();
