# Piano: consumi acqua e analisi Object Finder

## Obiettivo e decisioni concordate

Estendere Object Finder con una web app e funzionalità Android per analizzare l'inventario e i
consumi d'acqua, usando gli stessi progetti e account Supabase. I consumi sono legati alla
posizione di un edificio. Ogni progetto deve poter abilitare le funzionalità e attribuire permessi
specifici alle singole utenze.

Le tabelle fotografate contengono consumi di periodo, anche di anni a confronto (ad esempio anno X
e anno X−1). Chi importa controlla e corregge i valori prima di confermarli: l'OCR non pubblica
automaticamente i dati.

Il repository di riferimento `jbrodo/consumi-acqua` contiene un report Streamlit basato su Excel,
con viste per periodo, scala e appartamento, tabelle, minimi e massimi, grafici a linee e a barre.
Include dati di acqua fredda (AFS), acqua calda (ACS), riscaldamento e costi. Prima di riprodurre i
calcoli occorre verificare significato delle colonne e formule del file originale.

## Architettura proposta

- **Web:** applicazione responsive per telefono e computer, con distribuzione prevista su Vercel.
- **Android:** funzionalità integrate nell'app esistente, mantenendo la sua architettura offline-first.
- **Backend comune:** Supabase Auth, Postgres e Storage; gli stessi progetti e utenti dell'inventario.
- **Edificio:** entità proposta con indirizzo e posizione quando disponibili, associabile ai luoghi
  strutturati esistenti. Un luogo non è necessariamente un edificio. La modellazione e l'eventuale
  migrazione dei dati esistenti vanno definite prima dell'implementazione.
- **Provenienza:** ogni valore importato deve poter essere ricondotto al documento e alla riga di
  origine, conservando anche le correzioni e lo stato di verifica.

## Funzionalità e autorizzazioni

Prevedere due livelli distinti:

1. Abilitazione delle funzionalità sul progetto: inventario, analisi inventario, consumi acqua e
   importazione dei documenti, secondo la configurazione scelta.
2. Permessi per membro e funzionalità, ad esempio visualizzare, importare, correggere e amministrare.

I ruoli di progetto esistenti restano la base da cui partire; la matrice definitiva di ruoli,
permessi e valori predefiniti è da definire. Owner e admin potranno gestire le abilitazioni secondo
le autorizzazioni effettivamente previste. Applicare le regole anche a Postgres, Storage e servizi
di elaborazione, con RLS e test: nascondere una funzione nell'interfaccia non limita l'accesso ai
dati. Alcuni membri dello stesso progetto potrebbero non essere autorizzati ai consumi.

## Consumi e dati

Prevedere condomìni o edifici, eventuali scale, unità immobiliari, periodi, documenti importati e
righe confermate. Registrare separatamente il tipo di grandezza, il valore, l'unità di misura e il
periodo a cui si riferisce. I valori delle tabelle indicate sono **consumi di periodo**, non letture
cumulative da sottrarre; altri tipi di dato richiedono una distinzione esplicita.

La consultazione per edificio comprende:

- filtro per periodo, scala e unità immobiliare;
- viste tabellari e grafici per consumi e grandezze autorizzate, con confronto fra periodi;
- minimi, massimi e dettaglio della fonte;
- evidenza di dati mancanti o non confrontabili, senza convertirli in zero;
- esportazione CSV da valutare con gli utenti.

Calcolare confronti e variazioni solo tra grandezze, unità e periodi compatibili. Confermare se
includere fin dalla prima versione anche riscaldamento e costi presenti nel report esistente.

## Importazione e OCR

Excel e foto devono alimentare un processo di revisione comune:

1. Selezionare edificio e file; per Excel scegliere fogli e colonne, per le foto acquisire o caricare
   l'immagine e prepararla, ad esempio correggendo orientamento e ritaglio.
