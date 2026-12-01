Kostentracker.module({
    id: "js/ui/tab-wischen-animation.js",
    dependencies: ["prepareTabSwipeTargets"],
    session: [],
    read: [],
    write: [],
    replace: false
}, (context, dependencies) => {
    "use strict";

    const viewIds = ["home", "uebersichtView", "statistikView", "reisen", "travelOverviewView"];
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const activeView = () => viewIds.map(id => document.getElementById(id))
        .find(view => view && !view.classList.contains("hidden"));

    let overlay = null;
    let shadow = null;
    let tabSlide = null;
    let warmedTabs = null;
    let prepareFrame = 0;
    let prepareIdle = null;
    let touching = false;
    const springEasing = window.CSS?.supports?.("transition-timing-function", "linear(0, 1)");

    // Release motion as a critically damped spring. The curve starts with the
    // finger's exact speed and settles without a visible stop, sampled into a
    // CSS linear() easing so the compositor runs it at the display refresh rate.
    function releaseMotion(remaining, width, releaseVelocity) {
        if (reducedMotion?.matches) return {duration: 0, easing: "linear"};
        if (springEasing && remaining > 1) {
            const omega = 23;
            const v0 = releaseVelocity * 1000 / remaining;
            const position = v0 > omega
                ? t => 1 - Math.exp(-v0 * t)
                : t => 1 - (1 + (omega - v0) * t) * Math.exp(-omega * t);
            const tolerance = Math.min(.5, .35 / remaining);
            let end = .05;
            while (end < .7 && 1 - position(end) > tolerance) end += .004;
            const steps = Math.max(16, Math.min(72, Math.round(end * 1000 / 6)));
            const points = [];
            for (let i = 0; i < steps; i++) points.push(position(end * i / steps).toFixed(4));
            points.push("1");
            return {duration: Math.round(end * 1000), easing: `linear(${points.join(",")})`};
        }
        const duration = Math.round(Math.max(260, Math.min(440,
            280 + 150 * remaining / width - Math.min(90, releaseVelocity * 55))));
        const slope = remaining > 1 ? Math.min(3, releaseVelocity * duration / remaining) : 0;
        return {duration, easing: `cubic-bezier(.25,${(slope * .25).toFixed(3)},.25,1)`};
    }

    function ensureOverlay() {
        if (overlay) return;
        overlay = document.createElement('div');
        overlay.setAttribute('aria-hidden', 'true');
        overlay.inert = true;
        overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:hidden;pointer-events:none;display:none;';
        shadow = overlay.attachShadow({mode:'closed'});
        const style = document.createElement('style');
        // Same-origin external stylesheets are loaded before this classic script executes.
        const sheetRules = Array.from(document.styleSheets || []).flatMap(sheet => {
            try { return Array.from(sheet.cssRules || []).map(rule => rule.cssText); }
            catch (_) { return []; }
        });
        style.textContent = (sheetRules.length ? sheetRules.join('\n') : [...document.querySelectorAll('style')].map(el => el.textContent).join('\n')).replace(/:root\[data-theme="(light|dark)"\]/g, ':host([data-theme="$1"])')
            .replace(/:root/g, ':host').replace(/\bbody\b/g, '.tab-slide-content').replace(/\bhtml\b/g, '.tab-slide-content') + `
            :host, :host * { pointer-events:none !important; }
            :host { font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text",sans-serif; }
            .tab-slide-layer { position:absolute; inset:0; overflow:hidden; background:var(--bg); will-change:transform; contain:paint; }
            .tab-slide-content * { backdrop-filter:none !important; -webkit-backdrop-filter:none !important; animation:none !important; transition:none !important; }
            .tab-slide-content { position:absolute; left:0; width:100%; margin:0; box-sizing:border-box; }
            `;
        shadow.appendChild(style);
        const symbols = document.querySelector('.alltag-symbols');
        if (symbols) shadow.appendChild(symbols.cloneNode(true));
        document.body.appendChild(overlay);
    }

    function snapshot(view) {
        const copy = view.cloneNode(true);
        copy.classList.remove('hidden');
        // cloneNode copies attributes; live field values and canvas pixels need copying.
        const originalFields = view.querySelectorAll('input,textarea,select');
        copy.querySelectorAll('input,textarea,select').forEach((el,i) => {
            const original = originalFields[i];
            if (!original) return;
            if (el.type !== 'file') el.value = original.value;
            if ('checked' in el) el.checked = original.checked;
        });
        const canvases = view.querySelectorAll('canvas');
        copy.querySelectorAll('canvas').forEach((el,i) => {
            try { el.getContext('2d')?.drawImage(canvases[i],0,0); } catch (_) {}
        });
        return copy;
    }

    function syncPreviewTheme() {
        overlay.dataset.theme = document.documentElement.dataset.theme;
        const theme = getComputedStyle(document.documentElement);
        for (let i = 0; i < theme.length; i++) {
            const key = theme[i];
            if (key.startsWith('--')) overlay.style.setProperty(key, theme.getPropertyValue(key));
        }
    }

    function layer(node) {
        const page = document.createElement("div");
        page.className = "tab-slide-layer";
        const content = document.createElement("div");
        content.className = "tab-slide-content";
        content.style.top = "0";
        content.appendChild(node);
        page.appendChild(content);
        return page;
    }

    function cancelPreparation() {
        cancelAnimationFrame(prepareFrame);
        prepareFrame = 0;
        if (prepareIdle === null) return;
        if (window.requestIdleCallback && window.cancelIdleCallback) window.cancelIdleCallback(prepareIdle);
        else clearTimeout(prepareIdle);
        prepareIdle = null;
    }

    function schedulePreparation() {
        if (prepareFrame || prepareIdle !== null || touching || tabSlide || document.hidden || reducedMotion?.matches) return;
        prepareFrame = requestAnimationFrame(() => {
            prepareFrame = 0;
            const prepare = () => {
                prepareIdle = null;
                if (!touching && !tabSlide && !document.hidden) prepareTabLayers(activeView());
            };
            prepareIdle = window.requestIdleCallback
                ? window.requestIdleCallback(prepare, {timeout: 350})
                : setTimeout(prepare, 65);
        });
    }

    function prepareTabLayers(view) {
        if (!view || reducedMotion?.matches || warmedTabs?.view === view) return;
        const targets = dependencies.prepareTabSwipeTargets?.(view) || [];
        if (!targets.length) return;
        ensureOverlay();
        syncPreviewTheme();
        discardWarmed();
        const current = layer(snapshot(view));
        const adjacent = new Map(targets.map(target => [target, layer(snapshot(target))]));
        // Attach the copies hidden ahead of time: style, layout and raster work
        // happens now instead of in the first frame of the swipe.
        current.firstElementChild.style.top = -window.scrollY + "px";
        overlay.style.visibility = "hidden";
        shadow.appendChild(current);
        for (const page of adjacent.values()) shadow.appendChild(page);
        overlay.style.display = "block";
        warmedTabs = {view, current, adjacent, scroll: window.scrollY};
    }

    function discardWarmed() {
        const warm = warmedTabs;
        warmedTabs = null;
        if (!warm) return;
        warm.current.remove();
        for (const page of warm.adjacent.values()) page.remove();
        if (!tabSlide && overlay) overlay.style.display = "none";
    }

    function clearTabSlide() {
        const slide = tabSlide;
        if (!slide) return;
        tabSlide = null;
        cancelAnimationFrame(slide.frame);
        clearTimeout(slide.timer);
        slide.current.remove();
        slide.next.remove();
        overlay.style.bottom = '';
        slide.nav.style.zIndex = slide.navZIndex;
        overlay.style.display = "none";
        overlay.style.visibility = "hidden";
        schedulePreparation();
    }

    function beginTabSlide(view, target, direction, prepareTarget) {
        if (tabSlide || reducedMotion?.matches) return false;
        const nav = document.getElementById('categoryBottomNav');
        if (!nav || nav.classList.contains('hidden')) return false;
        cancelPreparation();
        ensureOverlay();
        const width = window.innerWidth;
        const scroll = window.scrollY;
        const bottom = Math.max(0, window.innerHeight - nav.getBoundingClientRect().top);
        const prepared = warmedTabs?.view === view ? warmedTabs : null;
        if (!prepared) discardWarmed();
        warmedTabs = null;
        let current = prepared?.current;
        let next = prepared?.adjacent.get(target);
        if (prepared) {
            for (const [key, page] of prepared.adjacent) if (key !== target) page.remove();
            if (!next) { current.remove(); current = null; }
        }
        if (!current || !next) {
            syncPreviewTheme();
            if (!next) {
                prepareTarget?.();
                next = layer(snapshot(target));
            }
            current ??= layer(snapshot(view));
        }
        if (!current.isConnected || prepared?.scroll !== scroll) current.firstElementChild.style.top = -scroll + 'px';
        if (!current.isConnected) shadow.appendChild(current);
        if (!next.isConnected) shadow.appendChild(next);
        const navZIndex = nav.style.zIndex;
        nav.style.zIndex = '10001';
        overlay.style.bottom = bottom + 'px';
        tabSlide = {current, next, width, direction, nav, navZIndex, distance:0, lastSample:performance.now(), velocity:0, frame:0, timer:0, finishing:false, navigating:false};
        paintTabSlide(tabSlide);
        overlay.style.display = 'block';
        overlay.style.visibility = 'visible';
        return true;
    }

    function paintTabSlide(slide) {
        const offset = slide.distance * slide.direction;
        slide.current.style.transform = `translate3d(${offset}px,0,0)`;
        slide.next.style.transform = `translate3d(${offset - slide.direction * slide.width}px,0,0)`;
    }

    function moveTabSlide(dx, sampleVelocity = true) {
        const slide = tabSlide;
        if (!slide || slide.finishing) return;
        const distance = Math.min(slide.width, Math.max(0, dx * slide.direction));
        if (sampleVelocity) {
            const now = performance.now();
            const elapsed = Math.max(1, now - slide.lastSample);
            const speed = (distance - slide.distance) / elapsed;
            // Use the same time-based smoothing as the independent back gesture.
            const weight = 1 - Math.exp(-elapsed / 24);
            slide.velocity += (speed - slide.velocity) * weight;
            slide.lastSample = now;
        }
        slide.distance = distance;
        if (!slide.frame) slide.frame = requestAnimationFrame(() => {
            slide.frame = 0;
            paintTabSlide(slide);
        });
    }

    function finishTabSlide(onCommit, decide = false) {
        const slide = tabSlide;
        if (!slide || slide.finishing) return;
        slide.finishing = true;
        cancelAnimationFrame(slide.frame);
        paintTabSlide(slide);
        slide.current.getBoundingClientRect();
        const recent = performance.now() - slide.lastSample < 90;
        if (decide && onCommit) {
            // A quick flick commits early; flicking back cancels a long drag.
            const velocity = recent ? slide.velocity : 0;
            const commit = (slide.distance >= 64 && velocity > -.2) ||
                (slide.distance >= 20 && velocity > .45) ||
                slide.distance + Math.max(0, velocity) * 160 >= slide.width * .5;
            if (!commit) onCommit = undefined;
        }
        const remaining = Math.abs((onCommit ? slide.width : 0) - slide.distance);
        const releaseVelocity = recent ? Math.max(0, onCommit ? slide.velocity : -slide.velocity) : 0;
        const {duration, easing} = releaseMotion(remaining, slide.width, releaseVelocity);
        slide.current.style.transition = slide.next.style.transition = `transform ${duration}ms ${easing}`;
        slide.distance = onCommit ? slide.width : 0;
        paintTabSlide(slide);

        const complete = () => {
            if (tabSlide !== slide || slide.navigating) return;
            clearTimeout(slide.timer);
            if (!onCommit) { clearTabSlide(); return; }
            slide.navigating = true;
            try { onCommit(); }
            finally {
                slide.frame = requestAnimationFrame(() => {
                    slide.frame = requestAnimationFrame(() => {
                        if (tabSlide === slide) clearTabSlide();
                    });
                });
            }
        };
        slide.current.addEventListener('transitionend', event => {
            if (event.target === slide.current && event.propertyName === 'transform') complete();
        });
        slide.complete = complete;
        slide.timer = setTimeout(complete, duration + 50);
    }

    function invalidateTabLayers() {
        discardWarmed();
        schedulePreparation();
    }

    document.addEventListener("kostentracker:main-view-shown", () => {
        if (tabSlide && !tabSlide.navigating) clearTabSlide();
        invalidateTabLayers();
    });
    // Settle any previous tab slide before a new touch. Leave all touch
    // handling, including edge swipes, to the original event listeners.
    document.addEventListener("touchstart", () => {
        touching = true;
        cancelPreparation();
        tabSlide?.complete?.();
        clearTabSlide();
    }, {capture: true, passive: true});
    function endTouch(event) {
        touching = event.touches.length > 0;
        schedulePreparation();
    }
    document.addEventListener("touchend", endTouch, {capture: true, passive: true});
    document.addEventListener("touchcancel", endTouch, {capture: true, passive: true});
    const observer = new MutationObserver(mutations => {
        const view = activeView();
        if (mutations.some(change => change.target === document.documentElement ||
            view?.contains(change.target))) invalidateTabLayers();
    });
    for (const id of viewIds) {
        const view = document.getElementById(id);
        if (view) observer.observe(view, {subtree: true, childList: true, characterData: true,
            attributes: true, attributeFilter: ["class", "value", "checked", "selected"]});
    }
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ["data-theme", "style"]});
    document.addEventListener("kostentracker:travelModeChanged", invalidateTabLayers);
    document.addEventListener("input", invalidateTabLayers, true);
    window.addEventListener("resize", () => {
        clearTabSlide();
        invalidateTabLayers();
    });
    function suspend() {
        touching = false;
        discardWarmed();
        clearTabSlide();
        cancelPreparation();
    }
    window.addEventListener("pagehide", suspend);
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) suspend();
        else schedulePreparation();
    });

    schedulePreparation();
    return {beginTabSlide, moveTabSlide, finishTabSlide};
});
