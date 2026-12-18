/**
 * Device detection and touch input. Skeleton: the API matches TANTЯO's
 * touch-controls.js, with placeholder bodies.
 */
const { DeviceDetection, detectOS, SwipeControls, TabletMode, touchRepeat, initTouchControls } = (() => {
    const DeviceDetection = {
        isMobile: false,
        isTablet: false,
        isTouch: false,

        /** Returns 'phone', 'tablet' or 'desktop'. TODO */
        detect() {
            return 'desktop';
        }
    };

    /** Returns 'iOS', 'Android', 'Windows', 'macOS', 'Linux' or 'Other'. TODO */
    function detectOS() {
        return 'Other';
    }

    const SwipeControls = {
        enabled: false,
        enable() {},
        disable() {}
    };

    const TabletMode = {
        enabled: false,
        init() {},
        updateMode() {},
        applyMode() {},
        toggle() {}
    };

    // Key-repeat emulation for on-screen buttons
    const touchRepeat = {
        initialDelay: 200,  // ms before repeating starts
        repeatRate: 40,     // ms between repeats
        timers: new Map()
    };

    /** Bind on-screen controls. TODO */
    function initTouchControls() {}

    return { DeviceDetection, detectOS, SwipeControls, TabletMode, touchRepeat, initTouchControls };
})();