2. Estrarre struttura della tabella, periodi e valori, mantenendo la fonte.
3. Mostrare fonte e dati estratti insieme, con celle modificabili e valori incerti evidenziati.
4. Controllare date, numeri in formato italiano, unità, periodi, duplicati e possibili anomalie.
5. Pubblicare nelle analisi solo le righe confermate da chi importa; consentire anche correzione e
   inserimento manuale quando l'estrazione è incompleta.

Valutare il motore OCR su un campione di foto reali prima di sceglierlo, confrontando ricostruzione
di righe e colonne, accuratezza, costi, tempi e trattamento dei dati. Prevedere documenti in Storage
privato con accesso coerente con le autorizzazioni; definire conservazione ed eliminazione delle
immagini. Il caricamento diretto verso Storage può evitare il passaggio di file grandi attraverso
una funzione Vercel.

### Docling: motore locale scelto

Il confronto sulle fotografie disponibili è documentato in [BENCHMARK_OCR_ACQUA.md](BENCHMARK_OCR_ACQUA.md).
Docling è il motore scelto per la prima integrazione sperimentale; la prova ha evidenziato valori
ambiguamente riconosciuti, quindi è sempre necessaria la revisione dell'operatore.

L'estrattore `backend/scripts/water_docling.py` usa Docling, TableFormer e RapidOCR su CPU, senza
servizi remoti. L'ambiente di prova utilizza Python 3.12 e `docling==2.154.0`; installare prima
PyTorch per CPU e Docling in un ambiente virtuale isolato, quindi scaricare una volta i modelli:

```bash
docling-tools models download layout tableformer rapidocr --output-dir /percorso/privato/modelli-docling
```

Scaricare i modelli richiede rete; l'elaborazione dei documenti è locale e richiede la cartella
dei modelli già disponibili. Preparare una directory privata per gli output e, ad esempio:

```bash
umask 077
python3 backend/scripts/water_docling.py foto.jpg --models /percorso/privato/modelli-docling --rotate 90 > /percorso/privato/candidati.json
```

La rotazione è antioraria; scegliere quella adatta all'immagine. Le colonne stagionali sono
proposte come consumi, mentre letture, importi e riscaldamento non lo sono. Le celle con testo
aggiuntivo rimangono vuote come consumo e conservano il valore originale. Date precise e
associazione all'unità sono da verificare; tutte le righe OCR richiedono revisione. L'estrazione
non salva su Supabase e non invia l'immagine in rete. Documenti, cache e candidati contengono dati
personali: conservarli in percorsi privati.

Le tabelle non riconosciute, le celle unite nelle colonne importanti e le righe senza unità sono
segnalate in `warnings`; `water_stage.py` blocca la creazione della bozza finché esistono avvisi
di tabella, per evitare omissioni silenziose. La riga finale unita viene esclusa se è indicata
esplicitamente come totale o se continua una dicitura `Totali` riconosciuta nella riga precedente;
una riga unita senza tale evidenza resta bloccata. Se Docling accoda `Totali` al codice
dell'ultimo appartamento, il testo originale rimane nella bozza e l'operatore deve controllare
l'associazione. Web e Android non avviano ancora Docling direttamente.

### Unlimited-OCR 2: alternativa valutata

