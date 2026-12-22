/* Budget-Bot in JavaScript: Übersetzung des Python-Bots aus woche06-projekt
 * (tabelle_laden.py, zeitraeume.py, saldo.py, kategorien.py, prognose.py,
 *  bot_frage.py, bot_werkzeuge.py, bot_gedaechtnis.py, bot.py).
 *
 * Python bleibt die VORLAGE: Ändert sich dort etwas, hier genauso ändern und den
 * Vergleichstest laufen lassen (gleiche Fragen → gleiche Antworten, auf den Cent).
 * Die Funktionsnamen sind dieselben wie in Python, damit man beides nebeneinander lesen kann.
 *
 * Datum = ganze Zahl (Tage seit 1.1.1970), damit man wie in Python einfach rechnen kann:
 *     heute - 7  → vor einer Woche
 */
(function (global) {
    "use strict";

    // ═════════════════════ Python-Werkzeuge, die JavaScript nicht eingebaut hat ═════════════════════

    class DatumFehler extends Error {}          // wie ValueError bei date(2026, 2, 31)

    const MS_TAG = 86400000;
    const letzterTag = (j, m) => new Date(Date.UTC(j, m, 0)).getUTCDate();
    function datum(j, m, t) {                    // wie date(j, m, t): ungültig → Fehler
        if (!Number.isInteger(j) || !Number.isInteger(m) || !Number.isInteger(t)
            || j < 1 || j > 9999 || m < 1 || m > 12 || t < 1 || t > letzterTag(j, m)) {
            throw new DatumFehler(`ungültiges Datum ${t}.${m}.${j}`);
        }
        return Date.UTC(j, m - 1, t) / MS_TAG;
    }
    function teile(d) {                          // Datum → [jahr, monat, tag]
        const x = new Date(d * MS_TAG);
        return [x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()];
    }
    const wochentag = d => (new Date(d * MS_TAG).getUTCDay() + 6) % 7;    // Montag = 0 wie in Python
    function iso(text) {                         // wie saldo.iso: "2026-03-15..." → Datum
        const t = String(text).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!t) throw new DatumFehler("kein Datum: " + text);
        return datum(+t[1], +t[2], +t[3]);
    }
    const monatsAnfang = d => { const [j, m] = teile(d); return datum(j, m, 1); };
    const monatsende = (j, m) => datum(j, m, letzterTag(j, m));

    // dict.get(schluessel, standard): fehlt der Schlüssel → standard, steht null drin → null
    const hol = (objekt, schluessel, standard) =>
        objekt != null && Object.prototype.hasOwnProperty.call(objekt, schluessel) ? objekt[schluessel] : standard;
    const summe = zahlen => { let s = 0; for (const z of zahlen) s += z; return s; };
    const mittel = zahlen => zahlen.length ? summe(zahlen) / zahlen.length : NaN;
    const pyMax = (a, b) => (b > a ? b : a);    // wie max(): bei NaN bleibt der erste Wert
    const pyMin = (a, b) => (b < a ? b : a);
    const gross = text => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();   // str.capitalize()
    const vergleich = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    const nachSchluessel = (liste, schluessel, absteigend = false) =>              // sorted(key=…), stabil
        [...liste].sort((a, b) => (absteigend ? -1 : 1) * vergleich(schluessel(a), schluessel(b)));
    const istTeilmenge = (woerter, menge) => woerter.every(w => menge.has(w));
    const schnittmenge = (a, b) => new Set([...a].filter(x => b.has(x)));
    const ersetzeAlle = (text, alt, neu) => text.split(alt).join(neu);

    // Runden wie Python: Bei genau ,5 zur geraden Zahl (round(0.125, 2) → 0.12), sonst wie toFixed.
    function pyFixed(x, stellen) {
        const faktor = 10 ** stellen, t = x * faktor * 2;
        if (Number.isInteger(t) && t % 2 !== 0 && t / (faktor * 2) === x) {          // exakt auf der Mitte
            const unten = Math.floor(x * faktor);
            return ((unten % 2 === 0 ? unten : unten + 1) / faktor).toFixed(stellen);
        }
        return x.toFixed(stellen);
    }
    const pyRound = (x, stellen = 2) => (Number.isFinite(x) ? Number(pyFixed(x, stellen)) : x);
    function pyRoundInt(x) {
        const unten = Math.floor(x), rest = x - unten;
        return rest > 0.5 ? unten + 1 : rest < 0.5 ? unten : (unten % 2 === 0 ? unten : unten + 1);
    }
    // pandas .round(2) rechnet anders als Python: x * 100 → zur geraden Ganzzahl → / 100
    const npRound = x => (Number.isFinite(x) ? pyRoundInt(x * 100) / 100 : x);

    // ═════════════════════ tabelle_laden.py ═════════════════════

    const BEREICHE = ["Haushalt", "Freizeit"];
    const merker = new WeakMap();                // gleiche Daten → nicht jedes Mal neu rechnen
    function gemerkt(daten, name, rechnen) {
        if (!merker.has(daten)) merker.set(daten, new Map());
        const speicher = merker.get(daten);
        if (!speicher.has(name)) speicher.set(name, rechnen());
        return speicher.get(name);
    }

    function ausgaben_tabelle(daten) {
        return gemerkt(daten, "ausgaben", () => {
            const zeilen = [];
            for (const bereich of BEREICHE) {
                for (const schublade of Object.values(daten[bereich])) {
                    for (const eintrag of schublade) {
                        zeilen.push({datum: iso(eintrag.datum), bereich, kategorie: hol(eintrag, "kategorie", "Sonstiges"),
                                     text: hol(eintrag, "text", ""), betrag: eintrag.betrag});
                    }
                }
            }
            return nachSchluessel(zeilen, z => z.datum);
        });
    }
    const einzigartig = werte => [...new Set(werte)];

    // ═════════════════════ zeitraeume.py ═════════════════════

    function gehaltstag_im_monat(jahr, monat, tag) {
        let d = datum(jahr, monat, Math.min(tag, letzterTag(jahr, monat)));
        if (wochentag(d) === 5) d += 2;                    // Samstag
        else if (wochentag(d) === 6) d += 1;               // Sonntag
        return d;
    }

    function monate_von_bis(erster, letzter) {
        let [jahr, monat] = teile(erster);
        const [lj, lm] = teile(letzter);
        const ergebnis = [];
        while (jahr < lj || (jahr === lj && monat <= lm)) {
            ergebnis.push([jahr, monat]);
            monat += 1;
            if (monat === 13) { jahr += 1; monat = 1; }
        }
        return ergebnis;
    }

    function zeitraum_starts(daten, erstes_datum, letztes_datum) {
        const tag = Math.trunc(Number(daten.Einstellungen.gehaltstag));
        const vorher = monatsAnfang(erstes_datum) - 1;
        const bestaetigte = Object.keys(hol(daten.Einstellungen, "startgehaelter", {}) || {}).map(iso);
        const von = Math.min(vorher, ...bestaetigte), bis = Math.max(letztes_datum, ...bestaetigte);
        const normale = monate_von_bis(von, bis).map(([j, m]) => gehaltstag_im_monat(j, m, tag));
        for (const start of bestaetigte) {
            let naechster = 0;                             // der normale Tag, der am nächsten liegt
            for (let i = 1; i < normale.length; i++) {
                if (Math.abs(normale[i] - start) < Math.abs(normale[naechster] - start)) naechster = i;
            }
            normale.splice(naechster, 1);
        }
        const [lj, lm] = teile(letztes_datum);
        const ende = monatsende(lj, lm) + 3, anfang = monatsAnfang(vorher);
        return [...normale, ...bestaetigte].sort((a, b) => a - b).filter(s => anfang <= s && s <= ende);
    }

    function zeitraum_fuer(d, starts) {
        let passend = null;
        for (const start of starts) if (start <= d) passend = start;
        return passend;
    }

    // ═════════════════════ saldo.py ═════════════════════

    const INTERVALL_MONATE = {"monatlich": 1, "vierteljährlich": 3, "halbjährlich": 6, "jährlich": 12};

    function plus_monate(d, monate, tag) {
        const [j, m] = teile(d);
        const index = m - 1 + monate, jahre = Math.floor(index / 12);
        const jahr = j + jahre, monat = index - jahre * 12 + 1;
        return datum(jahr, monat, Math.min(tag, letzterTag(jahr, monat)));
    }

    function termine(start, schritt_monate, von, bis) {
        const tag = teile(start)[2];
        let d = start;
        while (d < von) d = plus_monate(d, schritt_monate, tag);
        const ergebnis = [];
        while (d <= bis) { ergebnis.push(d); d = plus_monate(d, schritt_monate, tag); }
        return ergebnis;
    }

    function betrag_am(eintrag, d) {
        let betrag = eintrag.betrag;
        for (const aenderung of nachSchluessel(hol(eintrag, "betragsAenderungen", null) || [], a => a.ab)) {
            if (iso(aenderung.ab) <= d) betrag = aenderung.betrag;
        }
        return betrag;
    }

    function laeuft_am(eintrag, d) {
        const ende = hol(eintrag, "wiederholungEnde", null);
        return !ende || d <= iso(ende);
    }

    function wiederkehrend(eintraege, monate, von, bis) {
        let s = 0;
        for (const e of eintraege) {
            for (const tag of termine(iso(e.datum), monate(e), von, bis)) if (laeuft_am(e, tag)) s += betrag_am(e, tag);
        }
        return s;
    }

    const fixkosten_summe = (daten, von, bis) => wiederkehrend(daten["Laufende Kosten"].fix, () => 1, von, bis);
    const versicherungen_summe = (daten, von, bis) =>
        wiederkehrend(daten.Versicherungen, v => hol(INTERVALL_MONATE, v.intervall, 1), von, bis);

    function sparen_summe(daten, start, bis, typ = null) {
        let s = 0;
        for (const sp of daten["Sparen & Investieren"]) {
            const stichtag = Math.max(iso(sp.datum), start);
            if (iso(sp.datum) <= bis && laeuft_am(sp, stichtag) && (typ === null || typ === sp.typ)) s += betrag_am(sp, stichtag);
        }
        return s;
    }

    function einmalige_zahlungen(daten) {
        const aus_schubladen = bereich => Object.values(daten[bereich]).flatMap(s => s.map(e => [iso(e.datum), e.betrag]));
        const reisen = Object.values(daten.Reisen).flatMap(land => Object.values(land).flatMap(l => l.map(e => [iso(e.datum), e.betrag])));
        return {
            haushalt: aus_schubladen("Haushalt"),
            freizeit: aus_schubladen("Freizeit"),
            reisen,
            einnahmen: daten.Einnahmen.filter(e => hol(e, "wiederholung", null) !== "monatlich").map(e => [iso(e.datum), e.betrag]),
        };
    }

    function gehalt_fuer(daten, start) {
        const gehaelter = hol(daten.Einstellungen, "startgehaelter", {}) || {};
        const passende = Object.keys(gehaelter).filter(d => iso(d) <= start).sort();
        return passende.length ? gehaelter[passende[passende.length - 1]] : null;
    }

    // Eine Zeile pro Gehaltszeitraum, gerundet wie pandas .round(2)
    function uebersicht(daten, heute) {
        return gemerkt(daten, "uebersicht " + heute, () => {
            const feste = einmalige_zahlungen(daten);
            const alle = Object.values(feste).flatMap(l => l.map(([d]) => d));
            if (!alle.length) throw new Error("keine Zahlungen");
            const starts = zeitraum_starts(daten, Math.min(...alle), heute);
            const monatliche = daten.Einnahmen.filter(e => hol(e, "wiederholung", null) === "monatlich");
            const zeilen = [];
            for (let i = 0; i < starts.length; i++) {
                const start = starts[i];
                if (start > heute) break;
                const ende = i + 1 < starts.length ? starts[i + 1] - 1 : heute;
                const bis = Math.min(ende, heute);
                const summe_in = l => { let s = 0; for (const [d, b] of l) if (start <= d && d <= bis) s += b; return s; };
                const z = {
                    start, ende, gehalt: gehalt_fuer(daten, start),
                    einnahmen: summe_in(feste.einnahmen) + wiederkehrend(monatliche, () => 1, start, bis),
                    haushalt: summe_in(feste.haushalt), freizeit: summe_in(feste.freizeit),
                    fixkosten: fixkosten_summe(daten, start, bis), versicherungen: versicherungen_summe(daten, start, bis),
                    reisen: summe_in(feste.reisen), sparen: sparen_summe(daten, start, bis),
                };
                z.ausgaben = 0 + z.haushalt + z.freizeit + z.fixkosten + z.versicherungen + z.reisen;
                if (z.gehalt !== null) {
                    z.verbleibend = z.gehalt + z.einnahmen - z.ausgaben - z.sparen;
                    z.verbleibend_alltag = z.verbleibend + z.reisen;
                } else {
                    z.gehalt = z.verbleibend = z.verbleibend_alltag = NaN;
                }
                for (const k of Object.keys(z)) if (k !== "start" && k !== "ende") z[k] = npRound(z[k]);
                zeilen.push(z);
            }
            if (!zeilen.length) throw new Error("kein Zeitraum bis heute");
            return zeilen;
        });
    }

    // Eine Zeile pro Reise; fehlende Werte = 0 wie fillna(0)
    function reisen_uebersicht(daten) {
        const zeilen = [];
        for (const [land, kategorien] of Object.entries(daten.Reisen)) {
            const meta = hol(daten.ReisenMeta, land, {}) || {};
            const budget = hol(meta, "budget", null);
            const z = {reise: land, von: hol(meta, "von", "") ?? 0, bis: hol(meta, "bis", "") ?? 0, kategorien: {}};
            for (const [k, eintraege] of Object.entries(kategorien)) if (eintraege.length) z.kategorien[k] = npRound(summe(eintraege.map(e => e.betrag)));
            const ausgegeben = summe(Object.values(kategorien).flatMap(l => l.map(e => e.betrag)));
            z.ausgegeben = npRound(ausgegeben);
            z.budget = budget === null ? 0 : npRound(budget);
            z.rest = budget === null ? 0 : npRound(budget - ausgegeben);
            zeilen.push(z);
        }
        return zeilen;
    }

    // ═════════════════════ kategorien.py ═════════════════════

    const SCHWELLE_PROZENT = 30, MAX_ZEITRAEUME = 12, MINDEST_EURO = 20;

    // {index: [Zeitraum-Starts], spalten: [Kategorien], werte: Map(start → {kategorie: summe})}
    function kategorien_pro_zeitraum(daten, heute) {
        return gemerkt(daten, "kategorien " + heute, () => {
            const ausgaben = ausgaben_tabelle(daten).filter(a => a.datum <= heute);
            const starts = zeitraum_starts(daten, Math.min(...ausgaben.map(a => a.datum)), heute);
            const spalten = einzigartig(ausgaben.map(a => a.kategorie)).sort();
            const roh = new Map();
            for (const a of ausgaben) {
                const z = zeitraum_fuer(a.datum, starts);
                if (z === null) continue;
                if (!roh.has(z)) roh.set(z, Object.fromEntries(spalten.map(k => [k, 0])));
                roh.get(z)[a.kategorie] += a.betrag;
            }
            const index = [...roh.keys()].sort((a, b) => a - b);
            const werte = new Map(index.map(z => [z, Object.fromEntries(spalten.map(k => [k, npRound(roh.get(z)[k])]))]));
            return {index, spalten, werte};
        });
    }

    function auffaelligkeiten(tabelle, start) {
        const frueher = tabelle.index.filter(z => z < start).slice(-MAX_ZEITRAEUME);
        if (!frueher.length) return [];
        const aktuell = tabelle.werte.get(start);
        const ergebnis = [];
        for (const k of tabelle.spalten) {
            const schnitt = mittel(frueher.map(z => tabelle.werte.get(z)[k]));
            const differenz = aktuell[k] - schnitt;
            if (schnitt === 0 || differenz < MINDEST_EURO) continue;
            const prozent = differenz / schnitt * 100;
            if (prozent >= SCHWELLE_PROZENT) {
                ergebnis.push({kategorie: k, aktuell: pyRound(aktuell[k]), schnitt: pyRound(schnitt), prozent: pyRoundInt(prozent)});
            }
        }
        return nachSchluessel(ergebnis, e => e.prozent, true);
    }

    // ═════════════════════ prognose.py ═════════════════════

    function kommende_starts(heute, daten, bis) {
        const starts = zeitraum_starts(daten, heute - 62, bis + 62);
        const laufend = Math.max(...starts.filter(s => s <= heute));
        return starts.filter(s => s >= laufend);
    }

    const WIEDERHOLUNG_MONATE = {"monatlich": 1, "jaehrlich": 12};

    function sichere_ausgaben(daten, von, bis) {
        let geplant = 0;
        for (const g of daten["Geplante Ausgaben"]) {
            if (g.bereich === "reisen" || hol(g, "budgetWirksam", null) === false) continue;
            const monate = hol(WIEDERHOLUNG_MONATE, hol(g, "wiederholung", null), null);
            const tage = monate ? termine(iso(g.datum), monate, von, bis) : [iso(g.datum)];
            let s = 0;
            for (const t of tage) if (von <= t && t <= bis && laeuft_am(g, t)) s += betrag_am(g, t);
            geplant += s;
        }
        return fixkosten_summe(daten, von, bis) + versicherungen_summe(daten, von, bis) + geplant;
    }

    const fertige_zeitraeume = tabelle => tabelle.slice(0, -1).slice(-MAX_ZEITRAEUME);

    function ausgaben_am_ende(daten, fertige, tage) {
        const ausgaben = ausgaben_tabelle(daten);
        return fertige.map(z => summe(ausgaben.filter(a => a.datum > z.ende - tage && a.datum <= z.ende).map(a => a.betrag)));
    }

    function spanne(sicherer_rest, frueher) {
        const kleinster = frueher.length ? Math.min(...frueher) : NaN, groesster = frueher.length ? Math.max(...frueher) : NaN;
        return {erwartet: pyRound(sicherer_rest - mittel(frueher)), hoch: pyRound(sicherer_rest - kleinster),
                niedrig: pyRound(sicherer_rest - groesster)};
    }

    function wirklich_gespart(daten, frei, start, bis) {
        const plan = sparen_summe(daten, start, bis, "sparen");
        return pyRound(plan - pyMax(0, -frei));
    }

    function prognose_laufend(daten, heute) {
        return gemerkt(daten, "laufend " + heute, () => {
            const tabelle = uebersicht(daten, heute);
            const [start, naechster] = kommende_starts(heute, daten, heute);
            const ende = naechster - 1;
            const stand = tabelle[tabelle.length - 1].verbleibend_alltag;
            const offen = sichere_ausgaben(daten, heute + 1, ende);
            const tage = ende - heute;
            const frueher = ausgaben_am_ende(daten, fertige_zeitraeume(tabelle), tage);
            const e = {start, ende, stand_heute: stand, noch_faellig: offen, resttage: tage, ...spanne(stand - offen, frueher)};
            e.gespart_heute = wirklich_gespart(daten, stand - offen, start, ende);
            for (const fall of ["erwartet", "niedrig", "hoch"]) e["gespart_" + fall] = wirklich_gespart(daten, e[fall], start, ende);
            return e;
        });
    }

    function prognose_naechster(daten, heute) {
        const fertige = fertige_zeitraeume(uebersicht(daten, heute));
        const [, start, danach] = kommende_starts(heute, daten, heute);
        const ende = danach - 1;
        const gehalt = gehalt_fuer(daten, start);
        if (gehalt === null) throw new Error("kein Gehalt eingetragen");
        const sparen = sparen_summe(daten, start, ende), sicher = sichere_ausgaben(daten, start, ende);
        return {start, ende, gehalt, sparen, sichere_ausgaben: sicher,
                ...spanne(gehalt - sparen - sicher, fertige.map(z => z.haushalt + z.freizeit))};
    }

    function sparziel_pruefen(daten, heute, betrag, bis) {
        const starts = kommende_starts(heute, daten, bis);
        const kommende = [];
        for (let i = 1; i + 1 < starts.length; i++) if (starts[i + 1] - 1 <= bis) kommende.push([starts[i], starts[i + 1] - 1]);
        const anzahl = kommende.length;
        if (anzahl === 0) return null;
        const noetig = betrag / anzahl;
        let s = 0;
        for (const [von, ende] of kommende) {
            const gehalt = gehalt_fuer(daten, von);
            if (gehalt === null) throw new Error("kein Gehalt eingetragen");
            s += gehalt - sparen_summe(daten, von, ende) - sichere_ausgaben(daten, von, ende);
        }
        const sicher = s / anzahl;
        const fertige = fertige_zeitraeume(uebersicht(daten, heute));
        const ohne = fertige.map(z => sicher - z.haushalt - z.freizeit);
        const mit = ohne.map((o, i) => o + fertige[i].einnahmen);
        return {zeitraeume: anzahl, noetig: pyRound(noetig), von: fertige.length,
                schnitt_ohne: pyRound(mittel(ohne)), geschafft_ohne: ohne.filter(o => o >= noetig).length,
                schnitt_mit: pyRound(mittel(mit)), geschafft_mit: mit.filter(m => m >= noetig).length};
    }

    // ═════════════════════ bot_frage.py ═════════════════════

    const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli",
                    "August", "September", "Oktober", "November", "Dezember"];
    const ZAHLWOERTER = {"zwei": 2, "drei": 3, "vier": 4, "fuenf": 5, "sechs": 6, "zwoelf": 12};
    const ZAHL = "(\\d+|" + Object.keys(ZAHLWOERTER).join("|") + ")";

    const GLEICHE_WOERTER = [
        [" auto", " kfz", " pkw", " wagen"],
        [" handy", " mobilfunk", " telefon"],
        [" internet", " wlan", " dsl"],
        [" miete", " wohnung"],
        [" etf", " aktien", " depot"],
        [" einkauf", " einkaeufe", " eingekauft", " lebensmittel", " supermarkt"],
        [" tank", " getankt", " sprit", " benzin", " diesel"],
        [" essen", " trinken", " getraenk", " restaurant", " cafe"],
        [" kino", " film"],
        [" aktivitaet", " ausflug", " ausfluege", " eintritt", " unternehmung"],
        [" drogerie", " kosmetik"],
        [" geschenk"],
        [" transport", " flug", " fluege", " taxi", " bahn", " bus", " zug", " mietwagen"],
        [" unterkunft", " hotel", " uebernachtung"],
        [" sonstige"],
    ];
    const SCHNITT_WOERTER = ["schnitt", "normalerweise", " ueblich", "jeden monat", " pro monat", " pro woche", " pro tag",
                             " pro jahr"];
    const DETAIL_WOERTER = [" detail", " genauer", " einzeln", " zaehl", " aufzaehl", " auflist", " liste ", " aufschluessel"];

    function vereinfachen(text) {
        text = text.toLowerCase();
        for (const [alt, neu] of [["ä", "ae"], ["ö", "oe"], ["ü", "ue"], ["ß", "ss"]]) text = ersetzeAlle(text, alt, neu);
        text = text.replace(/[^a-z0-9.,€]+/g, " ");
        text = text.replace(/[.,](?!\d)/g, " ");
        return " " + text.split(" ").filter(Boolean).join(" ") + " ";
    }

    const KEINE_SACHE = /^(dies|letzt|vorig|vergangen|naechst|jede|monat|jahr|woche|tag|zeit|heute|gestern|all|insgesamt|bisher)\w*$/;
    const KLEINE_WOERTER = new Set(("fuer in im am an bis seit von vom pro mit was wie ich mich uns hatte habe hab war waren sind ist " +
        "ausgegeben verbraucht details einzeln genauer und oder so geld euro noch denn schon januar " +
        "februar maerz april mai juni juli august september oktober november dezember").split(" "));

    function gesuchtes_wort(frage) {
        const artikel = "(?:(?:den|die|das|dem|der|ein\\w*|mein\\w*|unser\\w*) )*";
        for (const treffer of frage.matchAll(new RegExp(`(?: fuer| ausgaben?(?: fuer)?) ${artikel}(\\w+)(?= )`, "g"))) {
            const wort = treffer[1];
            if (!KEINE_SACHE.test(wort) && !KLEINE_WOERTER.has(wort) && !/^\d+$/.test(wort)) return wort;
        }
        return null;
    }

    const enthaelt = (frage, woerter) => woerter.some(w => frage.includes(w));

    function gemeint(name, frage) {
        name = vereinfachen(name);
        if (!name.trim()) return false;
        if (frage.includes(name.trimEnd())) return true;
        return GLEICHE_WOERTER.some(gruppe => enthaelt(name, gruppe) && enthaelt(frage, gruppe));
    }

    function betrag_aus(frage) {
        frage = frage.replace(/\b\d{1,2}\.\d{1,2}\.\d{4}\b/g, " ");
        frage = frage.replace(/ (bis|am|zum) (zum )?\d{1,2}\.\d{1,2}(?= )(?! ?(€|eur))/g, " ");
        frage = frage.replace(/\b20[2-9]\d\b(?! ?(€|eur))/g, " ");
        frage = frage.replace(/\b\d+ (monat|tag|woche|jahr)\w*/g, " ");
        const treffer = frage.match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?/);
        if (!treffer) return null;
        let zahl = treffer[0];
        if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(zahl)) zahl = ersetzeAlle(zahl, ".", "");
        return parseFloat(zahl.replace(",", "."));
    }

    const zahl_aus = text => (text in ZAHLWOERTER ? ZAHLWOERTER[text] : parseInt(text, 10));

    function monat_aus(frage) {
        for (let i = 0; i < MONATE.length; i++) if (frage.includes(vereinfachen(MONATE[i]))) return i + 1;
        return null;
    }

    function jahr_aus(frage) {
        const treffer = frage.match(/\b(20[2-9]\d)\b(?! ?(€|eur))/);
        return treffer ? parseInt(treffer[1], 10) : null;
    }

    function zieldatum_aus(frage, heute) {
        const [hj, hm, ht] = teile(heute);
        let treffer = frage.match(/\b(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?(?= )(?! ?(€|eur))/);
        if (treffer) {
            const tag = +treffer[1], monat = +treffer[2], jahr = treffer[3];
            try {
                const ziel = datum(jahr ? +jahr : hj, monat, tag);
                return jahr || ziel >= heute ? ziel : datum(hj + 1, monat, tag);
            } catch (fehler) {
                if (fehler instanceof DatumFehler) return null;     // z. B. 31.02.
                throw fehler;
            }
        }
        treffer = frage.match(new RegExp(" in " + ZAHL + " monat"));
        if (treffer) {
            const index = hm - 1 + zahl_aus(treffer[1]);
            const jahr = hj + Math.floor(index / 12), monat = index % 12 + 1;
            return datum(jahr, monat, Math.min(ht, letzterTag(jahr, monat)));
        }
        const monat = monat_aus(frage), jahr = jahr_aus(frage);
        if (monat) {
            const ziel = monatsende(jahr || hj, monat);
            return jahr || ziel >= heute ? ziel : monatsende(hj + 1, monat);
        }
        if (jahr) return datum(jahr, 12, 31);
        if (/ naechste\w* jahr/.test(frage)) return datum(hj + 1, 12, 31);
        if (enthaelt(frage, ["jahresende", "ende des jahres", " dieses jahr"])) return datum(hj, 12, 31);
        return null;
    }

    function zeit_aus(frage, daten, heute) {
        const starts = zeitraum_starts(daten, heute - 800, heute).filter(s => s <= heute);
        const laufend = starts[starts.length - 1];
        const montag = heute - wochentag(heute);
        const [hj, hm] = teile(heute);

        for (const [wort, tage] of [["heute", 0], ["gestern", 1], ["vorgestern", 2]]) {
            if (frage.includes(` ${wort} `)) return [heute - tage, heute - tage, gross(wort)];
        }

        let treffer = frage.match(/ am (\d{1,2})[. ](\d{1,2}|[a-z]+)(?:[. ](\d{4}))? /);
        if (treffer) {
            const monat = /^\d+$/.test(treffer[2]) ? +treffer[2] : monat_aus(` ${treffer[2]} `);
            try {
                if (monat === null) throw new DatumFehler("kein Monat");
                let d = datum(treffer[3] ? +treffer[3] : hj, monat, +treffer[1]);
                if (!treffer[3] && d > heute) d = datum(hj - 1, monat, +treffer[1]);
                return [d, d, "Am Tag"];
            } catch (fehler) {
                if (!(fehler instanceof DatumFehler)) throw fehler;
            }
        }

        const vorig = " (?:letzt|vorig|vergangen)\\w* ";
        treffer = frage.match(new RegExp(vorig + ZAHL + " (tag|woche|monat|zeitr)"));
        if (treffer) {
            let anzahl = zahl_aus(treffer[1]);
            const einheit = treffer[2];
            if (einheit === "tag" || einheit === "woche") {
                const tage = anzahl * (einheit === "woche" ? 7 : 1);
                return [heute - (tage - 1), heute, `Letzte ${tage} Tage`];
            }
            anzahl = Math.max(1, Math.min(anzahl, starts.length - 1));
            return [starts[starts.length - 1 - anzahl], laufend - 1, `Letzte ${anzahl} Zeiträume`];
        }
        if (new RegExp(vorig + "woche").test(frage)) return [montag - 7, montag - 1, "Letzte Woche"];
        if (/ diese\w* woche/.test(frage)) return [montag, heute, "Diese Woche"];
        if (frage.includes(" vormonat") || new RegExp(vorig + "(monat|zeitraum)").test(frage)) {
            return [starts[starts.length - 2], laufend - 1, "Letzter Zeitraum"];
        }
        if (new RegExp(vorig + "jahr").test(frage)) return [datum(hj - 1, 1, 1), datum(hj - 1, 12, 31), String(hj - 1)];

        const monat = monat_aus(frage);
        let jahr = jahr_aus(frage);
        if (monat) {
            jahr = jahr || (monat <= hm ? hj : hj - 1);
            return [datum(jahr, monat, 1), Math.min(monatsende(jahr, monat), heute), `${MONATE[monat - 1]} ${jahr}`];
        }
        if (jahr) return [datum(jahr, 1, 1), Math.min(datum(jahr, 12, 31), heute), String(jahr)];
        if (/ diese\w* jahr/.test(frage) || /(?<!pro) (?:im )?jahr /.test(frage)) return [datum(hj, 1, 1), heute, String(hj)];
        if (enthaelt(frage, [" insgesamt ", " jemals "])) return [datum(2000, 1, 1), heute, "Insgesamt"];
        if (/ diese\w* (monat|zeitraum)/.test(frage)) return [laufend, heute, "Laufender Zeitraum"];
        return null;
    }

    // ═════════════════════ bot_werkzeuge.py ═════════════════════

    const MIN_ZEITRAEUME = 3;
    const APP_KATEGORIEN = ["Einkauf", "Tanken", "Drogerie", "Essen / Trinken", "Aktivität", "Geschenke", "Sonstiges"];
    const ZU_WENIG = `Für eine Schätzung brauche ich mindestens ${MIN_ZEITRAEUME} abgeschlossene Gehaltszeiträume.`;

    // ── Kleine Helfer ──

    function euro(betrag) {                      // 1234.5 → "1.234,50 €"
        if (Number.isNaN(betrag)) return "nan €";
        if (!Number.isFinite(betrag)) return (betrag < 0 ? "-" : "") + "inf €";
        const minus = betrag < 0 || Object.is(betrag, -0) ? "-" : "";
        const [ganz, komma] = pyFixed(Math.abs(betrag), 2).split(".");
        return `${minus}${ganz.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${komma} €`;
    }

    function tag(d) {
        const [j, m, t] = teile(d);
        return `${String(t).padStart(2, "0")}.${String(m).padStart(2, "0")}.${String(j).padStart(4, "0")}`;
    }

    const liste = zeilen => [...zeilen].map(z => `\n- ${z}`).join("");

    function laufender_zeitraum(daten, heute) {
        const [start, naechster] = kommende_starts(heute, daten, heute);
        return [start, naechster - 1];
    }

    const zeit_oder_laufend = (frage, daten, heute) =>
        zeit_aus(frage, daten, heute) || [laufender_zeitraum(daten, heute)[0], heute, "Laufender Zeitraum"];

    function zeit_text(von, bis, name) {
        if (name === "Insgesamt") return name;
        return von === bis ? `${name} (${tag(von)})` : `${name} (${tag(von)} bis ${tag(bis)})`;
    }

    function fertige_in(frage, daten, heute) {
        const tabelle = uebersicht(daten, heute).slice(0, -1);
        const zeit = zeit_aus(frage, daten, heute);
        if (zeit === null) return [];
        return tabelle.filter(z => !Number.isNaN(z.gehalt)).filter(z => {
            const mitte = z.start + Math.floor((z.ende - z.start) / 2);
            return zeit[0] <= mitte && mitte <= zeit[1];
        });
    }

    const genug_daten = (daten, heute) => fertige_zeitraeume(uebersicht(daten, heute)).length >= MIN_ZEITRAEUME;

    // ── Geld: Saldo, Prognose, "kann ich mir das leisten?", Sparziel ──

    function antwort_saldo(frage, daten, heute) {
        const alte = fertige_in(frage, daten, heute);
        if (alte.length) {
            return "Übrig nach Ausgaben und Sparen, ohne Reisen:" + liste(
                alte.map(z => `${tag(z.start)} bis ${tag(z.ende)}: ${euro(z.verbleibend_alltag)}`));
        }
        const p = prognose_laufend(daten, heute);
        const frei = p.stand_heute - p.noch_faellig;
        const satz = frei < 0 ? `fehlen dir ${euro(-frei)}` : `hast du ${euro(frei)} frei`;
        return `Nach allem, was bis ${tag(p.ende)} noch abgebucht wird, ${satz}. ` +
               `Wirklich gespart sind damit ${euro(p.gespart_heute)}.`;
    }

    function antwort_prognose(frage, daten, heute) {
        const jetzt = antwort_saldo("", daten, heute);
        if (!genug_daten(daten, heute)) return `${jetzt}\n${ZU_WENIG}`;
        const p = prognose_laufend(daten, heute);
        const satz = p.erwartet < 0 ? `fehlen dir am ${tag(p.ende)} etwa ${euro(-p.erwartet)}`
                                    : `bleiben dir am ${tag(p.ende)} etwa ${euro(p.erwartet)}`;
        return `${jetzt}\nWenn du so ausgibst wie sonst, ${satz} (Spanne: ${euro(p.niedrig)} bis ${euro(p.hoch)}).`;
    }

    function antwort_naechster(frage, daten, heute) {
        if (!genug_daten(daten, heute)) return ZU_WENIG;
        const n = prognose_naechster(daten, heute);
        const satz = n.erwartet < 0 ? `fehlen dir etwa ${euro(-n.erwartet)}` : `bleiben dir etwa ${euro(n.erwartet)}`;
        return `Nächster Zeitraum (${tag(n.start)} bis ${tag(n.ende)}): Gehalt ${euro(n.gehalt)}, ` +
               `sichere Ausgaben ${euro(n.sichere_ausgaben)}, Sparen und Investieren ${euro(n.sparen)}. ` +
               `Wenn du so ausgibst wie sonst, ${satz} (Spanne: ${euro(n.niedrig)} bis ${euro(n.hoch)}).`;
    }

    function antwort_leisten(frage, daten, heute) {
        const betrag = betrag_aus(frage);
        if (betrag === null) return "Was kostet es denn? Frag mich zum Beispiel: Kann ich mir 200 € leisten?";
        const p = prognose_laufend(daten, heute);
        const frei = p.stand_heute - p.noch_faellig;
        const satz = `Frei sind gerade ${euro(frei)}, nach ${euro(betrag)} wären es ${euro(frei - betrag)}.`;
        if (frei - betrag < 0) return `Nicht, ohne an dein Gespartes zu gehen. ${satz}`;
        if (!genug_daten(daten, heute)) return `Im Moment ja. ${satz} ${ZU_WENIG}`;
        const rest = p.erwartet - betrag;
        if (rest < 0) {
            return `Nur, wenn du bis ${tag(p.ende)} sparsamer bist als sonst. ${satz} ` +
                   `Mit deinen üblichen Ausgaben fehlen am Ende etwa ${euro(-rest)}.`;
        }
        return `Ja. ${satz} Mit deinen üblichen Ausgaben bleiben am ${tag(p.ende)} etwa ${euro(rest)}.`;
    }

    function antwort_sparziel(frage, daten, heute) {
        const betrag = betrag_aus(frage), ziel = zieldatum_aus(frage, heute);
        if (betrag === null || ziel === null) return "Dafür brauche ich Betrag und Datum, zum Beispiel: Schaffe ich 3000 € bis Juni?";
        if (!genug_daten(daten, heute)) return ZU_WENIG;
        const z = sparziel_pruefen(daten, heute, betrag, ziel);
        if (z === null) return `Bis ${tag(ziel)} passt kein ganzer Gehaltszeitraum mehr. Nimm ein späteres Datum.`;
        const urteil = z.schnitt_ohne >= z.noetig ? "Ja, das sieht machbar aus."
                     : z.schnitt_mit >= z.noetig ? "Nur, wenn weiter Nebeneinnahmen dazukommen."
                     : "Nein, das reicht voraussichtlich nicht.";
        return `${urteil} Für ${euro(betrag)} bis ${tag(ziel)} brauchst du in ${z.zeitraeume} Zeiträumen je ` +
               `${euro(z.noetig)}, zusätzlich zu deinem normalen Sparen. Übrig bleiben dir im Schnitt etwa ` +
               `${euro(z.schnitt_ohne)}, mit Nebeneinnahmen ${euro(z.schnitt_mit)}.`;
    }

    // ── Ausgaben ──

    function gefragte_ausgaben(frage, daten) {
        const ausgaben = ausgaben_tabelle(daten);
        let kategorien = einzigartig(ausgaben.map(a => a.kategorie)).filter(k => gemeint(k, frage));
        if (!kategorien.length) kategorien = APP_KATEGORIEN.filter(k => gemeint(k, frage));
        if (kategorien.length) return [ausgaben.filter(a => kategorien.includes(a.kategorie)), kategorien.join(" + ")];
        for (const bereich of BEREICHE) {
            if (frage.includes(" " + bereich.toLowerCase())) return [ausgaben.filter(a => a.bereich === bereich), bereich];
        }
        const texte = einzigartig(ausgaben.map(a => a.text)).filter(t => t.length >= 3 && frage.includes(vereinfachen(t)));
        if (texte.length) return [ausgaben.filter(a => texte.includes(a.text)), texte.join(" + ")];
        return [null, null];
    }

    const im_zeitraum = (tabelle, von, bis) => tabelle.filter(a => a.datum >= von && a.datum <= bis);

    function geplant_dazu(frage, daten, heute) {
        const passend = daten["Geplante Ausgaben"].filter(g => iso(g.datum) > heute
            && (gemeint(hol(g, "kategorie", ""), frage)
                || vereinfachen(g.text).split(" ").filter(Boolean).some(w => w.length >= 4 && frage.includes(` ${w} `))));
        return passend.map(g => ` Geplant ist: ${g.text}, ${euro(g.betrag)} am ${tag(iso(g.datum))}.`).join("");
    }

    function unbekannt(frage, daten, heute) {
        const wort = gesuchtes_wort(frage);
        return wort ? `Zu „${wort}“ finde ich keine Ausgaben.${geplant_dazu(frage, daten, heute)}` : null;
    }

    function antwort_ausgaben(frage, daten, heute) {
        let [auswahl, was] = gefragte_ausgaben(frage, daten);
        if (auswahl === null && unbekannt(frage, daten, heute)) return unbekannt(frage, daten, heute);

        if (enthaelt(frage, SCHNITT_WOERTER)) {
            const fertige = fertige_zeitraeume(uebersicht(daten, heute));
            if (!fertige.length) return "Dafür brauche ich mindestens einen abgeschlossenen Gehaltszeitraum.";
            if (auswahl === null) [auswahl, was] = [ausgaben_tabelle(daten), "Haushalt + Freizeit"];
            const von = fertige[0].start, bis = fertige[fertige.length - 1].ende;
            const s = summe(im_zeitraum(auswahl, von, bis).map(a => a.betrag));
            const tage = bis - von + 1;
            for (const [wort, laenge] of [[" woche", 7], [" tag", 1], [" jahr", 365]]) {
                if (frage.includes(" pro" + wort)) {
                    return `${was}: im Schnitt ${euro(s / tage * laenge)} pro ${gross(wort.trim())} ` +
                           `(aus ${fertige.length} Gehaltszeiträumen, ${tage} Tage).`;
                }
            }
            return `${was}: im Schnitt ${euro(s / fertige.length)} pro Gehaltszeitraum (aus ${fertige.length} Zeiträumen).`;
        }

        let [von, bis, name] = zeit_oder_laufend(frage, daten, heute);
        if (auswahl !== null) {
            const treffer = im_zeitraum(auswahl, von, bis);
            if (!treffer.length) return `${zeit_text(von, bis, name)}: keine Ausgaben für ${was}.${geplant_dazu(frage, daten, heute)}`;
            const anzahl = treffer.length === 1 ? "1 Eintrag" : `${treffer.length} Einträge`;
            return `${zeit_text(von, bis, name)}: ${was} ${euro(summe(treffer.map(a => a.betrag)))} (${anzahl}):` + liste(
                nachSchluessel(treffer, a => a.datum).map(a => `${tag(a.datum)} ${a.text || a.kategorie}: ${euro(a.betrag)}`));
        }

        if (name === "Insgesamt") von = uebersicht(daten, heute)[0].start;
        const posten = new Map();
        for (const a of nachSchluessel(im_zeitraum(ausgaben_tabelle(daten), von, bis), a => a.kategorie)) {
            posten.set(a.kategorie, (posten.get(a.kategorie) || 0) + a.betrag);
        }
        posten.set("Fixkosten", fixkosten_summe(daten, von, bis));
        posten.set("Versicherungen", versicherungen_summe(daten, von, bis));
        const sortiert = nachSchluessel([...posten].filter(([, b]) => b), ([, b]) => b, true);
        if (!sortiert.length) return `${zeit_text(von, bis, name)}: keine Ausgaben.`;
        return `${zeit_text(von, bis, name)}: zusammen ${euro(summe(sortiert.map(([, b]) => b)))}, ohne Reisen und Sparen:` +
               liste(sortiert.map(([k, b]) => `${k}: ${euro(b)}`));
    }

    function antwort_vergleich(frage, daten, heute) {
        const tabelle = uebersicht(daten, heute);
        if (tabelle.length < 2) return "Es gibt noch keinen früheren Zeitraum zum Vergleichen.";
        let [auswahl, was] = gefragte_ausgaben(frage, daten);
        if (auswahl === null && unbekannt(frage, daten, heute)) return unbekannt(frage, daten, heute);
        if (auswahl === null) [auswahl, was] = [ausgaben_tabelle(daten), "Haushalt + Freizeit"];
        const start = tabelle[tabelle.length - 1].start, alt = tabelle[tabelle.length - 2];
        const tage = heute - start;
        const jetzt = summe(im_zeitraum(auswahl, start, heute).map(a => a.betrag));
        const damals = summe(im_zeitraum(auswahl, alt.start, Math.min(alt.start + tage, alt.ende)).map(a => a.betrag));
        const wort = jetzt > damals ? "mehr" : "weniger";
        return `${was} in den ersten ${tage + 1} Tagen: jetzt ${euro(jetzt)}, im letzten Zeitraum ${euro(damals)}. ` +
               `Das sind ${euro(Math.abs(jetzt - damals))} ${wort}.`;
    }

    function antwort_groesste(frage, daten, heute) {
        const [von, bis, name] = zeit_oder_laufend(frage, daten, heute);
        const mehrere = enthaelt(frage, ["groessten", "teuersten", "hoechsten", ...DETAIL_WOERTER]);
        let [auswahl, was] = gefragte_ausgaben(frage, daten);
        if (auswahl === null) [auswahl, was] = [ausgaben_tabelle(daten), "Haushalt und Freizeit"];
        const top = nachSchluessel(im_zeitraum(auswahl, von, bis), a => a.betrag, true).slice(0, mehrere ? 3 : 1);
        if (!top.length) return `${zeit_text(von, bis, name)}: keine Ausgaben für ${was}.`;
        if (!mehrere) {
            const a = top[0];
            return `${zeit_text(von, bis, name)}: größte Ausgabe in ${was} ${euro(a.betrag)} ${a.text || a.kategorie} am ${tag(a.datum)}.`;
        }
        return `${zeit_text(von, bis, name)}, größte Ausgaben in ${was}:` +
               liste(top.map(a => `${euro(a.betrag)} ${a.text || a.kategorie} am ${tag(a.datum)}`));
    }

    function antwort_auffaellig(frage, daten, heute) {
        const tabelle = kategorien_pro_zeitraum(daten, heute);
        let [start, ende] = laufender_zeitraum(daten, heute);
        const alte = fertige_in(frage, daten, heute);
        if (alte.length) [start, ende] = [alte[alte.length - 1].start, alte[alte.length - 1].ende];
        const vorweg = enthaelt(frage, [" knapp", " geld"]) ? antwort_saldo("", daten, heute) + "\n" : "";
        const kopf = `${vorweg}Zeitraum ${tag(start)} bis ${tag(Math.min(ende, heute))}`;
        if (!tabelle.index.some(z => z < start)) return `${kopf}: Es gibt noch keinen früheren Zeitraum zum Vergleichen.`;
        const funde = tabelle.werte.has(start) ? auffaelligkeiten(tabelle, start) : [];
        if (!funde.length) return `${kopf}: nichts Auffälliges, keine Kategorie ist deutlich teurer als sonst.`;
        return `${kopf}, deutlich teurer als sonst:` +
               liste(funde.map(f => `${f.kategorie}: ${euro(f.aktuell)} statt im Schnitt ${euro(f.schnitt)}`));
    }

    // ── Feste Posten: Versicherungen, Fixkosten, Sparpläne ──

    function alle_posten(daten) {
        const posten = [];
        for (const v of daten.Versicherungen) {
            posten.push({art: "Versicherung", name: v.name, firma: hol(v, "anbieter", ""), eintrag: v,
                         intervall: v.intervall, nummer: hol(v, "versicherungsnummer", "")});
        }
        for (const k of daten["Laufende Kosten"].fix) {
            posten.push({art: "Fixkosten", name: k.text, firma: hol(k, "haendler", ""), eintrag: k,
                         intervall: "monatlich", nummer: hol(k, "info", "")});
        }
        for (const s of daten["Sparen & Investieren"]) {
            posten.push({art: gross(s.typ), name: hol(s, "text", ""), firma: "", eintrag: s, intervall: "monatlich", nummer: ""});
        }
        for (const p of posten) p.monate = hol(INTERVALL_MONATE, p.intervall, 1);
        return posten;
    }

    function gefragte_posten(frage, daten) {
        const posten = alle_posten(daten).filter(p => gemeint(p.name, frage) || gemeint(p.firma, frage));
        return frage.includes("versicherung") ? posten.filter(p => p.art === "Versicherung") : posten;
    }

    function naechste_zahlung(posten, heute) {
        const eintrag = posten.eintrag;
        const von = Math.max(heute + 1, iso(eintrag.datum));
        const d = termine(iso(eintrag.datum), posten.monate, von, von + 370)[0];
        return laeuft_am(eintrag, d) ? [d, betrag_am(eintrag, d)] : null;
    }

    function posten_text(posten, heute) {
        const zahlung = naechste_zahlung(posten, heute), jetzt = betrag_am(posten.eintrag, heute);
        const name = posten.name + (posten.firma ? ` (${posten.firma})` : "");
        if (zahlung === null) return `${name}: beendet, keine weitere Abbuchung`;
        const [d, betrag] = zahlung;
        let text = `${name}: ${euro(jetzt)} ${posten.intervall}`;
        if (posten.monate > 1) text += `, das sind ${euro(jetzt / posten.monate)} im Monat`;
        text += `, nächste Abbuchung am ${tag(d)}`;
        return text + (betrag !== jetzt ? ` mit ${euro(betrag)}` : "");
    }

    function antwort_posten(frage, daten, heute) {
        const posten = gefragte_posten(frage, daten);
        const zeilen = [];
        for (const p of posten) {
            let text = `${p.art} ${posten_text(p, heute)}.`;
            if (p.nummer && frage.includes("nummer")) text += ` Nummer/Info: ${p.nummer}.`;
            zeilen.push(text);
        }
        const zeit = zeit_aus(frage, daten, heute);
        if (zeit) {
            const [von, bis, name] = zeit;
            for (const p of posten) {
                const s = wiederkehrend([p.eintrag], () => p.monate, von, bis);
                zeilen.push(`${zeit_text(von, bis, name)}: ${p.name} ${euro(s)} gezahlt.`);
            }
        }
        return zeilen.join("\n");
    }

    function postenliste(titel, posten, heute) {
        const aktive = posten.filter(p => naechste_zahlung(p, heute));
        if (!aktive.length) return `${titel}: nichts eingetragen.`;
        const monat = summe(aktive.map(p => betrag_am(p.eintrag, heute) / p.monate));
        return `${titel}: zusammen ${euro(monat)} im Monat, ${euro(monat * 12)} im Jahr.` + liste(aktive.map(p => posten_text(p, heute)));
    }

    function antwort_versicherungen(frage, daten, heute) {
        const gesucht = frage.match(/ (\w+versicherung) /);
        const vorweg = gesucht ? `Eine ${gross(gesucht[1])} finde ich nicht. ` : "";
        return vorweg + postenliste("Versicherungen", alle_posten(daten).filter(p => p.art === "Versicherung"), heute);
    }

    const antwort_fixkosten = (frage, daten, heute) =>
        postenliste("Fixkosten", alle_posten(daten).filter(p => p.art === "Fixkosten"), heute);

    function antwort_faellig(frage, daten, heute) {
        const [, ende] = laufender_zeitraum(daten, heute);
        const morgen = heute + 1;
        const zahlungen = [];
        for (const p of alle_posten(daten)) {
            if (p.art === "Versicherung" || p.art === "Fixkosten") {
                for (const d of termine(iso(p.eintrag.datum), p.monate, morgen, ende)) {
                    if (laeuft_am(p.eintrag, d)) zahlungen.push([d, p.name, betrag_am(p.eintrag, d)]);
                }
            }
        }
        for (const g of daten["Geplante Ausgaben"]) {
            if (g.bereich === "reisen" || hol(g, "budgetWirksam", null) === false) continue;
            const monate = hol(WIEDERHOLUNG_MONATE, hol(g, "wiederholung", null), null);
            const tage = monate ? termine(iso(g.datum), monate, morgen, ende) : [iso(g.datum)];
            for (const t of tage) if (morgen <= t && t <= ende && laeuft_am(g, t)) zahlungen.push([t, g.text, betrag_am(g, t)]);
        }
        if (!zahlungen.length) return `Bis ${tag(ende)} steht nichts mehr an.`;
        const sortiert = [...zahlungen].sort((a, b) => vergleich(a[0], b[0]) || vergleich(a[1], b[1]) || vergleich(a[2], b[2]));
        return `Bis ${tag(ende)} kommen noch ${euro(summe(zahlungen.map(z => z[2])))}:` +
               liste(sortiert.map(([d, name, b]) => `${tag(d)} ${name}: ${euro(b)}`));
    }

    // ── Einkommen und Sparen ──

    function antwort_gehalt(frage, daten, heute) {
        const [start, ende] = laufender_zeitraum(daten, heute);
        const gehalt = gehalt_fuer(daten, start);
        const text = gehalt !== null ? `Dein Gehalt ist ${euro(gehalt)}.` : "Es ist kein Gehalt eingetragen.";
        const naechster = ende + 1;
        return `${text} Das nächste kommt voraussichtlich am ${tag(naechster)}, also in ${naechster - heute} Tagen.`;
    }

    function antwort_einnahmen(frage, daten, heute) {
        const [von, bis, name] = zeit_oder_laufend(frage, daten, heute);
        const summen = new Map();
        for (const e of daten.Einnahmen) {
            const betrag = hol(e, "wiederholung", null) === "monatlich" ? wiederkehrend([e], () => 1, von, bis)
                         : (von <= iso(e.datum) && iso(e.datum) <= bis ? e.betrag : 0);
            if (betrag) {
                const text = hol(e, "text", null) || "Einnahme";
                summen.set(text, (summen.get(text) || 0) + betrag);
            }
        }
        if (!summen.size) return `${zeit_text(von, bis, name)}: keine Einnahmen außer dem Gehalt.`;
        return `${zeit_text(von, bis, name)}: ${euro(summe(summen.values()))} zusätzlich zum Gehalt:` +
               liste([...summen].map(([t, b]) => `${t}: ${euro(b)}`));
    }

    function antwort_sparen(frage, daten, heute) {
        const alte = fertige_in(frage, daten, heute);
        if (alte.length) {
            const gespart = summe(alte.map(z => wirklich_gespart(daten, z.verbleibend_alltag, z.start, z.ende)));
            const investiert = summe(alte.map(z => sparen_summe(daten, z.start, z.ende, "investieren")));
            const anzahl = alte.length === 1 ? "1 abgeschlossener Zeitraum" : `${alte.length} abgeschlossene Zeiträume`;
            return `${tag(alte[0].start)} bis ${tag(alte[alte.length - 1].ende)} (${anzahl}): ` +
                   `wirklich gespart ${euro(gespart)}, investiert ${euro(investiert)}.`;
        }
        const [start, ende] = laufender_zeitraum(daten, heute);
        const p = prognose_laufend(daten, heute);
        let text = `Geplant sind ${euro(sparen_summe(daten, start, ende, "sparen"))} Sparen und ` +
                   `${euro(sparen_summe(daten, start, ende, "investieren"))} Investieren pro Zeitraum. ` +
                   `Wirklich gespart sind im laufenden Zeitraum ${euro(p.gespart_heute)}.`;
        if (genug_daten(daten, heute)) text += ` Am ${tag(ende)} sind es voraussichtlich ${euro(p.gespart_erwartet)}.`;
        return text;
    }

    // ── Reisen ──

    function reisen_rangliste(frage, daten, heute, teuerste_zuerst) {
        const summen = [];
        for (const [land, kategorien] of Object.entries(daten.Reisen)) {
            const gefragt = Object.keys(kategorien).filter(k => gemeint(k, frage));
            const s = summe((gefragt.length ? gefragt : Object.keys(kategorien)).flatMap(k => kategorien[k].map(e => e.betrag)));
            const bis = hol(hol(daten.ReisenMeta, land, {}) || {}, "bis", null);
            const laeuft = bis && iso(bis) >= heute ? " (noch nicht vorbei)" : "";
            const wofuer = gefragt.length ? ` für ${gefragt.join(" + ")}` : "";
            summen.push([s, `${land}${laeuft}: ${euro(s)}${wofuer}`]);
        }
        const sortiert = nachSchluessel(summen, x => x[0], teuerste_zuerst);
        const text = `${teuerste_zuerst ? "Am teuersten" : "Am günstigsten"} war ${sortiert[0][1]}.`;
        return text + (sortiert.length > 1 ? "\nZum Vergleich:" + liste(sortiert.slice(1).map(x => x[1])) : "");
    }

    function antwort_reisen(frage, daten, heute) {
        if (!Object.keys(daten.Reisen).length) return "Du hast noch keine Reise eingetragen.";
        if (enthaelt(frage, ["teuerste", " am meisten", "teurer"])) return reisen_rangliste(frage, daten, heute, true);
        if (enthaelt(frage, ["guenstig", "billig", " am wenigsten"])) return reisen_rangliste(frage, daten, heute, false);
        const tabelle = nachSchluessel(reisen_uebersicht(daten), r => r.von);
        let reisen = tabelle.filter(r => gemeint(r.reise, frage));
        if (!reisen.length) reisen = tabelle;
        const zeilen = [];
        for (const reise of reisen) {
            const wann = reise.von && reise.bis ? ` (${tag(iso(reise.von))} bis ${tag(iso(reise.bis))})` : "";
            const kategorien = Object.keys(daten.Reisen[reise.reise]).filter(k => gemeint(k, frage));
            let text;
            if (kategorien.length) {
                text = kategorien.map(k => `${k} ${euro(hol(reise.kategorien, k, 0))}`).join(", ");
            } else {
                text = `insgesamt ${euro(reise.ausgegeben)}`;
                if (reise.budget > 0) text += ` von ${euro(reise.budget)} Budget, Rest ${euro(reise.rest)}`;
            }
            zeilen.push(`${reise.reise}${wann}: ${text}`);
            if (enthaelt(frage, DETAIL_WOERTER)) zeilen[zeilen.length - 1] += ":" + reise_details(daten.Reisen[reise.reise], kategorien);
        }
        return zeilen.join("\n");
    }

    function reise_details(reise, kategorien) {
        if (kategorien.length) {
            const eintraege = nachSchluessel(kategorien.flatMap(k => hol(reise, k, [])), e => e.datum);
            return liste(eintraege.map(e => `${tag(iso(e.datum))} ${e.text || "ohne Text"}: ${euro(e.betrag)}`));
        }
        const summen = nachSchluessel(Object.entries(reise).filter(([, l]) => l.length)
            .map(([k, l]) => [k, summe(l.map(e => e.betrag))]), x => x[1], true);
        return liste(summen.map(([k, b]) => `${k}: ${euro(b)}`));
    }

    // ═════════════════════ bot_gedaechtnis.py ═════════════════════

    const FUELLWOERTER = new Set(`und oder fuer im in am bis der die das den dem mit bei was ist war wie sieht es aus mein meine
                          meinem dann nur auch denn also mal euro eur € zum zur`.split(/\s+/).filter(Boolean));

    const ZEIT_MUSTER = [
        " (?:letzt|vorig|vergangen)\\w* " + ZAHL + " (?:tag|woche|monat|zeitr)\\w*",
        " (?:letzt|vorig|vergangen|diese|naechste)\\w* (?:woche|monat|zeitraum|jahr)\\w*",
        " in " + ZAHL + " monat\\w*",
        " \\d{1,2}\\.\\d{1,2}(?:\\.\\d{4})?(?= )(?! ?(?:€|eur))",
        " (?:\\d{1,2} )?(?:" + MONATE.map(m => vereinfachen(m).trim()).join("|") + ")(?= )",
        " 20[2-9]\\d(?= )(?! ?(?:€|eur))",
        " (?:im )?\\w*(?:" + SCHNITT_WOERTER.map(w => w.trim()).join("|") + ")\\w*",
        " (?:heute|gestern|vorgestern|vormonat|insgesamt|jemals|jahresende)(?= )",
        " (?:im )?jahr(?= )",
    ];

    function namen(daten) {
        return gemerkt(daten, "namen", () => ({
            kategorie: [...einzigartig(ausgaben_tabelle(daten).map(a => a.kategorie)), ...APP_KATEGORIEN, "Haushalt", "Freizeit"],
            posten: alle_posten(daten).flatMap(p => [p.name, p.firma]).filter(Boolean),
            land: Object.keys(daten.Reisen),
            reisekategorie: einzigartig(Object.values(daten.Reisen).flatMap(land => Object.keys(land))),
        }));
    }

    function angaben_in(frage, daten, heute) {
        const gefunden = new Set(Object.entries(namen(daten)).filter(([, l]) => l.some(n => gemeint(n, frage))).map(([art]) => art));
        if (zeit_aus(frage, daten, heute) || zieldatum_aus(frage, heute) || enthaelt(frage, SCHNITT_WOERTER)) gefunden.add("zeit");
        if (betrag_aus(frage) !== null) gefunden.add("betrag");
        return gefunden;
    }

    function ohne(frage, art, daten) {
        if (art === "zeit") {
            for (const muster of ZEIT_MUSTER) frage = frage.replace(new RegExp(muster, "g"), " ");
        } else if (art === "betrag") {
            frage = frage.replace(/ \d[\d.,]*/g, " ");
        } else {
            frage = frage.split(" ").filter(Boolean).filter(w => !namen(daten)[art].some(n => gemeint(n, ` ${w} `))).join(" ");
            if (art === "land") frage = frage.replace(/\b(\w*teuer\w*|guenstig\w*|billig\w*|meisten|wenigsten)\b/g, " ");
        }
        return " " + frage.split(" ").filter(Boolean).join(" ") + " ";
    }

    function ist_bruchstueck(frage, angaben, daten) {
        let rest = frage;
        for (const art of angaben) rest = ohne(rest, art, daten);
        return frage.startsWith(" und ") || istTeilmenge(rest.split(" ").filter(Boolean), FUELLWOERTER);
    }

    function ergaenzen(frage, daten, heute, gedaechtnis) {
        const werkzeug = gedaechtnis.werkzeug;
        const nutzt = NUTZT.get(werkzeug) || new Set();
        const angaben = angaben_in(frage, daten, heute);
        const gefragte_namen = new Set([...angaben].filter(a => a !== "zeit" && a !== "betrag"));
        if (!schnittmenge(angaben, nutzt).size || !ist_bruchstueck(frage, angaben, daten)) return null;
        if (gefragte_namen.size && !schnittmenge(gefragte_namen, nutzt).size) return null;
        if (angaben.has("zeit") && !nutzt.has("zeit") && !(angaben.has("betrag") && nutzt.has("betrag"))) return null;
        let alt = gedaechtnis.frage;
        for (const art of schnittmenge(angaben, nutzt)) alt = ohne(alt, art, daten);
        return [`${frage.trimEnd()}${alt}`, werkzeug];
    }

    function zeit_mitnehmen(frage, werkzeug, daten, heute, gedaechtnis) {
        const alt = gedaechtnis.frage || "";
        if (!frage.startsWith(" und ") || !(NUTZT.get(werkzeug) || new Set()).has("zeit")
            || gedaechtnis.werkzeug === antwort_sparziel
            || zeit_aus(frage, daten, heute) || !zeit_aus(alt, daten, heute)) {
            return frage;
        }
        const zeiten = ZEIT_MUSTER.flatMap(muster => [...alt.matchAll(new RegExp(muster, "g"))].map(t => t[0]))
            .filter(t => !enthaelt(t, SCHNITT_WOERTER)).map(t => t.trim());
        if (/ am \d/.test(alt)) zeiten.unshift("am");
        return `${frage}${zeiten.join(" ")} `;
    }

    function bleibt_bei_reise(frage, daten, heute, gedaechtnis) {
        const angaben = angaben_in(frage, daten, heute);
        return gedaechtnis.werkzeug === antwort_reisen && angaben.has("reisekategorie")
            && !angaben.has("zeit") && !angaben.has("land") && !enthaelt(frage, [" urlaub", " reise", ...SCHNITT_WOERTER]);
    }

    const laender_in = (frage, daten) => Object.keys(daten.Reisen).filter(land => gemeint(land, frage));

    // ═════════════════════ bot.py ═════════════════════

    const NICHT_VERSTANDEN = "Das verstehe ich nicht. Schreib „Hilfe“, dann zeige ich dir, was ich kann.";

    const antwort_hilfe = () => "Das kannst du mich zum Beispiel fragen:" + THEMEN.filter(t => t[2]).map(t => `\n- ${t[2]}`).join("");
    const antwort_gruss = () => "Hallo! Was möchtest du wissen?";
    const antwort_danke = () => "Gern!";

    // (Stichwörter, Werkzeug, Beispielfrage). Der ERSTE Treffer gewinnt.
    const THEMEN = [
        [[" hilfe", "was kannst du", "was kann ich dich", "was kann ich fragen"], antwort_hilfe, ""],
        [[" urlaub", " reise", " ferien", " laender", " land ", "wo war ich"], antwort_reisen, "Was habe ich im Urlaub für Transport ausgegeben?"],
        [[" leisten", " kaufen", " goennen"], antwort_leisten, "Kann ich mir 200 € leisten?"],
        [[" sparziel"], antwort_sparziel, "Schaffe ich 3000 € bis Juni?"],
        [[], antwort_posten, "Wie hoch ist meine Kfz-Versicherung?"],
        [["naechsten monat", "naechster monat", "naechste monat", "naechsten zeitraum", "naechster zeitraum",
          "kommenden monat"], antwort_naechster, "Wie sieht der nächste Monat aus?"],
        [["als letzte", "als im letzten", "als in der letzten", "als vorig", " vergleich"], antwort_vergleich,
         "Habe ich mehr ausgegeben als letzten Monat?"],
        [["auffaellig", " zu viel", " zuviel", " warum", " wieso", "mehr als sonst", "teurer als"],
         antwort_auffaellig, "Wofür gebe ich gerade zu viel aus?"],
        [["abgebucht", "abbuchung", " faellig", "steht noch an", "steht an", "kommt noch", "muss ich noch", "geplant", "noch zahlen",
          "noch bezahlen"], antwort_faellig, "Was wird noch abgebucht?"],
        [["noch ausgeben", "kann ich noch", "darf ich noch"], antwort_saldo, ""],
        [["versicherung"], antwort_versicherungen, "Was kosten meine Versicherungen?"],
        [["fixkosten", "laufende kosten", "laufenden kosten", "feste kosten", "monat fest",
          "monatlich fest", "zahle ich jeden monat", "zahle ich monatlich", " abos"],
         antwort_fixkosten, "Was zahle ich jeden Monat fest?"],
        [["einnahme", "eingenommen", "nebenjob", " verdient", "nebenbei"], antwort_einnahmen,
         "Was habe ich dieses Jahr nebenbei eingenommen?"],
        [[" gehalt", " lohn", "verdiene"], antwort_gehalt, "Wann kommt mein Gehalt?"],
        [[" spar", "gespart", " invest"], antwort_sparen, "Wie viel habe ich gespart?"],
        [["groesste", "teuerste", " hoechst"], antwort_groesste, "Was war meine größte Ausgabe im Juli?"],
        [["ausgegeben", "ausgabe", "verbraucht", "gebe ich", " wofuer", " drauf"], antwort_ausgaben,
         "Wie viel habe ich letzten Monat für Einkauf ausgegeben?"],
        [["prognose", "am ende", "ende des monats", "ende vom monat", "monatsende", "voraussichtlich", " reicht",
          " reichen"], antwort_prognose, "Was bleibt bis Ende des Monats?"],
        [["saldo", " geld", " uebrig", " knapp", "verfuegbar", "kontostand", "habe ich noch", "hab ich noch",
          " frei ", " im minus", " im plus", " stehe ich"], antwort_saldo, "Wie viel Geld habe ich noch?"],
        [[" danke"], antwort_danke, ""],
        [[" hallo ", " hi ", " hey ", " servus", " moin", "guten morgen", "guten tag", "guten abend"], antwort_gruss, ""],
    ];

    // Welche Angaben kann ein Werkzeug überhaupt gebrauchen? (aus bot_gedaechtnis.py)
    const NUTZT = new Map([
        [antwort_ausgaben, new Set(["zeit", "kategorie"])],
        [antwort_vergleich, new Set(["kategorie"])],
        [antwort_groesste, new Set(["zeit"])],
        [antwort_auffaellig, new Set(["zeit"])],
        [antwort_posten, new Set(["zeit", "posten"])],
        [antwort_einnahmen, new Set(["zeit"])],
        [antwort_sparen, new Set(["zeit"])],
        [antwort_saldo, new Set(["zeit"])],
        [antwort_leisten, new Set(["betrag"])],
        [antwort_sparziel, new Set(["betrag", "zeit"])],
        [antwort_reisen, new Set(["land", "reisekategorie"])],
    ]);

    function stichwort_werkzeug(frage) {
        for (const [stichwoerter, werkzeug] of THEMEN) if (enthaelt(frage, stichwoerter)) return werkzeug;
        return null;
    }

    function werkzeug_fuer(frage, daten) {
        if (Object.keys(daten.Reisen).some(land => gemeint(land, frage))) return antwort_reisen;
        if (betrag_aus(frage) && enthaelt(frage, [" schaff", " spar", " anspar", "zuruecklegen"])) return antwort_sparziel;

        const kategorie_gefragt = gefragte_ausgaben(frage, daten)[0] !== null;
        const posten_gefragt = gefragte_posten(frage, daten).length > 0 && (frage.includes("versicherung") || !kategorie_gefragt);
        const nur_reise = !kategorie_gefragt && namen(daten).reisekategorie.some(k => gemeint(k, frage));

        for (const [stichwoerter, werkzeug] of THEMEN) {
            if (werkzeug === antwort_posten && posten_gefragt) return antwort_posten;
            if (enthaelt(frage, stichwoerter)) return werkzeug === antwort_ausgaben && nur_reise ? antwort_reisen : werkzeug;
        }
        if (nur_reise) return antwort_reisen;
        if (kategorie_gefragt) return antwort_ausgaben;
        return null;
    }

    const KURZ = [antwort_ausgaben, antwort_fixkosten, antwort_versicherungen, antwort_einnahmen, antwort_faellig, antwort_reisen];

    function will_details(frage, werkzeug) {
        if (enthaelt(frage, DETAIL_WOERTER)) return true;
        if (werkzeug === antwort_faellig) return !enthaelt(frage, ["wieviel", "wie viel", "wie hoch"]);
        return werkzeug !== antwort_reisen && enthaelt(frage, [" welche ", " wofuer"]);
    }

    function kuerzen(antwort) {
        let kurz = antwort.split("\n- ")[0];
        if (kurz.endsWith("\nZum Vergleich:")) kurz = kurz.slice(0, -"\nZum Vergleich:".length);
        return kurz.replace(/[:.]+$/, "") + ".";
    }

    // difflib.SequenceMatcher(None, a, b).ratio(): wie ähnlich sind zwei Wörter? (für Tippfehler bei "Details")
    function aehnlichkeit(a, b) {
        const b2j = new Map();
        [...b].forEach((zeichen, j) => { if (!b2j.has(zeichen)) b2j.set(zeichen, []); b2j.get(zeichen).push(j); });
        function laengster(alo, ahi, blo, bhi) {
            let besti = alo, bestj = blo, bestsize = 0, j2len = new Map();
            for (let i = alo; i < ahi; i++) {
                const neu = new Map();
                for (const j of b2j.get(a[i]) || []) {
                    if (j < blo) continue;
                    if (j >= bhi) break;
                    const k = (j2len.get(j - 1) || 0) + 1;
                    neu.set(j, k);
                    if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
                }
                j2len = neu;
            }
            return [besti, bestj, bestsize];
        }
        let treffer = 0;
        const offen = [[0, a.length, 0, b.length]];
        while (offen.length) {
            const [alo, ahi, blo, bhi] = offen.pop();
            const [i, j, k] = laengster(alo, ahi, blo, bhi);
            if (k) {
                treffer += k;
                if (alo < i && blo < j) offen.push([alo, i, blo, j]);
                if (i + k < ahi && j + k < bhi) offen.push([i + k, ahi, j + k, bhi]);
            }
        }
        const laenge = a.length + b.length;
        return laenge ? 2 * treffer / laenge : 1;
    }
    const nah_an = (wort, moeglich, grenze) => moeglich.some(m => aehnlichkeit(m, wort) >= grenze);

    function nur_details(frage) {
        const fuellwoerter = new Set("und bitte mal mehr mir auf die das alles davon zeig gib ne eine als".split(" "));
        const woerter = frage.split(" ").filter(w => w && !fuellwoerter.has(w));
        return woerter.length > 0 && woerter.every(w => enthaelt(` ${w} `, DETAIL_WOERTER) || nah_an(w, ["details", "detail"], 0.6));
    }

    function nur_kurz(frage) {
        const erlaubt = new Set("weniger kuerzer kurz knapper summe ohne nur details detail gesamt".split(" "));
        const fuellwoerter = new Set("und bitte mal die das es ein eine etwas".split(" "));
        const woerter = frage.split(" ").filter(w => w && !fuellwoerter.has(w));
        return woerter.length > 0 && istTeilmenge(woerter, erlaubt)
            && woerter.some(w => ["weniger", "kuerzer", "kurz", "knapper", "summe", "ohne"].includes(w));
    }

    const RUECKBEZUG = [" da ", " dabei ", " davon ", " alles ", " gemacht "];

    const rueckfrage = (frage, daten, heute) =>
        stichwort_werkzeug(frage) === null && angaben_in(frage, daten, heute).size === 0 && enthaelt(frage, RUECKBEZUG);

    function antworten(frage, daten, heute, gedaechtnis = {}) {
        if (!BEREICHE.some(b => Object.values(daten[b]).some(l => l.length))) {
            return "Es sind noch keine Ausgaben eingetragen. Trag erst etwas ein, dann kann ich rechnen.";
        }
        const original = frage;
        frage = vereinfachen(frage);
        if (gedaechtnis.werkzeug && (nur_details(frage) || rueckfrage(frage, daten, heute))) {
            return gedaechtnis.werkzeug(gedaechtnis.frage + "details ", daten, heute);
        }
        if (gedaechtnis.werkzeug && nur_kurz(frage)) {
            const werkzeug = gedaechtnis.werkzeug;
            const alte_frage = " " + gedaechtnis.frage.split(" ").filter(w => w && !enthaelt(` ${w} `, DETAIL_WOERTER)).join(" ") + " ";
            const antwort = werkzeug(alte_frage, daten, heute);
            return KURZ.includes(werkzeug) && antwort.includes("\n- ") ? kuerzen(antwort) : antwort;
        }
        let werkzeug = werkzeug_fuer(frage, daten), hinweis = "";

        const ohne_stichwort = stichwort_werkzeug(frage) === null;
        const ergaenzt = ohne_stichwort ? ergaenzen(frage, daten, heute, gedaechtnis) : null;
        if (ergaenzt) {
            [frage, werkzeug] = ergaenzt;
        } else if ((werkzeug === antwort_ausgaben || werkzeug === antwort_reisen) && bleibt_bei_reise(frage, daten, heute, gedaechtnis)) {
            if (werkzeug === antwort_ausgaben) hinweis = "\nMeinst du den Alltag? Dann schreib „diesen Monat“ dazu.";
            frage += "urlaub " + laender_in(gedaechtnis.frage, daten).map(l => vereinfachen(l).trim()).join(" ") + " ";
            werkzeug = antwort_reisen;
        } else if (ohne_stichwort) {
            frage = zeit_mitnehmen(frage, werkzeug, daten, heute, gedaechtnis);
        }

        if (werkzeug === null) return NICHT_VERSTANDEN;
        if (![antwort_hilfe, antwort_gruss, antwort_danke].includes(werkzeug)) Object.assign(gedaechtnis, {frage, werkzeug});
        let antwort = werkzeug(frage, daten, heute);
        for (const [wort] of original.matchAll(/[\p{L}\p{N}_]+/gu)) {       // „kuechengeraete“ so zeigen, wie du es schreibst
            antwort = ersetzeAlle(antwort, `„${vereinfachen(wort).trim()}“`, `„${wort}“`);
        }
        if (KURZ.includes(werkzeug) && antwort.includes("\n- ") && !will_details(frage, werkzeug)) {
            antwort = kuerzen(antwort);
            if (!gedaechtnis.tipp) {
                hinweis += "\nSchreib „Details“, wenn ich es aufzählen soll.";
                gedaechtnis.tipp = true;
            }
        }
        return antwort + hinweis;
    }

    const nicht_erkannt = antwort => antwort === NICHT_VERSTANDEN || antwort.startsWith("Zu „");

    // Daten aus der App vorbereiten, wie backup_einlesen im Handy-Bot. Gibt eine Fehlermeldung oder "" zurück.
    const LEER = {"Einnahmen": () => [], "Freizeit": () => ({}), "Geplante Ausgaben": () => [], "Haushalt": () => ({}),
                  "Reisen": () => ({}), "ReisenMeta": () => ({}), "Sparen & Investieren": () => [], "Versicherungen": () => []};
    function daten_pruefen(daten) {
        if (daten?.Einstellungen?.gehaltstag === undefined) return "Es fehlt der Gehaltstag in den Einstellungen.";
        for (const [bereich, leer] of Object.entries(LEER)) if (!(bereich in daten)) daten[bereich] = leer();
        daten["Laufende Kosten"] ??= {};
        daten["Laufende Kosten"].fix ??= [];
        return "";
    }

    // heute aus einem JavaScript-Datum (Ortszeit) → Tageszahl
    const heute_aus = jsDatum => datum(jsDatum.getFullYear(), jsDatum.getMonth() + 1, jsDatum.getDate());

    global.KostenBot = Object.freeze({antworten, nicht_erkannt, daten_pruefen, heute_aus, datum,
                                      intern: {vereinfachen, betrag_aus, zieldatum_aus, werkzeug_fuer, euro, aehnlichkeit}});
})(typeof window !== "undefined" ? window : globalThis);
