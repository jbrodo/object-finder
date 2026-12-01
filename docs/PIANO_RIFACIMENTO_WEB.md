# Piano di rifacimento della dashboard web

## Obiettivo

Rifare la dashboard web con **React, Vite, TypeScript, shadcn/ui, Three.js e Bun**,
mantenendo le funzionalità esistenti, i dati e i permessi Supabase.

La prima versione deve raggiungere la **parità funzionale** con la dashboard attuale:
il cambio di tecnologia non deve introdurre nuove funzioni né alterare i flussi
esistenti. L'interfaccia può essere ripulita, ma struttura, contenuti e comportamento
devono rimanere riconoscibili e coerenti con [PRODUCT.md](../PRODUCT.md).

### Decisioni già prese

- La dashboard rimane **locale**: non sarà pubblicata né distribuita tramite hosting.
- Il server di sviluppo e quello usato per provare la build devono essere accessibili
  solo tramite loopback, ad esempio `127.0.0.1`, salvo una futura decisione esplicita.
- Il nuovo frontend usa TypeScript.
- I modelli tridimensionali del complesso sono visualizzati con Three.js.
- La dashboard continua a collegarsi a Supabase: esecuzione locale non significa
  funzionamento offline.

### Fuori ambito

- Modifiche al database, alle policy o all'app Android.
- Creazione o modifica degli oggetti dal web, oggi in sola lettura.
- OCR avviato dal browser.
- Nuovo editor 3D del complesso.
- Invio automatico degli inviti dal web.
- Accesso offline o sessione persistente oltre la vita della scheda.
- Redesign sostanziale o nuove funzionalità.

Eventuali differenze funzionali o problemi preesistenti scoperti durante la migrazione
vanno documentati e valutati separatamente.

## Situazione attuale

La dashboard in [web/](../web/) è un'app statica in JavaScript, senza framework,
collegata direttamente a Supabase. Comprende:

- accesso e selezione del progetto;
- consultazione oggetti, mappa, foto e storico;
- consumi d'acqua, filtri, grafico e modello isometrico del complesso;
- importazione Excel e revisione delle bozze;
- gestione edifici, membri e permessi;
- analisi dell'inventario.

Parte della logica è già separata dall'interfaccia: per esempio
[review-domain.js](../web/review-domain.js), [xlsx.js](../web/xlsx.js) e
[site-model.js](../web/site-model.js). Conviene riutilizzare inizialmente le parti
indipendenti dalla rappresentazione, verificando i confini tra logica e DOM, invece di
riscriverle tutte insieme. La visualizzazione del complesso oggi è un SVG isometrico:
il passaggio a Three.js ne richiede una nuova rappresentazione.

Il comportamento attuale e i relativi limiti sono descritti anche in
[PIANO_CONSUMI_ACQUA.md](./PIANO_CONSUMI_ACQUA.md). La CI web attuale si trova in
[web.yml](../.github/workflows/web.yml).

## Scelte tecniche

| Area | Scelta |
| --- | --- |
| Interfaccia | React con componenti funzionali |
| Build | Vite |
| Linguaggio | TypeScript; migrazione progressiva della logica riutilizzata |
| Package manager | Bun, con lockfile versionato |
| Componenti | shadcn/ui, personalizzati in base all'interfaccia esistente |
| Stili | Tailwind CSS e variabili di tema |
| Mappe | Leaflet e OpenStreetMap, mantenendo il comportamento attuale |
| Modelli 3D | Three.js, integrato in React e compatibile con i dati `site_model` esistenti |
| Dati | API Supabase, Storage e RPC esistenti |
| Test | Test unitari e di componenti; test browser per i flussi principali |
| Esecuzione | Solo locale, senza pubblicazione |

La scelta delle librerie di test specifiche è parte della fase di fondazione; evitare
dipendenze aggiuntive non necessarie. Le librerie e i componenti vanno installati e
versionati in modo riproducibile.

### Autenticazione e sicurezza

- Conservare la sessione nella sessionStorage della scheda, così un refresh non richiede
  un nuovo accesso; eliminarla al logout o alla scadenza, senza conservarla oltre la
  chiusura della scheda. Non memorizzare la password.