[Unlimited-OCR](https://github.com/baidu/Unlimited-OCR) è il candidato da valutare. Il progetto
documenta Unlimited-OCR 2 con server SGLang e API compatibile con chat completions; l'esempio di
inferenza Transformers è stato provato su NVIDIA A800 da 80 GB. È un esempio documentato, non un
requisito minimo verificato. Web e Android richiederebbero un servizio di inferenza separato; non è
stato verificato il funzionamento su Vercel o sul dispositivo Android. Verificare separatamente
licenza dei pesi, infrastruttura, costi e trattamento dei documenti prima dell'uso effettivo.

È disponibile un client sperimentale per un server Unlimited-OCR-2 **già avviato sulla stessa
macchina** (non installa né avvia il modello):

```bash
python3 backend/scripts/water_ocr.py foto.jpg --endpoint http://127.0.0.1:10000
python3 -m unittest discover -s backend/tests -p 'test_water_*.py'
```

Accetta JPEG o PNG fino a 10 MiB, impedisce proxy e redirect e accetta solo endpoint loopback.
Stampa il testo grezzo sulla console: può contenere dati personali e va protetto. Per sperimentare
l'estrazione di tabelle HTML semplici dall'output (anche dai blocchi grezzi Unlimited-OCR 2):

```bash
python3 backend/scripts/water_ocr.py foto.jpg > testo-ocr.txt
python3 backend/scripts/water_ocr_table.py testo-ocr.txt > candidati-ocr.json
```

L'adattatore riconosce `APPARTAMENTO` o `APP.`, `ANNO` e colonne AFS/ACS, comprese le colonne
`AFS STAGIONE` e `ACS STAGIONE` con sigle come `23/24`. Le fotografie fornite mostrano letture
del contatore, volumi stagionali, costi in euro e riscaldamento: solo i volumi stagionali sono
proposti come consumo. Se è disponibile soltanto una colonna `LETTURA`, il valore originale viene
conservato, ma il consumo rimane vuoto e richiede verifica; non si assume che rappresenti un
consumo del periodo. Importi e riscaldamento non sono consumi d'acqua. Mantiene testo numerico
originale e posizione logica nella tabella; non
deduce date e contrassegna **tutti** i valori OCR da controllare. Salta tabelle con celle unite,
righe disallineate e intestazioni non riconosciute, segnalando il motivo. Non crea righe in
Supabase; i file prodotti possono contenere dati personali. I test usano tabelle sintetiche e
simulano il server. Le due fotografie fornite sono state esaminate visivamente per definire le
intestazioni, ma non sono ancora state elaborate dal modello: servono un server locale funzionante
e una prova reale per misurare riconoscimento, orientamento e qualità delle tabelle.
Le istruzioni upstream richiedono anche codice del modello eseguito con `trust_remote_code`:
verificare provenienza e versione prima di installarlo in un ambiente isolato.

## Analisi inventario

Progettare una sezione filtrabile per progetto, edificio e luogo, con un primo insieme di indicatori:

- oggetti per edificio, luogo, categoria e stato;
- oggetti in prestito e archiviati;
- distribuzione su mappa quando la posizione è disponibile;
- oggetti senza collocazione strutturata.

L'edificio serve ai consumi d'acqua: oggetti e luoghi non lo richiedono e nessuna tabella
dell'inventario vi fa riferimento. L'analisi inventario si fa per luogo (con i luoghi al suo interno)
o sull'intero progetto; se un edificio è collegato a un luogo, il suo nome compare accanto a quel
luogo. Nel web il pannello «Edifici» compare solo con la funzione consumi acqua attiva, e la pagina
parte dalla parte attiva del progetto: i consumi se l'utente li può consultare, altrimenti l'analisi
inventario (senza filtri dei consumi); senza nessuna delle due spiega come attivarle. Inventario e
consumi restano grandezze distinte: eventuali correlazioni richiedono una domanda specifica e dati
adeguati.

## Web e Android

Progettare entrambe le esperienze con lo stesso modello e gli stessi permessi. La web app è adatta
alle tabelle estese e all'amministrazione; Android integra consultazione e acquisizione fotografica
nei flussi esistenti. Stabilire quali operazioni amministrative e quali importazioni Excel offrire
su Android.

Definire quali dati dei consumi siano disponibili offline su Android e come gestire eventuali
modifiche in attesa di sincronizzazione. L'OCR può inizialmente richiedere connessione. Un rilascio
per fasi permette di verificare modello e calcoli sul web prima di completare tutti i flussi Android.

### Prima web app: consultazione

La directory `web/` contiene login con l'account Supabase,
selezione progetto ed edificio, filtri per tipo d'acqua, appartamento e intervallo, e tabella dei
consumi. La tabella indica l'ultima modifica e, per chi ha anche `water/import`, la fonte registrata;
in assenza di permesso o dati la fonte è indicata come non disponibile. I filtri sono applicati ai
dati caricati per l'edificio e non rimuovono il limite attuale di 20.000 righe. Il token resta solo
in memoria; alla scadenza occorre accedere di nuovo. La funzione acqua e il permesso `water/view`
devono essere attivi: la stessa RLS del database rimane responsabile dell'accesso ai dati.

Per provarla in locale, copiare `web/config.example.js` in `web/config.js`, inserire URL e chiave
**pubblica** anon/publishable e avviare `python3 -m http.server 8000 --directory web`; aprire
`http://localhost:8000`. `config.js` è ignorato da Git e non deve contenere service role o secret key.
La configurazione deve puntare a un database su cui siano già state applicate le migrazioni richieste.

Il web ha tre sezioni per progetto, come schede: **Oggetti** (sempre, per ogni membro), **Consumi
d'acqua** e **Analisi inventario** (se attive e concesse); riapre l'ultima scelta per progetto. Gli
oggetti si consultano in sola lettura: elenco con ricerca (nome, note, luogo, prestito) e filtri per
luogo (con i luoghi interni) e categoria, mappa dei punti GPS, e scheda con «Dove si trova» per primo
(percorso del luogo, descrizione, GPS con precisione e mappa), prestito, foto dal bucket privato
`object-photos`, note e storico posizioni. Le mappe usano Leaflet 1.9.4 copiato in `web/vendor/leaflet`
e le tessere di OpenStreetMap; la posizione degli edifici si sceglie sulla mappa o cercando l'indirizzo
su Nominatim (solo il testo cercato, al massimo una richiesta al secondo).

In locale si avvia con `cd web && npm run serve` (porta 8000, `PORT=…` per cambiarla): il server
risponde con `Cache-Control: no-store`, così il browser carica sempre i moduli JavaScript aggiornati,
ascolta solo su 127.0.0.1 e serve solo i file di `web/`. `config.js` va creato da `config.example.js`.

Per una futura distribuzione Vercel collegata al repository: impostare Root Directory `web`, Build
Command `npm run build` e Output Directory `dist`, con le variabili pubbliche `PUBLIC_SUPABASE_URL`
e `PUBLIC_SUPABASE_ANON_KEY`. La build incorpora questi valori nel sito visibile ai visitatori:
non usare credenziali privilegiate. Non è ancora stata effettuata una distribuzione né una prova
end-to-end con Supabase reale. L'interfaccia permette di gestire gli edifici (con i consumi attivi),
abilitare le funzioni e assegnare i permessi ai membri (owner/admin); mostra un grafico per
appartamento e una prima analisi inventario per luogo o per l'intero progetto. L'analisi inventario richiede la relativa
funzione attiva e il permesso `inventory_analytics/view`.

Il pannello «Membri e permessi» (owner/admin) gestisce anche i membri del progetto con le stesse
RPC dell'app Android (migration 004, 007, 013): cambio di ruolo e rimozione (`add_project_member`,
`remove_project_member`; il proprietario e il proprio account restano in sola lettura), aggiunta per
email (`invite_project_member`: l'account esistente entra subito, altrimenti nasce un invito di 30
giorni), rinnovo e revoca degli inviti in attesa. Dopo un invito il web prova la Edge Function
`send-invite`; la funzione non risponde alle richieste CORS del browser, quindi oggi il web mostra
il messaggio da copiare e mandare a mano. Al login il web chiama `accept_my_invites`, come Android:
gli inviti diventano membership solo per email confermate. Rimuovere un membro elimina anche i suoi
permessi sulle funzioni (vincolo `on delete cascade`). Verificato su PostgREST reale: ruoli, aggiunta,
invito con rinnovo, rimozione (RPC `void` → 204), rifiuto 42501 per un editor, accettazione solo
dopo la conferma dell'email.

