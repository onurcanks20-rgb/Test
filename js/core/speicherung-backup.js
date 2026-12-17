Kostentracker.module({
  "id": "js/core/speicherung-backup.js",
  "dependencies": [
    "clearUndoDelete",
    "renderHomeUebersicht",
    "scheduleTestServerSync"
  ],
  "session": [
    "STANDARD_DATEN"
  ],
  "read": [
    "*"
  ],
  "write": [
    "*"
  ],
  "replace": true
}, (context, dependencies) => {
"use strict";
// Kostentracker Test: js/core/speicherung-backup.js
// Privater Modulbereich; Zugriffe ausschließlich über die deklarierten Dienstschnittstellen.

        function ladeDaten() {
            try {
                return JSON.parse(context.storage.getItem(context.storage.key)) || context.clone(context.session.STANDARD_DATEN);
            } catch (error) {
                console.error("Gespeicherte Daten konnten nicht gelesen werden:", error);
                return context.clone(context.session.STANDARD_DATEN);
            }
        }

        function speichernOhneHomeRender(showError = true) {
            try {
                const serialized = JSON.stringify(context.repository.view);
                context.storage.setItem(context.storage.key, serialized);
                context.storage.lastSaved = serialized;
                if (typeof dependencies.scheduleTestServerSync === "function") dependencies.scheduleTestServerSync();
                return true;
            } catch (error) {
                context.repository.view = JSON.parse(context.storage.lastSaved);
                console.error("Speichern fehlgeschlagen:", error);
                if (showError) alert("Speichern im Browser ist fehlgeschlagen. Deine Eingabe bleibt stehen. Bitte versuche es erneut. Falls es weiterhin nicht funktioniert, sichere deine Daten als Backup und prüfe den verfügbaren Browserspeicher.");
                return false;
            }
        }

        function speichern() {
            if (!speichernOhneHomeRender()) return false;
            dependencies.renderHomeUebersicht();
            return true;
        }

        async function deleteAllAppEntries() {
            if (!confirm("Alle Einträge in der gesamten App löschen?\n\nAuch Einnahmen, Fixkosten, Versicherungen, geplante Ausgaben, Spar-/Investitionseinträge und Reiseeinträge werden aus allen Zeiträumen entfernt. Länder, Kategorien, Budgets und Einstellungen bleiben erhalten.\n\nDies kann nur mit einem zuvor gespeicherten Backup rückgängig gemacht werden.")) return;
            const status = document.getElementById("deleteAllEntriesStatus");
            try {
                const cleared = context.clone(context.repository.view);
                // Keep category/country structure and settings; clear entries only.
                for (const area of ["Haushalt", "Freizeit"]) {
                    for (const key of Object.keys(cleared[area] || {})) {
                        if (Array.isArray(cleared[area][key])) cleared[area][key] = [];
                    }
                }
                for (const country of Object.values(cleared.Reisen || {})) {
                    for (const category of Object.keys(country || {})) {
                        if (Array.isArray(country[category])) country[category] = [];
                    }
                }
                for (const area of ["Versicherungen", "Einnahmen", "Geplante Ausgaben", "Sparen & Investieren"]) cleared[area] = [];
                for (const key of Object.keys(cleared["Laufende Kosten"] || {})) {
                    if (Array.isArray(cleared["Laufende Kosten"][key])) cleared["Laufende Kosten"][key] = [];
                }
                // Commit before replacing the in-memory data, so storage failure loses nothing.
                await context.storage.database.replace(cleared);
                context.repository.view = cleared;
                context.storage.lastSaved = JSON.stringify(cleared);
                dependencies.scheduleTestServerSync();
                dependencies.clearUndoDelete();
            } catch (error) {
                if (status) status.textContent = "Die Einträge konnten nicht gelöscht werden. Deine Daten bleiben erhalten.";
                return;
            }
            if (status) status.textContent = "Alle Einträge wurden gelöscht. Länder, Kategorien, Budgets und Einstellungen bleiben erhalten.";
        }

        // Reise-Schlüssel; alles andere zählt zum Alltag.
        const REISE_SCHLUESSEL = ["Reisen", "ReisenMeta"];

        function backupDateiname(teil = "alles") {
            const d = new Date();
            const pad = n => String(n).padStart(2, "0");
            const zusatz = teil === "alles" ? "" : `${teil}-`;
            return `kostentracker-backup-${zusatz}${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
        }

        // Liefert nur den gewünschten Teil der Daten (alles / alltag / reisen).
        function datenFuerTeil(alleDaten, teil) {
            if (teil === "alles") return alleDaten;
            const ergebnis = {};
            for (const [schluessel, wert] of Object.entries(alleDaten)) {
                const istReise = REISE_SCHLUESSEL.includes(schluessel);
                if ((teil === "reisen") === istReise) ergebnis[schluessel] = wert;
            }
            return ergebnis;
        }

        function setBackupStatus(text) {
            const el = document.getElementById("backupStatus");
            if (el) el.textContent = text || "";
        }

        async function exportBackup(modus) {
            // Ohne Modus (Button "Datei exportieren"): erst fragen, was gesichert werden soll.
            if (!modus) {
                const dialog = document.getElementById("backupAuswahlDialog");
                if (dialog?.showModal) { dialog.showModal(); return; }
                modus = "alles";
            }

            const payload = {
                app: "Kostentracker",
                version: 1,
                teil: modus,
                erstelltAm: new Date().toISOString(),
                daten: datenFuerTeil(context.repository.view, modus)
            };

            const json = JSON.stringify(payload, null, 2);
            const file = new File([json], backupDateiname(modus), { type: "application/json" });

            try {
                if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
                    await navigator.share({
                        title: "Kostentracker Backup",
                        text: "Backup meiner Kostentracker-Daten",
                        files: [file]
                    });
                    setBackupStatus("Backup wurde zum Sichern bereitgestellt.");
                    return;
                }
            } catch (error) {
                if (error?.name === "AbortError") return;
                console.warn("Teilen des Backups fehlgeschlagen:", error);
            }

            const url = URL.createObjectURL(file);
            const a = document.createElement("a");
            a.href = url;
            a.download = file.name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setBackupStatus("Backup wurde heruntergeladen.");
        }

        function istGueltigesBackup(obj) {
            const kandidat = obj?.daten ?? obj;
            const teil = ["alltag", "reisen"].includes(obj?.teil) ? obj.teil : "alles";
            const istObjekt = x => x && typeof x === "object" && !Array.isArray(x);
            if (!istObjekt(kandidat)) return false;
            if (teil === "reisen") return istObjekt(kandidat.Reisen);
            if (teil === "alltag") {
                return Array.isArray(kandidat.Versicherungen) &&
                    istObjekt(kandidat.Haushalt) && istObjekt(kandidat["Laufende Kosten"]);
            }
            return kandidat.Reisen && typeof kandidat.Reisen === "object" &&
                Array.isArray(kandidat.Versicherungen) &&
                kandidat.Haushalt && typeof kandidat.Haushalt === "object" &&
                kandidat["Laufende Kosten"] && typeof kandidat["Laufende Kosten"] === "object";
        }

        async function importBackup(event) {
            const input = event?.target;
            const file = input?.files?.[0];
            if (!file) return;

            try {
                const text = await file.text();
                const parsed = JSON.parse(text);

                if (!istGueltigesBackup(parsed)) {
                    throw new Error("Ungültige Backup-Datei");
                }

                const teil = ["alltag", "reisen"].includes(parsed?.teil) ? parsed.teil : "alles";
                const frage = {
                    alles: "Backup wiederherstellen? Deine aktuell gespeicherten Daten werden dadurch ersetzt.",
                    alltag: "Alltags-Backup wiederherstellen? Deine Alltagsdaten werden ersetzt, deine Reisen bleiben erhalten.",
                    reisen: "Reise-Backup wiederherstellen? Deine Reisen werden ersetzt, deine Alltagsdaten bleiben erhalten."
                }[teil] ?? "Backup wiederherstellen?";
                if (!confirm(frage)) {
                    input.value = "";
                    return;
                }

                const dateiDaten = parsed.daten ?? parsed;
                let neueDaten = dateiDaten;
                if (teil !== "alles") {
                    // Nur den Teil aus der Datei übernehmen, den Rest aus dem aktuellen Stand behalten.
                    const behalten = datenFuerTeil(context.repository.view, teil === "alltag" ? "reisen" : "alltag");
                    neueDaten = { ...behalten, ...datenFuerTeil(dateiDaten, teil) };
                }
                await context.storage.database.replace(neueDaten);
                context.repository.view = neueDaten;
                context.storage.lastSaved = JSON.stringify(neueDaten);
                dependencies.scheduleTestServerSync();
                dependencies.clearUndoDelete();
                setBackupStatus("Backup wurde wiederhergestellt. Die App wird neu geladen …");
                setTimeout(() => location.reload(), 400);
            } catch (error) {
                console.error("Backup-Import fehlgeschlagen:", error);
                alert("Die Backup-Datei konnte nicht gelesen werden. Bitte wähle ein gültiges Kostentracker-Backup aus.");
                setBackupStatus("Backup konnte nicht wiederhergestellt werden.");
            } finally {
                if (input) input.value = "";
            }
        }

        function addItem(liste, item) {

            if (!Array.isArray(liste)) {
                console.error("❌ KEIN ARRAY:", liste);
                return;
            }

            liste.push(item);
            return speichern();
        }


return { ladeDaten, speichernOhneHomeRender, speichern, deleteAllAppEntries, backupDateiname, setBackupStatus, exportBackup, istGueltigesBackup, importBackup, addItem };
});