- Se si adotta il client ufficiale Supabase, configurarlo in modo che non introduca
  persistenza oltre la scheda o refresh automatico non previsti.
- Usare solo URL e chiave pubblica anon/publishable nel frontend. Non inserire mai
  `service_role`, secret key o altre credenziali privilegiate.
- Le policy RLS e le RPC restano responsabili dell'autorizzazione effettiva: nascondere
  un pulsante non sostituisce un controllo server.
- La configurazione locale non va commessa; aggiornare le regole di
  [.gitignore](../.gitignore) per i nuovi percorsi, mantenendo quelle esistenti finché
  servono.

### Interfaccia e accessibilità

- Conservare la lingua italiana e i principi di prodotto esistenti.
- Usare shadcn/ui come base, non come un nuovo design imposto all'app.
- Mantenere testi chiari, focus visibile, etichette, navigazione da tastiera e
  dimensioni dei controlli adatte anche al telefono.
- Conservare gli stati di caricamento, vuoto, errore e conferma delle operazioni.

### Modello tridimensionale

- Mantenere il formato JSON `site_model` esistente e la relativa validazione, senza
  richiedere modifiche al database o conversioni dei modelli già salvati.
- Generare la scena Three.js dai dati esistenti: lotto, edifici, tetti, vialetti,
  rampa, autorimessa, corsie e locali. Conservare il collegamento tra edificio e
  sezione degli appartamenti.
- Usare inizialmente una vista isometrica, preservando selezione degli edifici e
  passaggio al piano garage. Non introdurre un editor 3D o nuovi controlli di
  navigazione come requisito implicito.
- Mantenere un'alternativa accessibile da tastiera per selezionare edifici e piano;
  il contenuto e la selezione non devono dipendere soltanto dal canvas.
- Gestire ridimensionamento e smontaggio della scena, liberando renderer, geometrie,
  materiali e listener. Se WebGL non è disponibile, mostrare un messaggio esplicito
  senza bloccare la consultazione dei consumi.

## Strategia di migrazione

Sviluppare la nuova app **in parallelo a quella attuale**, inizialmente in una directory
separata, ad esempio `web-next/`.

1. L'app attuale rimane utilizzabile e costituisce il riferimento.
2. Migrare prima le funzioni pure e i servizi, poi le singole schermate.
3. Confrontare ogni schermata con l'originale e verificarla prima di procedere.
4. Sostituire la dashboard solo dopo il completamento dei criteri di accettazione.
5. Mantenere disponibile la versione precedente per un eventuale ripristino.

Non è prevista alcuna migrazione del database: entrambe le versioni usano gli stessi
contratti API, le stesse RPC e le stesse policy.

## Fasi di lavoro

### Fase 0 — Baseline e inventario

**Attività**

- Eseguire i test e la build attuali e registrare eventuali problemi già presenti.
- Catalogare schermate, azioni, ruoli, stati di errore e differenze mobile/desktop.
- Preparare dati di prova non sensibili: progetti, ruoli, oggetti, edifici, consumi e
  bozze.
- Identificare i test esistenti da mantenere e quelli legati direttamente al DOM
  attuale.
- Definire una checklist di confronto tra versione precedente e nuova.

**Completata quando:** la baseline è registrata e la checklist di parità è verificabile.

### Fase 1 — Fondazioni

**Attività**

- Creare il progetto React/Vite con Bun e TypeScript.
- Configurare shadcn/ui, Tailwind, lint, type-check e test.
- Definire una struttura semplice per funzionalità, componenti condivisi, servizi e tipi.
- Configurare URL e chiave pubblica Supabase senza inserire credenziali privilegiate.
- Preparare shell responsive, navigazione, stati di caricamento, errore e vuoto.
- Configurare l'ascolto su loopback per sviluppo e anteprima della build.
- Aggiornare CI e documentazione dei comandi locali.

**Completata quando:** installazione riproducibile, test, type-check e build passano in
locale e in CI.

### Fase 2 — Autenticazione, progetti e permessi