La revisione web elenca le bozze già create per l'edificio: chi le ha create può correggere ogni
riga, creare gli appartamenti mancanti (con `water/edit`), escludere righe e contrassegnarle come
controllate. La conferma richiede `water/view`, `water/import` e `water/edit`; gli altri membri
autorizzati alle importazioni vedono le bozze altrui in sola lettura. La migration 022 verifica
atomicamente che i valori confermati siano quelli revisionati, anche se un'altra scheda li modifica.
La migration 023 aggiunge un bucket privato Supabase per documenti fino a 6 MiB: le immagini JPEG e
PNG possono essere visualizzate nella revisione web; PDF e XLSX possono essere scaricati. Solo i
membri con `water/view` e `water/import` possono consultarli; l'autore della bozza può allegarli
prima della conferma. Le bozze da foto si creano ancora con gli strumenti locali documentati
sotto; la revisione non avvia l'OCR. Un caricamento interrotto dopo
la registrazione del documento può lasciare un riferimento senza file: la schermata segnala che il
documento non è disponibile; la pulizia dei riferimenti orfani resta da implementare.

**Importazione Excel dal web.** In *Importa e rivedi* → *Importa da Excel*, chi ha `water/view` e
`water/import` sceglie un `.xlsx` (massimo 6 MB). Il file viene letto nel browser da `web/xlsx.js`,
porting di `water_xlsx.py` con le stesse intestazioni, regole numeriche e avvisi; un test confronta
i due estrattori sullo stesso file. Prima dell'invio la pagina mostra i fogli riconosciuti (selezionabili),
quelli esclusi con il motivo e il conteggio degli avvisi per riga. Se ci sono fogli esclusi, occorre
dichiarare di averli controllati: a differenza di `water_stage.py`, che rifiuta il file, l'esclusione
è esplicita e visibile. *Crea bozza* chiama `stage_water_candidates` (1–1000 righe, una transazione) e,
se richiesto, allega il file originale. L'identificativo della bozza è generato una volta per file: se
la risposta si perde, il nuovo tentativo usa lo stesso ID e le stesse righe e, se la bozza esiste già,
la apre invece di duplicarla. Appartamenti e date si assegnano poi nella revisione.

