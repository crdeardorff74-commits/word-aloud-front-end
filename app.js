/**
 * Entry point. Loaded last, at the end of <body>, so the DOM is ready.
 */
(() => {
    I18n.init();
    document.title = PROJECT_NAME;
    ControlsConfig.init();
    initTouchControls();

    console.log(`${PROJECT_NAME} v${PAGE_VERSION} ready`);
})();
