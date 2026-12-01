Kostentracker.module({
  "id": "js/ui/zurueckwischen.js",
  "dependencies": ["isTravelMode", "travelModeRoute", "prepareBackCategoryPreview", "prepareSettingsBackPreview"],
  "session": [
    "kostentrackerRememberView",
    "backSwipePreparedView",
    "state"
  ],
  "read": [],
  "write": [],
  "replace": false
}, (context, dependencies) => {
"use strict";

        // Interactive edge navigation. Visual copies live in a shadow root so
        // duplicate form IDs never affect the app's renderers or saved inputs.
        (() => {
            const viewIds = ['home','travelOverviewView','reisen','land','haushaltView','freizeitView','ausgabenArchivView','globalArchivView','geplanteAusgabenView','sparenInvestierenView','einnahmenView','kostenView','versicherungenView','uebersichtView','statistikView','settingsView','settingsBudgetView','settingsQuickAddView','settingsWarningsView','settingsDesignView','settingsGesturesView','settingsMerchantView','settingsBackupView','serverSettingsView'];
            const cache = new Map();
            const travelTabs = new Set(['reisen','travelOverviewView']);
            const navPages = new Set(['home','uebersichtView','statistikView','reisen','travelOverviewView','land','haushaltView','freizeitView','ausgabenArchivView','globalArchivView','geplanteAusgabenView','sparenInvestierenView','einnahmenView','kostenView','versicherungenView']);
            const settingsPage = view => view?.id === 'serverSettingsView' || view?.id?.startsWith('settings');

            function targetSnapshot(view, target, cached) {
                if (['home','settingsView'].includes(target.id) && settingsPage(view)) {
                    dependencies.prepareSettingsBackPreview(target.id);
                    return snapshot(target);
                }
                const refreshed = !settingsPage(view) && dependencies.prepareBackCategoryPreview?.(target.id);
                return !refreshed && cached ? cached.node.cloneNode(true) : snapshot(target);
            }

            function retainNavigation(g) {
                // Only category-to-category navigation shares a visible live bar.
                // Settings keep their original full-height back animation.
                const nav = document.getElementById('categoryBottomNav');
                if (!nav || nav.classList.contains('hidden') || !navPages.has(g.view.id) || !navPages.has(g.targetId)) return;
                g.nav = nav;
                g.navZIndex = nav.style.zIndex;
                nav.style.zIndex = '10001';
                overlay.style.bottom = Math.max(0,window.innerHeight-nav.getBoundingClientRect().top)+'px';
            }

            const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
            const springEasing = window.CSS?.supports?.('transition-timing-function', 'linear(0, 1)');

            // Critically damped spring sampled into CSS linear(): starts at the exact
            // release speed and settles smoothly, run by the compositor at full refresh rate.
            function releaseMotion(remaining, width, releaseVelocity) {
                if (reducedMotion?.matches) return {duration:0, easing:'linear'};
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
                    points.push('1');
                    return {duration:Math.round(end * 1000), easing:`linear(${points.join(',')})`};
                }
                const duration = Math.round(Math.max(260, Math.min(440,
                    280 + 150 * remaining / width - Math.min(90, releaseVelocity * 55))));
                const slope = remaining > 1 ? Math.min(3, releaseVelocity * duration / remaining) : 0;
                return {duration, easing:`cubic-bezier(.25,${(slope * .25).toFixed(3)},.25,1)`};
            }
            const overlay = document.createElement('div');
            overlay.setAttribute('aria-hidden', 'true');
            overlay.inert = true;
            overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;overflow:hidden;pointer-events:none;display:none;visibility:hidden;opacity:0;will-change:opacity;';
            const shadow = overlay.attachShadow({mode:'closed'});
            const style = document.createElement('style');
            // Same-origin external stylesheets are loaded before this classic script executes.
            const sheetRules = Array.from(document.styleSheets || []).flatMap(sheet => {
                try { return Array.from(sheet.cssRules || []).map(rule => rule.cssText); }
                catch (_) { return []; }
            });
            style.textContent = (sheetRules.length ? sheetRules.join('\n') : [...document.querySelectorAll('style')].map(el => el.textContent).join('\n')).replace(/:root\[data-theme="(light|dark)"\]/g, ':host([data-theme="$1"])')
                .replace(/:root/g, ':host').replace(/\bbody\b/g, '.edge-page-content').replace(/\bhtml\b/g, '.edge-page-content') + `
                :host, :host * { pointer-events:none !important; }
                :host { font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text",sans-serif; }
                .edge-back-layer { position:absolute; inset:0; overflow:hidden; background:var(--bg); will-change:transform; contain:paint; }
                .edge-page-content * { backdrop-filter:none !important; -webkit-backdrop-filter:none !important; animation:none !important; transition:none !important; }
                .edge-back-front { border-left:1px solid rgba(0,0,0,.08); box-sizing:border-box; }
                .edge-page-content { position:absolute; left:0; width:100%; margin:0; box-sizing:border-box; }
                .edge-back-shade { position:absolute; inset:0; background:#000; pointer-events:none; will-change:opacity; }
                `;
            shadow.appendChild(style);
            const symbols = document.querySelector('.alltag-symbols');
            if (symbols) shadow.appendChild(symbols.cloneNode(true));
            document.body.appendChild(overlay);
            let gesture = null;
            let frame = 0;
            let cleanupTimer = 0;
            let handoffFrame = 0;
            let suppressClickUntil = 0;
            let warmed = null;
            let prepareFrame = 0;
            let prepareIdle = 0;
            const activeView = () => viewIds.map(id => document.getElementById(id)).find(el => el && !el.classList.contains('hidden'));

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

            function cleanup() {
                cancelAnimationFrame(frame);
                cancelAnimationFrame(handoffFrame);
                handoffFrame = 0;
                clearTimeout(cleanupTimer);
                frame = 0;
                if (gesture?.front) gesture.front.remove();
                if (gesture?.back) gesture.back.remove();
                overlay.style.visibility = 'hidden';
                overlay.style.opacity = '0';
                overlay.style.display = 'none';
                if (gesture?.nav) gesture.nav.style.zIndex = gesture.navZIndex;
                // An empty bottom removes the inset longhand and collapses this fixed overlay.
                overlay.style.bottom = '0px';
                gesture = null;
                schedulePreparation();
            }

            function discardPrepared() {
                warmed?.front.remove();
                warmed?.back.remove();
                warmed = null;
                if (!gesture) { overlay.style.visibility = 'hidden';
                overlay.style.opacity = '0'; overlay.style.display = 'none'; }
            }

            function syncPreviewTheme() {
                overlay.dataset.theme = document.documentElement.dataset.theme;
                const theme = getComputedStyle(document.documentElement);
                for (let i = 0; i < theme.length; i++) {
                    const key = theme[i];
                    if (key.startsWith('--')) overlay.style.setProperty(key, theme.getPropertyValue(key));
                }
            }

            function prepareViews() {
                prepareIdle = 0;
                if (gesture || document.hidden || document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')) return;
                discardPrepared();
                const view = activeView();
                const button = view?.querySelector('.back-btn');
                const targetId = button && destination(button);
                const target = targetId && document.getElementById(targetId);
                if (!target || travelTabs.has(view.id)) return;
                syncPreviewTheme();
                const cached = cache.get(targetId);
                const back = layer(targetSnapshot(view,target,cached), cached?.scroll || 0, false, settingsPage(view) && target.id === 'home');
                const sourceSnapshot = snapshot(view);
                const front = layer(sourceSnapshot, window.scrollY, true);
                warmed = {view,button,targetId,target,back,front,sourceSnapshot,preparedDay:new Date().toDateString(),width:window.innerWidth,shade:back.querySelector('.edge-back-shade')};
                front.style.transform = 'translate3d(0,0,0)';
                back.style.transform = `translate3d(${-window.innerWidth*.22}px,0,0)`;
                warmed.shade.style.opacity = '.22';
                observer.takeRecords?.();
                // Keep prepared layers attached and compositable before the first touch.
                overlay.style.display = 'block';
                overlay.style.visibility = 'hidden';
                overlay.style.opacity = '0';
            }

            function cancelPreparation() {
                cancelAnimationFrame(prepareFrame);
                prepareFrame = 0;
                if (prepareIdle) {
                    if (window.cancelIdleCallback) window.cancelIdleCallback(prepareIdle);
                    else clearTimeout(prepareIdle);
                    prepareIdle = 0;
                }
            }

            function schedulePreparation() {
                if (prepareFrame || prepareIdle || gesture || document.hidden) return;
                // Wait until the page renderer has completed, then copy in idle time.
                prepareFrame = requestAnimationFrame(() => {
                    prepareFrame = 0;
                    prepareIdle = window.requestIdleCallback
                        ? window.requestIdleCallback(prepareViews, {timeout:250})
                        : setTimeout(prepareViews,40);
                });
            }

            function invalidatePrepared() {
                if (gesture) return;
                discardPrepared();
                schedulePreparation();
            }

            // Called before show() clears the outgoing travel lists.
            context.session.kostentrackerRememberView = nextId => {
                const view = activeView();
                if (gesture && !gesture.navigating) cleanup();
                if (view && view.id !== nextId) {
                    const prepared = gesture?.navigating && gesture.view === view;
                    cache.set(view.id, {node:prepared ? gesture.sourceSnapshot : snapshot(view),scroll:prepared ? gesture.sourceScroll : window.scrollY});
                }
            };

            function destination(button) {
                const action = (button.getAttribute('onclick') || '').trim();
                const targets = {'goHome()':'home','openUebersicht()':'uebersichtView','openSettings()':'settingsView','backToReisen()':'reisen'};
                if (action === 'closeAusgabenArchiv()') return context.session.state.ausgabenArchivTyp === 'freizeit' ? 'freizeitView' : 'haushaltView';
                const target = targets[action.replace(/;$/, '')];
                return target && dependencies.isTravelMode?.() ? dependencies.travelModeRoute(target) : target;
            }

            function layer(node, scroll, front, includeHomeNav = false) {
                const el = document.createElement('div');
                el.className = 'edge-back-layer' + (front ? ' edge-back-front' : '');
                const content = document.createElement('div');
                content.className = 'edge-page-content ' + (document.body.className || '');
                content.classList.toggle('category-nav-visible',navPages.has(node.id) && !['home','uebersichtView','statistikView'].includes(node.id));
                content.style.top = -scroll + 'px';
                content.appendChild(node);
                el.appendChild(content);
                if (includeHomeNav && !front && node.id === 'home') {
                    const nav = document.getElementById('categoryBottomNav');
                    if (nav) {
                        const navCopy = nav.cloneNode(true);
                        navCopy.classList.remove('hidden');
                        navCopy.classList.add('edge-home-nav');
                        navCopy.style.position = 'absolute';
                        navCopy.style.zIndex = '2';
                        navCopy.querySelectorAll('[data-main-tab]').forEach(button => {
                            const active = button.dataset.mainTab === 'home';
                            button.classList.toggle('active',active);
                            if (active) button.setAttribute('aria-current','page');
                            else button.removeAttribute('aria-current');
                        });
                        el.appendChild(navCopy);
                    }
                }
                if (!front) {
                    const shade = document.createElement('div');
                    shade.className = 'edge-back-shade';
                    el.appendChild(shade);
                }
                shadow.appendChild(el);
                return el;
            }

            function paint() {
                frame = 0;
                if (!gesture?.dragging || gesture.settling) return;
                const progress = gesture.distance / gesture.width;
                gesture.front.style.transform = `translate3d(${gesture.distance}px,0,0)`;
                gesture.back.style.transform = `translate3d(${-gesture.width * .22 * (1-progress)}px,0,0)`;
                gesture.shade.style.opacity = String(.22 * (1-progress));
            }

            function settle(commit) {
                const g = gesture;
                if (!g?.dragging || g.settling) { cleanup(); return; }
                cancelAnimationFrame(frame);
                paint();
                g.settling = true;
                const remaining = Math.abs((commit ? g.width : 0) - g.distance);
                const recent = performance.now() - g.lastTime < 90;
                const releaseVelocity = recent ? Math.max(0, commit ? g.velocity : -g.velocity) : 0;
                // Both pages and the shade share the exact same curve.
                const {duration, easing} = releaseMotion(remaining, g.width, releaseVelocity);
                // Resolve the current finger position before starting the release animation.
                g.front.getBoundingClientRect();
                g.front.style.transition = `transform ${duration}ms ${easing}`;
                g.back.style.transition = g.front.style.transition;
                g.shade.style.transition = `opacity ${duration}ms ${easing}`;
                g.front.style.transform = `translate3d(${commit ? g.width : 0}px,0,0)`;
                g.back.style.transform = `translate3d(${commit ? 0 : -g.width*.22}px,0,0)`;
                g.shade.style.opacity = commit ? '0' : '.22';
                suppressClickUntil = performance.now() + duration + 180;
                const complete = () => {
                    if (gesture !== g || g.completed) return;
                    g.completed = true;
                    clearTimeout(cleanupTimer);
                    if (commit && !g.navigating) {
                        navigate();
                        // Keep the destination preview over the live view until one
                        // rendered frame has passed. Avoid a flash at the handoff.
                        handoffFrame = requestAnimationFrame(() => {
                            handoffFrame = requestAnimationFrame(() => {
                                if (gesture === g) cleanup();
                            });
                        });
                    } else cleanup();
                };
                const navigate = () => {
                    if (gesture !== g || g.navigating) return;
                    g.navigating = true;
                    // Render only once the slide is finished: DOM work must not interrupt it.
                    const preparedTarget = !g.destinationChanged && ((settingsPage(g.view) && ['home','settingsView'].includes(g.targetId)) || (!settingsPage(g.view) && g.targetId === 'uebersichtView'));
                    context.session.backSwipePreparedView = preparedTarget ? g.targetId : '';
                    try { g.button.click(); }
                    finally { context.session.backSwipePreparedView = ''; }
                    if (activeView()?.id === g.targetId) window.scrollTo(0, cache.get(g.targetId)?.scroll || 0);
                };
                g.front.addEventListener('transitionend', event => {
                    if (event.target === g.front && event.propertyName === 'transform') complete();
                });
                // The cached destination stays visible until the real view is ready.
                cleanupTimer = setTimeout(complete, duration + 70);
            }

            document.addEventListener('touchstart', event => {
                if (gesture?.settling) { event.stopImmediatePropagation(); return; }
                cleanup();
                if (event.touches.length !== 1) return;
                const touch = event.touches[0];
                if (touch.clientX > 24 || touch.clientX < 0) return;
                if (document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')) return;
                if (event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
                if (document.querySelector('dialog[open]')) return;
                if ([...document.querySelectorAll('.sheet-backdrop')].some(el => !el.classList.contains('hidden'))) return;
                if (document.querySelector('.swipe-selection-mode')) return;
                const view = activeView();
                const button = view?.querySelector('.back-btn');
                if (!button || travelTabs.has(view.id)) return;
                const targetId = destination(button);
                const target = document.getElementById(targetId);
                if (!target) return;
                cancelPreparation();
                if (warmed && (warmed.view !== view || warmed.targetId !== targetId || warmed.width !== window.innerWidth || warmed.preparedDay !== new Date().toDateString())) discardPrepared();
                const prepared = warmed;
                warmed = null;
                gesture = {view,button,targetId,target,startX:touch.clientX,startY:touch.clientY,lastX:touch.clientX,lastTime:performance.now(),velocity:0,distance:0,width:window.innerWidth,dragging:false,settling:false};
                if (prepared) {
                    Object.assign(gesture,prepared);
                    // Scrolling does not require copying the page again.
                    gesture.front.querySelector('.edge-page-content').style.top = -window.scrollY + 'px';
                } else {
                    // Fallback for an immediate swipe before the idle preparation ran.
                    syncPreviewTheme();
                    const cached = cache.get(targetId);
                    gesture.back = layer(targetSnapshot(view,target,cached), cached?.scroll || 0, false, settingsPage(view) && target.id === 'home');
                    gesture.sourceSnapshot = snapshot(view);
                    gesture.front = layer(gesture.sourceSnapshot,window.scrollY,true);
                    gesture.shade = gesture.back.querySelector('.edge-back-shade');
                    gesture.front.style.transform = 'translate3d(0,0,0)';
                    gesture.back.style.transform = `translate3d(${-gesture.width*.22}px,0,0)`;
                    gesture.shade.style.opacity = '.22';
                }
                observer.takeRecords?.();
                retainNavigation(gesture);
                gesture.sourceScroll = window.scrollY;
                overlay.style.display = 'block';
                overlay.style.visibility = 'visible';
                overlay.style.opacity = '1';
                // Reserve only the edge strip; entry swipes elsewhere are untouched.
                event.stopImmediatePropagation();
            }, {capture:true,passive:true});

            document.addEventListener('touchmove', event => {
                const g = gesture;
                if (!g || g.settling) return;
                if (event.touches.length !== 1) { settle(false); return; }
                const touch = event.touches[0];
                const dx = touch.clientX - g.startX;
                const dy = touch.clientY - g.startY;
                if (!g.dragging) {
                    if (Math.max(Math.abs(dx),Math.abs(dy)) < 5) return;
                    if (dx <= 0 || Math.abs(dy) >= dx * .8 || !event.cancelable) { cleanup(); return; }
                    g.dragging = true;
                    overlay.style.display = 'block';
                    // Follow from here without a first-frame jump of the slop distance.
                    g.startX = touch.clientX;
                }
                event.preventDefault();
                event.stopImmediatePropagation();
                const now = performance.now();
                const dt = Math.max(1, now - g.lastTime);
                const sampleVelocity = (touch.clientX - g.lastX) / dt;
                // Time-based filtering behaves consistently at 60 and 120 Hz.
                const weight = 1 - Math.exp(-dt / 24);
                g.velocity += (sampleVelocity - g.velocity) * weight;
                g.lastX = touch.clientX;
                g.lastTime = now;
                g.distance = Math.min(g.width,Math.max(0,touch.clientX-g.startX));
                if (!frame) frame = requestAnimationFrame(paint);
            }, {capture:true,passive:false});

            document.addEventListener('touchend', event => {
                const g = gesture;
                if (!g || g.settling) return;
                if (!g.dragging) { cleanup(); return; }
                event.preventDefault();
                event.stopImmediatePropagation();
                const touch = event.changedTouches?.[0];
                if (touch) g.distance = Math.min(g.width,Math.max(0,touch.clientX-g.startX));
                const quick = performance.now()-g.lastTime < 90 && g.velocity > .5;
                const flickBack = performance.now()-g.lastTime < 90 && g.velocity < -.3;
                settle((g.distance >= g.width*.32 && !flickBack) || (g.distance >= 50 && quick));
            }, {capture:true,passive:false});
            document.addEventListener('touchcancel', () => { if (gesture && !gesture.settling) settle(false); }, {capture:true,passive:true});
            document.addEventListener('click', event => {
                if (event.isTrusted && performance.now() < suppressClickUntil) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }
            }, true);
            const observer = new MutationObserver(mutations => {
                const view = activeView();
                if (gesture && mutations.some(m => gesture.target?.contains(m.target))) gesture.destinationChanged = true;
                if (mutations.some(m => m.target === document.documentElement || view?.contains(m.target) || warmed?.target?.contains(m.target))) invalidatePrepared();
            });
            observer.observe(document.body, {subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','value','checked','selected']});
            observer.observe(document.documentElement, {attributes:true,attributeFilter:['data-theme','style']});
            document.addEventListener('kostentracker:travelModeChanged',() => {
                cache.clear(); discardPrepared(); cleanup(); schedulePreparation();
            });
            document.addEventListener('input',invalidatePrepared,true);
            document.addEventListener('change',invalidatePrepared,true);
            document.addEventListener('focusout',schedulePreparation,true);
            window.addEventListener('resize',() => { discardPrepared(); cleanup(); });
            window.addEventListener('pagehide',() => { discardPrepared(); cleanup(); cancelPreparation(); });
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) { discardPrepared(); cleanup(); }
                else schedulePreparation();
            });
            schedulePreparation();
        })();
    
return {  };
});