**Periodi per sigla.** Nella bozza, *Assegna i periodi* raggruppa le righe per sigla originale
(ad esempio `23/24`, oppure «Senza sigla») e mostra quante non hanno ancora date. Inizio e fine si
inseriscono una volta per gruppo: un'unica richiesta aggiorna tutte le righe di quella sigla nella
bozza, chiedendo conferma se alcune hanno già date diverse. Le righe aggiornate perdono il segno di
controllo, le altre lo mantengono. Le date non vengono dedotte dalla sigla, perché l'inizio della
stagione dipende dal documento.

**Appartamenti per etichetta.** *Collega gli appartamenti* raggruppa le righe per etichetta letta
dal documento e propone, per ciascuna, l'unico appartamento esistente con la stessa etichetta
(ignorando maiuscole e spazi) oppure, con `water/edit`, un nuovo appartamento. Non c'è proposta per
etichette ambigue (più appartamenti con la stessa etichetta in scale diverse), per righe collegate
ad appartamenti diversi e per «Z», segnalato come possibile totale. Un solo pulsante crea gli
appartamenti nuovi in un'unica richiesta (etichette che differiscono solo per maiuscole o spazi ne
creano uno solo) e collega ogni etichetta con un aggiornamento; sostituire collegamenti esistenti
richiede conferma. Se un passaggio fallisce, appartamenti e righe vengono ricaricati dal server.
Verificato anche su PostgREST: senza `water/edit` la creazione è rifiutata (403), un duplicato dà 409.

Il flusso Excel → bozza → periodi per sigla → conferma è stato provato con PostgREST 12 reale su
Postgres con tutte le migrazioni (JWT di prova, `auth.uid()` come in Supabase): bozza creata, nuovo
tentativo senza duplicati, modifica rifiutata (403) a un altro membro, aggiornamento per sigla anche
vuota, date invertite rifiutate dal database, consumi confermati con i periodi assegnati. Storage e
Supabase Auth non erano inclusi; manca ancora una prova sul progetto Supabase reale.

