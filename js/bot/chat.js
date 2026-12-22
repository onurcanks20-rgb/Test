Kostentracker.module({
    id: "js/bot/chat.js",
    dependencies: [],
    session: [],
    read: ["*"],          // der Bot liest alle Bereiche, er schreibt nichts
    write: [],
    replace: false
}, (context) => {
    "use strict";
    // Budget-Bot als Chatfenster. Der Bot selbst ist Python (woche06-projekt/bot.py usw.),
    // gepackt mit bot_app_bauen.py nach js/bot/bot-python.json und im Browser ausgeführt (Pyodide).
    // Python wird erst beim ersten Öffnen geladen, damit der App-Start nicht langsamer wird.

    const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
    const BOT_CODE = "./js/bot/bot-python.json?v=" + document.querySelector('meta[name="app-version"]').content;
    const SPEICHER = "kostenApp_test_bot";      // nur dieses Gerät, nicht im Backup
    const PLAETZE = ["oben", "schwebend", "aus"];
    const VORSCHLAEGE = ["Hilfe", "Ausgaben diesen Monat", "Größte Ausgabe diesen Monat", "Details"];
    const HALTEN_MS = 450;                      // so lange halten, bis der Knopf verschiebbar ist
    const RAND = 12;                            // Abstand zum Bildschirmrand in px

    // ── Einstellung: {platz, seite, y} ──
    function einstellung() {
        let gespeichert = {};
        try { gespeichert = JSON.parse(localStorage.getItem(SPEICHER)) || {}; } catch (_) { /* Standard nehmen */ }
        return {
            platz: PLAETZE.includes(gespeichert.platz) ? gespeichert.platz : "oben",
            seite: gespeichert.seite === "links" ? "links" : "rechts",
            y: Number.isFinite(gespeichert.y) ? gespeichert.y : null
        };
    }
    function speichereEinstellung(neu) {
        try { localStorage.setItem(SPEICHER, JSON.stringify({...einstellung(), ...neu})); } catch (_) { /* dann nur bis zum Neustart */ }
    }

    // ── Knöpfe ──
    function knopf(klasse) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = klasse;
        b.textContent = "💬";
        b.setAttribute("aria-label", "Budget-Bot öffnen");
        return b;
    }

    const obenKnopf = knopf("icon-btn bot-oben-knopf");
    // oben als Linien-Symbol wie das Einstellungs-Symbol daneben
    obenKnopf.innerHTML = `<svg class="alltag-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M4 5h16v11H9l-5 4V5Z" /><path d="M8 10h.01M12 10h.01M16 10h.01" /></svg>`;
    obenKnopf.addEventListener("click", chatOeffnen);
    const einstellungsKnopf = document.querySelector("#home .topbar .icon-btn");
    einstellungsKnopf?.before(obenKnopf);

    const schwebeKnopf = knopf("bot-schwebe-knopf");
    document.body.append(schwebeKnopf);

    function knoepfeAnzeigen() {
        const e = einstellung();
        obenKnopf.hidden = e.platz !== "oben" || !einstellungsKnopf;
        schwebeKnopf.hidden = e.platz !== "schwebend";
        if (e.platz === "schwebend") schwebeKnopfPlatzieren(e.seite, e.y);
        const unterzeile = document.getElementById("settingsBotMenuSub");
        if (unterzeile) unterzeile.textContent = {oben: "Oben neben den Einstellungen", schwebend: "Schwebend, verschiebbar", aus: "Aus"}[e.platz];
    }

    // ── Schwebender Knopf: tippen = Chat, halten + ziehen = verschieben ──
    function grenzen() {
        const groesse = schwebeKnopf.offsetHeight || 56;
        const leiste = document.getElementById("categoryBottomNav");
        const leisteOben = leiste?.getClientRects().length ? leiste.getBoundingClientRect().top : window.innerHeight;   // fixed: offsetParent ist immer null
        return {oben: RAND + 40, unten: Math.max(RAND + 40, leisteOben - groesse - RAND), groesse};
    }
    function schwebeKnopfPlatzieren(seite, y) {
        const g = grenzen();
        const ziel = y === null ? g.unten : Math.min(Math.max(y, g.oben), g.unten);
        schwebeKnopf.style.top = ziel + "px";
        schwebeKnopf.style.left = seite === "links" ? RAND + "px" : (window.innerWidth - g.groesse - RAND) + "px";
    }

    let druck = null;   // {id, startX, startY, timer, ziehen, dx, dy}
    schwebeKnopf.addEventListener("pointerdown", ereignis => {
        ereignis.stopPropagation();   // App-Wischgesten nicht auslösen
        const r = schwebeKnopf.getBoundingClientRect();
        druck = {id: ereignis.pointerId, startX: ereignis.clientX, startY: ereignis.clientY,
                 dx: ereignis.clientX - r.left, dy: ereignis.clientY - r.top, ziehen: false};
        druck.timer = setTimeout(() => {
            if (!druck) return;
            druck.ziehen = true;
            schwebeKnopf.classList.add("zieht");
            navigator.vibrate?.(15);
        }, HALTEN_MS);
        schwebeKnopf.setPointerCapture(ereignis.pointerId);
    });
    schwebeKnopf.addEventListener("pointermove", ereignis => {
        if (!druck || ereignis.pointerId !== druck.id) return;
        if (!druck.ziehen) {
            // Finger bewegt sich vor Ablauf der Haltezeit: kein Tippen, kein Verschieben
            if (Math.hypot(ereignis.clientX - druck.startX, ereignis.clientY - druck.startY) > 10) {
                clearTimeout(druck.timer);
                druck.abgebrochen = true;
            }
            return;
        }
        schwebeKnopf.style.left = (ereignis.clientX - druck.dx) + "px";
        schwebeKnopf.style.top = (ereignis.clientY - druck.dy) + "px";
    });
    function druckEnde(ereignis, abbruch) {
        if (!druck || ereignis.pointerId !== druck.id) return;
        clearTimeout(druck.timer);
        const war = druck;
        druck = null;
        schwebeKnopf.classList.remove("zieht");
        if (war.ziehen) {
            const r = schwebeKnopf.getBoundingClientRect();
            const seite = r.left + r.width / 2 < window.innerWidth / 2 ? "links" : "rechts";
            schwebeKnopfPlatzieren(seite, r.top);     // rastet am Rand ein
            speichereEinstellung({seite, y: parseFloat(schwebeKnopf.style.top)});
        } else if (!abbruch && !war.abgebrochen) {
            chatOeffnen();
        }
    }
    schwebeKnopf.addEventListener("pointerup", e => druckEnde(e, false));
    schwebeKnopf.addEventListener("pointercancel", e => druckEnde(e, true));
    schwebeKnopf.addEventListener("contextmenu", e => e.preventDefault());   // kein Menü beim Halten
    window.addEventListener("resize", () => { if (einstellung().platz === "schwebend") knoepfeAnzeigen(); });

    // ── Chatfenster ──
    const chat = document.createElement("dialog");
    chat.className = "bot-chat";
    chat.setAttribute("aria-label", "Budget-Bot");
    chat.innerHTML = `<div class="bot-chat-griff"></div>
        <div class="bot-chat-kopf"><b>💬 Budget-Bot</b><button type="button" class="bot-chat-zu" aria-label="Chat schließen">✕</button></div>
        <div class="bot-chat-verlauf" aria-live="polite"></div>
        <div class="bot-chat-vorschlaege"></div>
        <form class="bot-chat-eingabe"><input type="text" placeholder="Frage eingeben…" aria-label="Frage an den Bot" enterkeyhint="send" autocomplete="off">
        <button type="submit" aria-label="Senden">➤</button></form>`;
    document.body.append(chat);
    const verlauf = chat.querySelector(".bot-chat-verlauf");
    const feld = chat.querySelector("input");
    const sendeKnopf = chat.querySelector('button[type="submit"]');
    for (const text of VORSCHLAEGE) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.textContent = text;
        chip.addEventListener("click", () => frageStellen(text));
        chat.querySelector(".bot-chat-vorschlaege").append(chip);
    }
    chat.querySelector(".bot-chat-zu").addEventListener("click", () => chat.close());
    chat.addEventListener("click", e => { if (e.target === chat) chat.close(); });   // Tipp auf den dunklen Rand
    chat.addEventListener("close", stillSein);
    chat.querySelector("form").addEventListener("submit", ereignis => {
        ereignis.preventDefault();
        frageStellen(feld.value);
    });

    function blase(art, text) {
        const div = document.createElement("div");
        div.className = "bot-blase " + art;
        div.textContent = text;
        if (art === "bot" && "speechSynthesis" in window) div.append(vorleseKnopf(text));
        verlauf.append(div);
        verlauf.scrollTop = verlauf.scrollHeight;
        return div;
    }

    function eingabeBereit(bereit) {
        feld.disabled = sendeKnopf.disabled = !bereit;
        for (const chip of chat.querySelectorAll(".bot-chat-vorschlaege button")) chip.disabled = !bereit;
    }

    // ── Python laden (nur einmal) ──
    let python = null, laedt = null;
    function pythonLaden() {
        laedt ??= (async () => {
            const start = performance.now();
            await new Promise((fertig, fehler) => {
                const skript = document.createElement("script");
                skript.src = PYODIDE + "pyodide.js";
                skript.onload = fertig;
                skript.onerror = () => fehler(new Error("keine Verbindung"));
                document.head.append(skript);
            });
            const [py, code] = await Promise.all([
                loadPyodide({indexURL: PYODIDE}),
                fetch(BOT_CODE).then(antwort => {
                    if (!antwort.ok) throw new Error("bot-python.json fehlt");
                    return antwort.json();
                })
            ]);
            await py.loadPackage("pandas");
            for (const [name, text] of Object.entries(code)) py.FS.writeFile(name, text);
            py.runPython("from handy import backup_einlesen, fragen");
            python = py;
            return (performance.now() - start) / 1000;
        })();
        laedt.catch(() => { laedt = null; });   // nächstes Öffnen versucht es neu
        return laedt;
    }

    function datenAnBot() {
        // gleiche Form wie ein Backup der App, damit der Bot nichts Neues lernen muss
        const daten = context.clone(context.repository.view);
        return python.globals.get("backup_einlesen")(JSON.stringify({daten}));
    }

    async function chatOeffnen() {
        if (!chat.open) chat.showModal();
        if (python) {
            const fehler = datenAnBot();     // jedes Öffnen holt die aktuellen Buchungen
            if (fehler) blase("bot", fehler);
            eingabeBereit(!fehler);
            return;
        }
        eingabeBereit(false);
        if (laedt) return;                   // lädt schon, Meldung steht bereits da
        const meldung = blase("bot", "Ich werde geladen … Beim ersten Mal dauert das einige Sekunden.");
        meldung.classList.add("hinweis");
        try {
            const sekunden = await pythonLaden();
            meldung.textContent = `Bereit (geladen in ${sekunden.toLocaleString("de-DE", {maximumFractionDigits: 1})} s). Frag mich etwas! „Hilfe“ zeigt, was ich kann.`;
            const fehler = datenAnBot();
            if (fehler) blase("bot", fehler);
            eingabeBereit(!fehler);
            if (!fehler) feld.focus();
        } catch (fehler) {
            meldung.textContent = `Laden fehlgeschlagen (${fehler.message}). Brauchst du Internet? Schließ den Chat und öffne ihn noch einmal.`;
        }
    }

    function frageStellen(text) {
        const frage = text.trim();
        if (!frage || !python) return;
        feld.value = "";
        blase("du", frage);
        const heute = new Date();
        const ergebnis = JSON.parse(python.globals.get("fragen")(frage, heute.getFullYear(), heute.getMonth() + 1, heute.getDate()));
        blase("bot", ergebnis.antwort);
        if (ergebnis.status === "FEHLER") console.warn("Bot-Fehler:", ergebnis.details);
    }

    // ── Vorlesen (wie im Handy-Bot) ──
    const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
    function zumSprechen(text) {
        return text
            .replace(/(-?)(\d{1,3}(?:\.\d{3})*),(\d{2}) €/g, (_, minus, euro, cent) =>
                `${minus && "minus "}${euro.replaceAll(".", "")} Euro${cent === "00" ? "" : " " + Number(cent)}`)
            .replaceAll("€", "Euro")
            .replace(/(\d{2})\.(\d{2})\.(\d{4})/g, (_, tag, monat, jahr) => `${Number(tag)}. ${MONATE[monat - 1]} ${jahr}`)
            .replace(/:?\n- /g, ". ")
            .replace(/\.?\n/g, ". ")
            .replace(/[„“]/g, "");
    }
    let sprichtKnopf = null;
    function stillSein() {
        if (!("speechSynthesis" in window)) return;
        speechSynthesis.cancel();
        if (sprichtKnopf) sprichtKnopf.textContent = "🔊";
        sprichtKnopf = null;
    }
    function vorleseKnopf(text) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "bot-vorlesen";
        b.textContent = "🔊";
        b.setAttribute("aria-label", "Antwort vorlesen");
        b.addEventListener("click", () => {
            const warAn = sprichtKnopf === b;
            stillSein();
            if (warAn) return;                 // zweites Antippen = Stopp
            const sprache = new SpeechSynthesisUtterance(zumSprechen(text));
            sprache.lang = "de-DE";
            const stimme = speechSynthesis.getVoices().find(v => v.lang.replace("_", "-").startsWith("de"));
            if (stimme) sprache.voice = stimme;
            sprache.onend = sprache.onerror = () => { if (sprichtKnopf === b) stillSein(); };
            sprichtKnopf = b;
            b.textContent = "⏹";
            speechSynthesis.speak(sprache);
        });
        return b;
    }

    // ── Einstellungen → Bot ──
    const auswahl = document.createElement("dialog");
    auswahl.className = "bot-einstellung";
    auswahl.setAttribute("aria-labelledby", "botEinstellungTitel");
    auswahl.innerHTML = `<h3 id="botEinstellungTitel">Budget-Bot</h3>
        <p>Wo soll der Bot-Knopf sein?</p>
        <label><input type="radio" name="botPlatz" value="oben"> Oben neben den Einstellungen</label>
        <label><input type="radio" name="botPlatz" value="schwebend"> Schwebend <small>(gedrückt halten zum Verschieben)</small></label>
        <label><input type="radio" name="botPlatz" value="aus"> Aus</label>
        <button type="button" class="zweite-wahl" data-aktion="zuruecksetzen">Position zurücksetzen</button>
        <button type="button" data-aktion="fertig">Fertig</button>`;
    document.body.append(auswahl);
    auswahl.addEventListener("change", ereignis => {
        if (ereignis.target.name !== "botPlatz") return;
        speichereEinstellung({platz: ereignis.target.value});
        knoepfeAnzeigen();
        auswahlAktualisieren();
    });
    auswahl.addEventListener("click", ereignis => {
        const aktion = ereignis.target.closest("button")?.dataset.aktion;
        if (aktion === "zuruecksetzen") { speichereEinstellung({seite: "rechts", y: null}); knoepfeAnzeigen(); }
        if (aktion === "fertig" || ereignis.target === auswahl) auswahl.close();
    });
    function auswahlAktualisieren() {
        const e = einstellung();
        for (const radio of auswahl.querySelectorAll('input[name="botPlatz"]')) radio.checked = radio.value === e.platz;
        auswahl.querySelector('[data-aktion="zuruecksetzen"]').hidden = e.platz !== "schwebend";
    }
    function openSettingsBot() {
        auswahlAktualisieren();
        auswahl.showModal();
    }

    knoepfeAnzeigen();
    document.addEventListener("kostentracker:boot-complete", knoepfeAnzeigen);   // erst dann ist die Leiste unten sichtbar

    return {openBotChat: chatOeffnen, openSettingsBot};
});
