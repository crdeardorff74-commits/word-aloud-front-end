/**
 * Keyboard bindings. Skeleton: the API matches TANTЯO's ControlsConfig (minus
 * its gamepad members), with no bindings defined yet.
 */
const ControlsConfig = (() => {
    // Action name -> list of KeyboardEvent.key values
    const keyboardBindings = {};

    /** Load saved bindings. TODO */
    function init() {}

    /** Current bindings, in the shape applyBindings() accepts. */
    function getBindings() {
        return { keyboard: keyboardBindings };
    }

    /** Apply and save a set of bindings. TODO */
    function applyBindings(bindings) {}

    /** The action a key is bound to, or null. TODO */
    function getKeyboardAction(key) {
        return null;
    }

    /** Display name for a key. TODO: friendly names for Space, arrows, etc. */
    function formatKeyName(key) {
        return key;
    }

    /** Refresh the controls section of the settings UI. TODO */
    function updateUI() {}

    return {
        init,
        getBindings,
        applyBindings,
        getKeyboardAction,
        formatKeyName,
        updateUI,
        get keyboard() { return keyboardBindings; }
    };
})();