Su Android, Impostazioni → Progetto → Consumi d'acqua apre la consultazione online; gli utenti con
permesso di importazione possono aprire le bozze, correggerle e confermarle, e allegare o mostrare
foto JPEG/PNG. Serve connessione: non è prevista una cache offline dei consumi. L'importazione
automatica da foto/Excel resta separata, e il comportamento su dispositivi reali non è stato ancora
verificato.

## Fasi di realizzazione

**Avvio implementazione:** la migration 018 introduce edifici e un primo meccanismo di funzionalità
opzionali con permessi espliciti per membro. Le funzionalità nuove sono disattivate finché non vengono
abilitate; anche owner e admin devono ricevere il permesso specifico per usarle. Owner e admin possono
gestire abilitazioni e permessi. L'inventario esistente mantiene le proprie policy. Gli edifici sono
visibili ai membri del progetto; eliminare il luogo associato non elimina l'edificio. Le decisioni
sotto restano aperte.

La migration 019 aggiunge unità immobiliari e consumi confermati di acqua fredda e calda in metri
cubi, per intervalli di date, con controllo dei duplicati. La lettura richiede `water/view`, la
creazione e modifica richiedono `water/edit`, l'eliminazione richiede `water/manage`; per modificare
o eliminare righe visibili occorre anche `water/view`. **L'accesso in lettura è per l'intero progetto**, non per singola unità:
non assegnare `water/view` a chi deve vedere soltanto il proprio appartamento finché non sarà
definita e implementata la restrizione per unità. I permessi sono indipendenti: concedere `edit` o
`manage` non concede automaticamente `view`.

La migration 020 aggiunge bozze di importazione e righe modificabili con nome della fonte e
riferimento alla riga. `confirm_water_import` verifica i permessi `view`, `import` ed `edit` e
conferma atomicamente tutte le righe complete, mantenendo il collegamento ai consumi creati. Un
duplicato annulla la conferma; le righe confermate restano immutabili. La migration fornisce solo
la base dati: la conservazione del documento originale è introdotta dalla 023.

È disponibile un primo estrattore locale per il formato Excel del repository di riferimento:

```bash
python3 backend/scripts/water_xlsx.py percorso/al/file.xlsx > candidati.json
python3 -m unittest discover -s backend/tests -p test_water_xlsx.py
```

Produce candidati JSON con unità, tipo acqua, valore, sigla del periodo e cella d'origine. Non invia
dati a Supabase e non crea ancora bozze automaticamente: date iniziali e finali rimangono da assegnare
in revisione, perché sigle come `18-20` non stabiliscono date precise. Le celle con formule vengono
segnalate: l'estrattore legge il valore eventualmente memorizzato nel file, senza ricalcolarlo.
Il JSON può contenere dati dell'edificio: conservarlo in un percorso privato. Le intestazioni
supportate sono `APPARTAMENTO`, `ANNO`, `AFS STAGIONE`, `ACS STAGIONE`, `AFS LETTURA` e
`ACS LETTURA (MC)`. Le colonne `LETTURA` conservano il valore originale ma non precompilano
il consumo, che va verificato; le colonne stagionali hanno priorità. Altri formati devono essere
mappati o supportati in seguito.

La migration 021 e `backend/scripts/water_stage.py` consentono di inviare questi candidati come
**bozza**, senza confermare i consumi. Servono le migration fino alla 021, un progetto e un edificio
esistenti, la funzionalità acqua attiva e i permessi utente `water/view` e `water/import`. Configurare
`SUPABASE_URL`, `SUPABASE_ANON_KEY` (chiave pubblica) e `WATER_USER_ACCESS_TOKEN` (JWT di una
sessione utente) nell'ambiente, senza inserirli nei file o nella cronologia dei comandi:

```bash
python3 backend/scripts/water_stage.py candidati.json --project UUID_PROGETTO --building UUID_EDIFICIO --source-name prospetto.xlsx --source-type xlsx
```

