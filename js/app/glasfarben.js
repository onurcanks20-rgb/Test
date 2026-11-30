/* Gemeinsame Farbwerte für frühen Start, Einstellungen und Wischvorschauen. */
(() => {
    'use strict';
    const defaults = Object.freeze({glasFarbton:215, glasIntensitaet:55});
    function number(value, fallback, max) {
        if (!['number','string'].includes(typeof value) || String(value).trim() === '') return fallback;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? Math.round(Math.min(max,Math.max(0,parsed))) : fallback;
    }
    function normalize(settings = {}) {
        return {
            glasFarbton:number(settings?.glasFarbton,defaults.glasFarbton,360),
            glasIntensitaet:number(settings?.glasIntensitaet,defaults.glasIntensitaet,100)
        };
    }
    function apply(root, settings) {
        const values = normalize(settings);
        root.style.setProperty('--glass-h',String(values.glasFarbton));
        root.style.setProperty('--glass-h-secondary',String((values.glasFarbton + 332) % 360));
        root.style.setProperty('--glass-s',Math.round(values.glasIntensitaet * .72) + '%');
        root.style.setProperty('--glass-glow',String(Number((values.glasIntensitaet * .0034).toFixed(3))));
        return values;
    }
    window.KostentrackerGlas = Object.freeze({defaults,normalize,apply});
})();