**Attività**

- Migrare login, logout e gestione della sessione della scheda.
- Conservare l'accettazione degli inviti al login.
- Caricare progetti, ruoli, funzionalità e permessi.
- Conservare la selezione dell'ultima sezione per progetto.
- Impedire che risposte tardive di un progetto precedente aggiornino quello corrente.
- Mantenere i controlli di accesso server esistenti.

**Verifiche:** login errato, token scaduto, logout fallito lato server, cambio rapido
di progetto, funzioni disabilitate e ruoli differenti.

### Fase 3 — Oggetti e mappe

**Attività**

- Migrare elenco, ricerca, filtri per luogo e categoria e visualizzazione degli
  archiviati.
- Migrare scheda oggetto con posizione, prestito, foto, note e storico.
- Integrare Leaflet con inizializzazione e pulizia corrette nel ciclo di vita React.
- Conservare navigazione verso le coordinate e attribuzione OpenStreetMap.
- Verificare foto private e stati senza GPS o senza foto.

**Completata quando:** la consultazione è equivalente all'attuale su desktop e telefono,
senza introdurre modifiche agli oggetti.

### Fase 4 — Consumi e modello del complesso

**Attività**

- Migrare selezione edificio, filtri, tabella, ordinamento, riepilogo e grafico.
- Conservare formattazione italiana, calcoli e visibilità delle fonti.
- Ricreare il modello del complesso con Three.js, inclusi piano garage e selezione
  edifici, mantenendo la vista isometrica come riferimento iniziale.
- Conservare la compatibilità con il JSON `site_model` e il comportamento in assenza
  della relativa migrazione.
- Mantenere il limite attuale di caricamento e gli errori espliciti quando viene
  superato.

**Verifiche:** confrontare totali e righe usando gli stessi dati sull'app attuale;
confrontare geometrie e selezioni del modello, provare filtri e selezione via mouse e
tastiera, ridimensionamento, smontaggio e assenza di WebGL.

### Fase 5 — Importazione e revisione

Questa è la fase a maggior rischio: va migrata per sotto-flussi, non come un'unica
schermata.

1. Elenco bozze e relativi permessi.
2. Lettura XLSX nel browser e scelta dei fogli.
3. Avvisi, fogli esclusi e conferma esplicita.
4. Creazione della bozza con identificativo stabile per gestire risposte perse.
5. Associazione di appartamenti e periodi.
6. Modifica, esclusione, annullamento e controllo delle righe.
7. Allegati, anteprima e download dei documenti consentiti.
8. Conferma finale tramite la RPC esistente.
9. Avvisi per modifiche non salvate, operazioni in corso e conflitti.

**Invarianti da mantenere**

- Nessun dato importato diventa ufficiale senza revisione e conferma.
- Le bozze altrui restano in sola lettura per gli utenti autorizzati a vederle.
- La conferma richiede i permessi attuali ed è verificata dal database.
- Un tentativo ripetuto dopo una risposta persa non deve creare una bozza duplicata.
- Restano invariati i limiti e i formati attuali: file fino a 6 MiB e massimo 1.000
  righe per la creazione della bozza.
- Un documento registrato ma non disponibile nello Storage deve essere segnalato
  chiaramente; la pulizia dei riferimenti orfani non è inclusa nel rifacimento.

### Fase 6 — Edifici, membri e analisi inventario

**Attività**

- Migrare gestione edifici, coordinate, ricerca indirizzo e anteprima del modello JSON.
- Migrare membri, ruoli, inviti, revoca e rinnovo.
- Conservare il messaggio da copiare per gli inviti quando l'email automatica non è
  disponibile.
- Migrare attivazione delle funzionalità e permessi per membro.
- Migrare analisi inventario, inclusi i luoghi annidati.

**Verifiche:** matrice ruoli/permessi, accessi negati dal server, aggiornamenti
concorrenti ed errori di rete.

### Fase 7 — Collaudo e consegna locale

**Attività**

- Eseguire test automatici e confronto funzionale con la versione precedente.
- Verificare navigazione da tastiera, focus, etichette, errori e layout mobile.
- Eseguire test end-to-end con un ambiente Supabase di prova e account con ruoli
  differenti.
