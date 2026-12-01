# Baseline dashboard web

Baseline locale del 1 dicembre 2026, branch `feat/water-consumption-foundation`,
commit `ad83670`: `web/` è il riferimento di parità e resta operativa.

- `npm test`: 12 file di test passati; `app.test.js` è vuoto, quindi questo
  risultato non verifica da solo il comportamento completo della pagina.
- `npm run build` con configurazione pubblica di esempio: riuscita.
- Test esistenti: dominio, luoghi e inventario, oggetti e mappa, permessi,
  edifici, revisione, XLSX, modello del complesso e server locale. Vanno
  mantenuti o sostituiti con verifiche equivalenti durante la migrazione.

## Checklist di confronto

- [ ] Accesso, inviti, scadenza, uscita e mancata persistenza della sessione.
- [ ] Progetti, ruoli e permessi; cambio rapido senza risposte obsolete.
- [ ] Oggetti: ricerca, luoghi, categorie, archiviati, scheda, foto, mappa e storico.
- [ ] Consumi: edificio, appartamento, periodo e tipo, totali, tabella e grafico.
- [ ] Modello: dati `site_model` esistenti, edifici e garage, tastiera e fallback WebGL.
- [ ] Importazione XLSX e revisione: limiti, bozze, retry, allegati, conflitti e conferma.
- [ ] Edifici, membri, inviti, funzionalità e analisi inventario.
- [ ] Errori, caricamento, stati vuoti, accessibilità e layout telefono/desktop.
- [ ] Confronto con dati fittizi e account di prova per tutti i ruoli.

La parità non è ancora verificata. La baseline automatica non sostituisce i
collaudi con Supabase di prova e i confronti visivi e funzionali previsti dal piano.

## Stato della migrazione

- La revisione React consente di controllare le righe e pubblicare tramite
  `confirm_water_import_reviewed`; una modifica della bozza richiede un nuovo
  controllo e il database verifica la versione effettivamente pubblicata.
- La nuova dashboard consente creazione e modifica dei progetti. I pannelli
  esistenti di membri, permessi e condomini sono integrati temporaneamente:
  sono accessibili dalla nuova interfaccia ma non ancora riscritti in React.
- Restano da verificare end-to-end con dati di prova la pubblicazione, le
  modifiche amministrative, la matrice dei ruoli e i casi di errore o conflitto.