L'invio è atomico, ammette 1–1000 righe e rifiuta il JSON se segnala tabelle o fogli saltati.
L'identificativo della bozza viene mostrato prima della richiesta: se la risposta si interrompe,
verificare l'ID sul server prima di riprovare; `--import-id` permette di riutilizzare lo stesso
UUID senza creare una seconda bozza. Valori e sigle originali restano distinti dai campi da
correggere; unità e date rimangono da assegnare. La revisione grafica e la conservazione del
documento originale non sono ancora implementate. Il client è testato con risposte HTTP simulate;
non è stato verificato contro un'istanza PostgREST reale.

1. **Analisi delle fonti:** esaminare Excel e foto rappresentative; definire campi, periodi, unità,
   regole di calcolo e casi particolari.
2. **Permessi:** concordare una matrice funzionalità × ruolo × operazione, inclusa la visibilità tra
   unità immobiliari.
3. **Dati condivisi:** progettare edifici, associazioni ai luoghi, consumi, importazioni e provenienza;
   realizzare migrazioni, policy e test di isolamento.
4. **Web iniziale:** accesso, edifici, importazione Excel e manuale, dashboard consumi e analisi
   inventario.
5. **Android:** consultazione di edifici, consumi e analisi con permessi coerenti e comportamento
   offline definito.
6. **Prova OCR:** misurare la qualità su foto reali e scegliere il motore.
7. **Importazione fotografica:** revisione e conferma su web e Android.
8. **Verifica e rilascio:** confrontare i dati con gli originali, provare utenti con permessi diversi,
   gestire errori e duplicati, quindi predisporre distribuzione web e rilascio Android.

## Decisioni aperte

- Un utente abilitato ai consumi vede tutte le unità dell'edificio o può essere limitato alla propria?
- Quali ruoli possono abilitare funzionalità, assegnare permessi e modificare dati già confermati?
- Quali colonne di riscaldamento e costo dell'Excel rientrano nella prima versione?
- Quali operazioni e dati devono funzionare offline su Android?
- Quali funzioni amministrative e di importazione Excel servono anche su Android?
- Per quanto tempo conservare foto e documenti, e chi può eliminarli?
- Quale servizio OCR offre risultati, costi e trattamento dei dati adatti ai documenti reali?

## Disegno del condominio (web)

Nell’interfaccia il record `buildings` si chiama **condominio**; nel disegno ogni elemento di `"blocks"` è una **scala**,
collegata agli appartamenti con `"section"`.

Ogni edificio può avere un modello isometrico del complesso (`buildings.site_model`, migrazione 024),
disegnato in SVG da `web/site-model.js`: lotto, edifici estrusi dalla pianta con il numero di piani,
vialetti, rampa e autorimessa del piano −1 con le corsie sotto gli spazi tra gli edifici.

- Si scrive in Edifici → «Modello del complesso» come JSON (metri sulla pianta, x verso est, y verso sud),
  con anteprima; «Parti dall’esempio» inserisce un complesso fittizio da modificare.
- Ogni scala del disegno si collega agli appartamenti con `"section"`: la stessa scritta del campo sezione
  degli appartamenti. Nella pagina dei consumi, un clic su una scala mostra solo i suoi appartamenti;
  «Piano −1» mostra l’autorimessa.
- Ogni scala può avere `"roof": "hip"` (tetto a padiglione) o piano. Il padiglione sta su una pianta
  rettangolare di 4 punti, oppure su `"roofBase"` (4 punti) quando la pianta ha piccoli gradini, che restano piani.
- Le sagome più affidabili vengono dalla mappa (OpenStreetMap); la pianta dell’interrato serve per corselli e locali.
- L’autorimessa può elencare i locali del piano −1 in `"rooms"` (`"kind"`: box, cantina o tecnico), disegnati
  sotto le corsie con il loro nome.
- Senza la migrazione 024 il web funziona come prima e l’editor spiega che serve applicarla.
- Le foto e i render reali del complesso non vanno nel repository: il modello contiene solo geometria.
