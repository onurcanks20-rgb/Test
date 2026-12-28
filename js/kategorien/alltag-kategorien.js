Kostentracker.module({
    id: "js/kategorien/alltag-kategorien.js",
    dependencies: ["alltagCategoryIcon", "escapeHtml", "setQuickCategory", "speichern"],
    session: [],
    read: ["Einstellungen"],
    write: ["Einstellungen"],
    replace: false
}, (context, d) => {
    "use strict";
    // EINE Liste der Haushalt-/Freizeit-Kategorien für die ganze App (vorher an 6 Stellen fest im Code).
    // Gespeichert in Einstellungen.alltagKategorien = {haushalt:[...], freizeit:[...]}.
    // Fehlt sie, gelten die Standardkategorien. "Sonstiges" ist immer dabei und steht immer am Ende.

    const STANDARD = {
        haushalt: ["Einkauf", "Tanken", "Drogerie", "Sonstiges"],
        freizeit: ["Essen / Trinken", "Aktivität", "Geschenke", "Sonstiges"]
    };
    const SONSTIGES = "Sonstiges";
    const MAX_LAENGE = 30;
    const PREFIX = { haushalt: "haus", freizeit: "freizeit" };   // Präfix der HTML-IDs (hausKategorieGrid …)

    // "haus", "Haushalt", "haushalt" → "haushalt"; "Freizeit" → "freizeit"; sonst null
    function bereichSchluessel(bereich) {
        const wert = String(bereich || "").toLocaleLowerCase("de-DE");
        if (wert === "haus" || wert === "haushalt") return "haushalt";
        if (wert === "freizeit") return "freizeit";
        return null;
    }

    const gleich = (a, b) => a.toLocaleLowerCase("de-DE") === b.toLocaleLowerCase("de-DE");

    function alltagKategorien(bereich) {
        const schluessel = bereichSchluessel(bereich);
        if (!schluessel) return [];
        const gespeichert = context.repository.view.Einstellungen?.alltagKategorien?.[schluessel];
        const quelle = Array.isArray(gespeichert) ? gespeichert : STANDARD[schluessel];
        const liste = [];
        for (const name of quelle) {
            if (typeof name !== "string" || !name.trim() || name === SONSTIGES) continue;
            if (!liste.some(vorhanden => gleich(vorhanden, name))) liste.push(name);
        }
        return [...liste, SONSTIGES];   // immer eine neue, einfache Liste (kein Zugriff auf die gespeicherte)
    }

    function nameAufraeumen(name) {
        const sauber = String(name ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
        return sauber ? sauber.charAt(0).toLocaleUpperCase("de-DE") + sauber.slice(1) : "";
    }

    // Legt eine Kategorie an. Gibt es sie schon (Groß-/Kleinschreibung egal), wird die vorhandene zurückgegeben.
    function alltagKategorieHinzufuegen(bereich, name) {
        const schluessel = bereichSchluessel(bereich);
        const neu = nameAufraeumen(name);
        if (!schluessel) throw new Error("Unbekannter Bereich.");
        if (!neu) throw new Error("Bitte einen Namen eingeben.");
        if (neu.length > MAX_LAENGE) throw new Error(`Der Name darf höchstens ${MAX_LAENGE} Zeichen lang sein.`);
        const liste = alltagKategorien(schluessel);
        const vorhanden = liste.find(k => gleich(k, neu));
        if (vorhanden) return { name: vorhanden, neu: false };

        const einstellungen = context.repository.view.Einstellungen;
        const vorher = einstellungen.alltagKategorien;
        einstellungen.alltagKategorien = {
            haushalt: alltagKategorien("haushalt"),
            freizeit: alltagKategorien("freizeit"),
            [schluessel]: [...liste.slice(0, -1), neu, SONSTIGES]
        };
        if (d.speichern() === false) {
            einstellungen.alltagKategorien = vorher;   // nichts halb Gespeichertes stehen lassen
            throw new Error("Die Kategorie konnte nicht gespeichert werden. Bitte erneut versuchen.");
        }
        return { name: neu, neu: true };
    }

    // Baut die Kategorie-Knöpfe im Formular "…ausgabe hinzufügen" aus der Liste neu auf.
    function renderAlltagKategorieGrid(bereich) {
        const schluessel = bereichSchluessel(bereich);
        if (!schluessel) return;
        const prefix = PREFIX[schluessel];
        const grid = document.getElementById(prefix + "KategorieGrid");
        if (!grid) return;
        const ausgewaehlt = document.getElementById(prefix + "Kategorie")?.value;
        const knoepfe = alltagKategorien(schluessel).map(name => {
            const knopf = document.createElement("button");
            knopf.type = "button";
            knopf.className = "quick-category-btn" + (name === ausgewaehlt ? " selected" : "");
            knopf.dataset.category = name;
            knopf.innerHTML = `${d.alltagCategoryIcon(name)}<span>${d.escapeHtml(name)}</span>`;
            knopf.addEventListener("click", () => d.setQuickCategory(prefix, name, knopf));
            return knopf;
        });
        // Bewusst OHNE data-category: so taucht "Neue Kategorie" nicht bei den Startseiten-Favoriten auf.
        const neuKnopf = document.createElement("button");
        neuKnopf.type = "button";
        neuKnopf.className = "quick-category-btn quick-category-neu";
        neuKnopf.innerHTML = `<svg class="alltag-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#alltag-plus"></use></svg><span>Neue Kategorie</span>`;
        neuKnopf.addEventListener("click", () => neueAlltagKategorie(schluessel));
        grid.replaceChildren(...knoepfe, neuKnopf);
    }

    function neueAlltagKategorie(bereich) {
        const schluessel = bereichSchluessel(bereich);
        if (!schluessel) return;
        const eingabe = prompt(schluessel === "haushalt" ? "Neue Haushalts-Kategorie" : "Neue Freizeit-Kategorie");
        if (eingabe === null) return;   // Abbrechen
        try {
            const ergebnis = alltagKategorieHinzufuegen(schluessel, eingabe);
            renderAlltagKategorieGrid(schluessel);
            const prefix = PREFIX[schluessel];
            const knopf = document.querySelector(`#${prefix}KategorieGrid [data-category="${CSS.escape(ergebnis.name)}"]`);
            d.setQuickCategory(prefix, ergebnis.name, knopf);
        } catch (fehler) {
            alert(fehler.message);
        }
    }

    return { alltagKategorien, alltagKategorieHinzufuegen, renderAlltagKategorieGrid, neueAlltagKategorie };
});
