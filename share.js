/**
 * Share: the share popup's buttons, the same pattern as the other games.
 *
 * Every link carries ?via=<platform>, so arrivals through it can be counted
 * (tracking.js reads and strips it). The platform list must stay in step
 * with SHARE_PLATFORMS in the back end's app.py, which drops anything else.
 */
const Share = (() => {
    const PLATFORMS = ['twitter', 'facebook', 'reddit', 'whatsapp', 'telegram', 'copylink', 'native'];
    const $ = (id) => document.getElementById(id);

    let opener = null;   // The button that opened the popup: focus returns to it

    const url = (platform) => `${AppConfig.SHARE_URL}?via=${encodeURIComponent(platform)}`;
    const text = () => I18n.t('share.text');

    const BUILDERS = {
        twitter: (u, t) => `https://x.com/intent/tweet?text=${encodeURIComponent(t)}&url=${encodeURIComponent(u)}`,
        facebook: (u) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}`,
        reddit: (u, t) => `https://www.reddit.com/submit?url=${encodeURIComponent(u)}&title=${encodeURIComponent(t)}`,
        whatsapp: (u, t) => `https://wa.me/?text=${encodeURIComponent(`${t} ${u}`)}`,
        telegram: (u, t) => `https://t.me/share/url?url=${encodeURIComponent(u)}&text=${encodeURIComponent(t)}`
    };

    function copy(value) {
        try {
            const field = document.createElement('textarea');
            field.value = value;
            field.setAttribute('readonly', '');
            field.style.cssText = 'position:fixed;top:-100vh;opacity:0;';
            document.body.appendChild(field);
            field.select();
            const copied = document.execCommand && document.execCommand('copy');
            document.body.removeChild(field);
            if (copied) return true;
        } catch (e) { /* try the newer way */ }
        if (navigator.clipboard) {
            navigator.clipboard.writeText(value).catch(() => {});
            return true;
        }
        return false;
    }

    function handle(platform, button) {
        if (!PLATFORMS.includes(platform)) return;
        Tracking.share(platform);
        const link = url(platform);
        if (platform === 'native') {
            navigator.share({ title: PROJECT_NAME, text: text(), url: link }).catch(() => {});
        } else if (platform === 'copylink') {
            if (copy(link)) {
                const label = button.querySelector('span');
                label.textContent = I18n.t('share.copied');
                setTimeout(() => { label.textContent = I18n.t('share.copyLink'); }, 1500);
            }
        } else {
            window.open(BUILDERS[platform](link, text()), '_blank', 'noopener');
        }
    }

    function open(from) {
        opener = from || null;
        $('shareOverlay').hidden = false;
        $('shareClose').focus();
    }

    function close() {
        $('shareOverlay').hidden = true;
        if (opener) opener.focus();
        opener = null;
    }

    function init() {
        $('shareOverlay').hidden = true;
        document.querySelectorAll('[data-share-platform]').forEach((button) => {
            button.addEventListener('click', () => handle(button.dataset.sharePlatform, button));
        });
        // The phone's own share sheet, where there is one
        $('shareNative').hidden = !navigator.share;
        ['shareStart', 'shareSummary'].forEach((id) => $(id).addEventListener('click', () => open($(id))));
        $('shareClose').addEventListener('click', close);
        $('shareOverlay').addEventListener('click', (event) => {
            if (event.target === $('shareOverlay')) close();   // Outside the box
        });
        $('shareOverlay').addEventListener('keydown', (event) => {
            if (event.key === 'Escape') close();
        });
    }

    return { init, open, close, url, isOpen: () => !$('shareOverlay').hidden };
})();