- Preparare build statica, comandi di avvio locale e istruzioni di ripristino.
- Provare i flussi con dati rappresentativi prima del passaggio definitivo.

**Completata quando:** i criteri di accettazione sono soddisfatti e le eventuali
differenze sono state approvate.

## Piano dei test

| Livello | Cosa verificare |
| --- | --- |
| Unitari | Calcoli consumi, filtri, luoghi annidati, permessi, parser XLSX, geometria e validazione del modello |
| Componenti | Form, stati di caricamento ed errore, conferme, navigazione e modifiche non salvate |
| Integrazione | Contratti REST/RPC, paginazione, Storage, sessione e gestione errori |
| Browser end-to-end | Login → progetto → oggetti; consumi → filtri e modello 3D; importazione → revisione → conferma; gestione membri |
| Regressione permessi | Owner, admin, editor, viewer e tracker; funzionalità abilitate e disabilitate |
| Manuali | Desktop e telefono, tastiera, mappa, modello isometrico e documenti reali autorizzati |

I test esistenti vanno mantenuti o sostituiti con verifiche equivalenti. Per i test
automatizzati usare dati fittizi, non documenti reali o credenziali privilegiate.

## Consegna e ripristino

1. Avviare la nuova versione localmente con la configurazione Supabase appropriata.
2. Verificare build, login, permessi, importazione e visualizzazione dei dati.
3. Approvare il confronto con la dashboard attuale.
4. Adottare la nuova versione, mantenendo disponibile quella precedente.
5. In caso di problemi, ripristinare la versione precedente senza modificare il database.

Le preferenze salvate in `localStorage` sono legate all'**origine del sito**: se cambia
host o porta, non saranno automaticamente disponibili. Anche la sessione della scheda
non viene condivisa automaticamente tra origini diverse.

La guida locale deve descrivere installazione con Bun, configurazione pubblica,
avvio, test, build, anteprima locale e ripristino. Nessun passaggio richiede
pubblicazione o hosting pubblico.

## Criteri di accettazione

Il rifacimento è pronto quando:

- tutte le funzionalità attuali concordate sono presenti;
- risultati, calcoli, filtri e permessi coincidono con la versione precedente;
- i flussi di importazione non pubblicano dati non revisionati e non duplicano bozze
  nei casi di retry previsti;
- sessione, logout, errori e modifiche non salvate mantengono il comportamento
  concordato;
- mappe, foto private e modello Three.js funzionano; la consultazione dei consumi
  resta possibile anche senza WebGL;
- test, type-check e build passano in CI;
- le principali operazioni sono utilizzabili da tastiera e su telefono;
- il server locale ascolta solo su loopback per impostazione predefinita;
- esistono istruzioni di avvio, configurazione e ripristino.

## Stima indicativa

| Attività | Ore |
| --- | ---: |
| Setup e fondazioni | 8–12 |
| Login, progetti e permessi | 16–26 |
| Oggetti, filtri e mappa | 18–30 |
| Consumi, grafici e modello Three.js | 36–72 |
| Importazione e revisione | 22–38 |
| Edifici, membri e analisi | 14–24 |
| Test, responsive e consegna locale | 22–38 |
| **Totale** | **136–240** |

Stima preliminare per il rifacimento con modello Three.js: **circa 6.800–19.200 €**,
ipotizzando 50–80 €/ora, IVA esclusa. Rispetto alla stima iniziale comprende 16–40 ore
aggiuntive per la scena 3D, da affinare dopo una prova con i modelli esistenti. Le ore
di baseline e coordinamento sono comprese; eventuali nuovi requisiti o problemi
preesistenti scoperti durante la migrazione vanno valutati a parte. A tempo pieno, la
stima corrisponde indicativamente a 3,5–6 settimane, oltre ai tempi di revisione.

## Punto da concordare

Prima dell'implementazione, confermare quanto l'interfaccia debba essere fedele
all'aspetto attuale: la stima assume una pulizia visiva limitata, non un redesign.
