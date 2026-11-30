Kostentracker.module({
  "id": "js/ui/zurueckwischen.js",
  "dependencies": ["isTravelMode", "travelModeRoute", "prepareBackSwipeTarget"],
  "session": [
    "kostentrackerRememberView",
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
            const settingsIds = new Set(viewIds.filter(id => id.startsWith('settings') || id === 'serverSettingsView'));
            const settingsPointers = typeof window.PointerEvent === 'function';
            const mainPages = new Set(['home','uebersichtView','statistikView','reisen','travelOverviewView']);
            const navPages = new Set(['home','uebersichtView','statistikView','reisen','travelOverviewView','land','haushaltView','freizeitView','ausgabenArchivView','globalArchivView','geplanteAusgabenView','sparenInvestierenView','einnahmenView','kostenView','versicherungenView']);
            const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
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
            style.textContent = (sheetRules.length ? sheetRules.join('\n') : [...document.querySelectorAll('style')].map(el => el.textContent).join('\n')).replace(/:root((?:\[[^\]]+\]|:(?:is|not)\([^)]*\))+)/g, ':host($1)')
                .replace(/:root/g, ':host').replace(/\bbody\b/g, '.edge-page-content').replace(/\bhtml\b/g, '.edge-page-content') + `
                :host, :host * { pointer-events:none !important; }
                :host { font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text",sans-serif; }
                .edge-back-layer { position:absolute; inset:0; overflow:hidden; background:var(--bg); background-image:var(--style-canvas,none); background-size:100% 100%; will-change:transform; contain:paint; }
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
                if (gesture?.captureTarget && gesture.pointerId != null) {
                    try { gesture.captureTarget.releasePointerCapture(gesture.pointerId); } catch (_) {}
                }
                if (gesture?.front) gesture.front.remove();
                if (gesture?.back) gesture.back.remove();
                overlay.style.visibility = 'hidden';
                overlay.style.opacity = '0';
                overlay.style.display = 'none';
                if (gesture?.nav) gesture.nav.style.zIndex = gesture.navZIndex;
                overlay.style.bottom = '';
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
        overlay.dataset.designStyle = document.documentElement.dataset.designStyle || "klassisch";
                // Remove variables from the previous style, including when returning to Klassisch.
        for (let i = overlay.style.length - 1; i >= 0; i--) {
            const key = overlay.style[i];
            if (key.startsWith('--')) overlay.style.removeProperty(key);
        }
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
                if (!target || mainPages.has(view.id)) return;
                syncPreviewTheme();
                const cached = cache.get(targetId);
                const refreshed = dependencies.prepareBackSwipeTarget?.(targetId);
                const back = layer(!refreshed && cached ? cached.node.cloneNode(true) : snapshot(target), cached?.scroll || 0, false);
                const sourceSnapshot = snapshot(view);
                const front = layer(sourceSnapshot, window.scrollY, true);
                warmed = {view,button,targetId,target,back,front,sourceSnapshot,width:window.innerWidth,shade:back.querySelector('.edge-back-shade')};
                front.style.transform = 'translate3d(0,0,0)';
                back.style.transform = `translate3d(${-window.innerWidth*.22}px,0,0)`;
                warmed.shade.style.opacity = '.22';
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

            function layer(node, scroll, front) {
                const el = document.createElement('div');
                el.className = 'edge-back-layer' + (front ? ' edge-back-front' : '');
                const content = document.createElement('div');
                content.className = 'edge-page-content ' + (document.body.className || '');
                content.classList.toggle('category-nav-visible',navPages.has(node.id) && !['home','uebersichtView','statistikView'].includes(node.id));
                content.style.top = -scroll + 'px';
                content.appendChild(node);
                el.appendChild(content);
                const navigation = document.getElementById('categoryBottomNav');
                if (navigation && navPages.has(node.id)) {
                    const navCopy = navigation.cloneNode(true);
                    navCopy.classList.remove('hidden');
                    navCopy.classList.add('edge-preview-nav');
                    navCopy.style.position = 'absolute';
                    navCopy.style.zIndex = '2';
                    const tab = {home:'home',uebersichtView:'overview',statistikView:'statistics',reisen:'reisen',travelOverviewView:'reisen',land:'reisen'}[node.id] || 'overview';
                    navCopy.querySelectorAll('[data-main-tab]').forEach(button => {
                        button.classList.toggle('active',button.dataset.mainTab === tab);
                        if (button.dataset.mainTab === tab) button.setAttribute('aria-current','page');
                        else button.removeAttribute('aria-current');
                    });
                    el.appendChild(navCopy);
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
                const duration = reducedMotion?.matches ? 0 : Math.round(Math.max(260, Math.min(440,
                    280 + 150 * remaining / g.width - Math.min(90, releaseVelocity * 55))));
                // Match the initial animation slope to the release instead of restarting
                // with a fixed easing speed. Both pages share the exact same curve.
                const slope = remaining > 1 ? Math.min(3, releaseVelocity * duration / remaining) : 0;
                const easing = `cubic-bezier(.25,${(slope * .25).toFixed(3)},.25,1)`;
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
                    g.button.click();
                    if (activeView()?.id === g.targetId) window.scrollTo(0, cache.get(g.targetId)?.scroll || 0);
                };
                g.front.addEventListener('transitionend', event => {
                    if (event.target === g.front && event.propertyName === 'transform') complete();
                });
                // The cached destination stays visible until the real view is ready.
                cleanupTimer = setTimeout(complete, duration + 70);
            }

            function beginBackGesture(event) {
                if (gesture?.settling) { event.stopImmediatePropagation(); return; }
                cleanup();
                if (event.touches.length !== 1) return;
                const touch = event.touches[0];
                const view = activeView();
                const settingsPage = settingsIds.has(view?.id);
                const edgeStart = touch.clientX >= 0 && touch.clientX <= 24;
                if (touch.clientX < 0 || (!edgeStart && !settingsPage)) return;
                if (!settingsPage && document.activeElement?.matches('input,textarea,select,[contenteditable="true"]')) return;
                if (event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
                if (document.querySelector('dialog[open]')) return;
                if ([...document.querySelectorAll('.sheet-backdrop')].some(el => !el.classList.contains('hidden'))) return;
                if (document.querySelector('.swipe-selection-mode')) return;
                const button = view?.querySelector('.back-btn');
                if (!button || mainPages.has(view.id)) return;
                const targetId = destination(button);
                const target = document.getElementById(targetId);
                if (!target) return;
                cancelPreparation();
                if (warmed && (warmed.view !== view || warmed.targetId !== targetId || warmed.width !== window.innerWidth)) discardPrepared();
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
                    const refreshed = dependencies.prepareBackSwipeTarget?.(targetId);
                    gesture.back = layer(!refreshed && cached ? cached.node.cloneNode(true) : snapshot(target), cached?.scroll || 0, false);
                    gesture.sourceSnapshot = snapshot(view);
                    gesture.front = layer(gesture.sourceSnapshot,window.scrollY,true);
                    gesture.shade = gesture.back.querySelector('.edge-back-shade');
                    gesture.front.style.transform = 'translate3d(0,0,0)';
                    gesture.back.style.transform = `translate3d(${-gesture.width*.22}px,0,0)`;
                    gesture.shade.style.opacity = '.22';
                }
                const navigation = document.getElementById('categoryBottomNav');
                if (navigation && !navigation.classList.contains('hidden') && navPages.has(targetId)) {
                    // Keep the same live bar above both previews when both pages use it.
                    gesture.nav = navigation;
                    gesture.navZIndex = navigation.style.zIndex;
                    navigation.style.zIndex = '10001';
                    overlay.style.bottom = Math.max(0,window.innerHeight-navigation.getBoundingClientRect().top)+'px';
                    gesture.front.querySelector('.edge-preview-nav')?.remove();
                    gesture.back.querySelector('.edge-preview-nav')?.remove();
                }
                gesture.sourceScroll = window.scrollY;
                overlay.style.display = 'block';
                overlay.style.visibility = 'hidden';
                overlay.style.opacity = '0';
                // On settings pages reserve an explicit edge gesture before WebKit
                // claims it for browser history. Interior touches can still scroll/tap.
                if (settingsPage && edgeStart && event.cancelable) event.preventDefault();
                if (edgeStart) event.stopImmediatePropagation();
            }

            function moveBackGesture(event) {
                const g = gesture;
                if (!g || g.settling) return;
                if (event.touches.length !== 1) { settle(false); return; }
                const touch = event.touches[0];
                const dx = touch.clientX - g.startX;
                const dy = touch.clientY - g.startY;
                if (!g.dragging) {
                    if (Math.max(Math.abs(dx),Math.abs(dy)) < 5) return;
                    if (dx <= 0 || Math.abs(dy) >= dx * .8 || (!event.cancelable && g.pointerId == null)) { cleanup(); return; }
                    g.dragging = true;
                    if (g.pointerId != null && !g.captureTarget) {
                        try { g.view.setPointerCapture(g.pointerId); g.captureTarget = g.view; } catch (_) {}
                    }
                    overlay.style.display = 'block';
                    overlay.style.visibility = 'visible';
                    overlay.style.opacity = '1';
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
                g.distance = Math.min(g.width,Math.max(0,dx));
                if (!frame) frame = requestAnimationFrame(paint);
            }

            function endBackGesture(event) {
                const g = gesture;
                if (!g || g.settling) return;
                if (!g.dragging) { cleanup(); return; }
                event.preventDefault();
                event.stopImmediatePropagation();
                const touch = event.changedTouches?.[0];
                if (touch) g.distance = Math.min(g.width,Math.max(0,touch.clientX-g.startX));
                const quick = performance.now()-g.lastTime < 90 && g.velocity > .5;
                settle(g.distance >= g.width*.32 || (g.distance >= 50 && quick));
            }

            // Pointer Events plus touch-action reserve horizontal movement on settings
            // before WebKit starts panning. The touch path remains the fallback.
            function pointerTouch(event) {
                const touch = {clientX:event.clientX,clientY:event.clientY};
                return {
                    touches:[touch],changedTouches:[touch],target:event.target,cancelable:event.cancelable,
                    preventDefault(){if(event.cancelable)event.preventDefault();},
                    stopImmediatePropagation(){event.stopImmediatePropagation();}
                };
            }
            if (settingsPointers) {
                document.addEventListener('pointerdown', event => {
                    if (event.pointerType === 'mouse' || event.isPrimary === false || !settingsIds.has(activeView()?.id)) return;
                    beginBackGesture(pointerTouch(event));
                    if (gesture && !gesture.settling) gesture.pointerId = event.pointerId;
                }, {capture:true,passive:false});
                document.addEventListener('pointermove', event => {
                    if (gesture?.pointerId === event.pointerId) moveBackGesture(pointerTouch(event));
                }, {capture:true,passive:false});
                document.addEventListener('pointerup', event => {
                    if (gesture?.pointerId === event.pointerId) endBackGesture(pointerTouch(event));
                }, {capture:true,passive:false});
                document.addEventListener('pointercancel', event => {
                    if (gesture?.pointerId === event.pointerId && !gesture.settling) settle(false);
                }, {capture:true,passive:true});
            }
            document.addEventListener('touchstart', event => {
                if (settingsPointers && settingsIds.has(activeView()?.id)) {
                    if (event.touches.length > 1) { if (gesture && !gesture.settling) settle(false); return; }
                    if (gesture?.pointerId != null && event.touches[0]?.clientX <= 24 && event.cancelable) event.preventDefault();
                    return;
                }
                beginBackGesture(event);
            }, {capture:true,passive:false});
            document.addEventListener('touchmove', event => {
                if (gesture?.pointerId == null) moveBackGesture(event);
            }, {capture:true,passive:false});
            document.addEventListener('touchend', event => {
                if (gesture?.pointerId == null) endBackGesture(event);
            }, {capture:true,passive:false});
            document.addEventListener('touchcancel', () => {
                if (gesture && gesture.pointerId == null && !gesture.settling) settle(false);
            }, {capture:true,passive:true});
            document.addEventListener('click', event => {
                if (event.isTrusted && performance.now() < suppressClickUntil) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }
            }, true);
            const observer = new MutationObserver(mutations => {
                const view = activeView();
                if (mutations.some(m => m.target === document.documentElement || view?.contains(m.target))) invalidatePrepared();
            });
            observer.observe(document.body, {subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','value','checked','selected']});
            observer.observe(document.documentElement, {attributes:true,attributeFilter:['data-theme','data-design-style','style']});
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
