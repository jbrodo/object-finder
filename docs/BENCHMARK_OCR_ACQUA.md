# Prova locale OCR sui prospetti acqua

Prova esplorativa del 28 novembre 2026 su due fotografie fornite dal proprietario: una tabella
AFS e una ACS. Le immagini e gli output grezzi contengono dati personali e non sono inclusi nel
repository. Il confronto non autorizza l'importazione automatica dei consumi.

## Metodo

- CPU Intel i9-10900K, 60 GiB RAM, senza GPU NVIDIA disponibile; otto thread configurati.
- Fotografie originali ruotate di 90 gradi prima della prova, senza modifiche a risoluzione o
  contrasto. L'inferenza è stata eseguita localmente con accesso alla rete disabilitato.
- Docling 2.154.0 con TableFormer e RapidOCR; PaddleOCR 3.7.0 con PP-StructureV3 e
  PaddlePaddle 3.3.1. Per PaddleOCR è stata disattivata l'ottimizzazione MKL-DNN a causa di
  un errore di esecuzione nella configurazione provata.
- Per ogni foto sono state trascritte manualmente 12 celle delle prime unità e confrontate con
  le celle della colonna stagionale nella tabella restituita. La colonna è stata individuata
  manualmente: questa è una misura dell'output OCR, non un test del processo di importazione.
  Un valore è corretto se la cella associata all'unità contiene esclusivamente il numero atteso,
  accettando punto o virgola decimale. Una cella con simboli aggiuntivi è conteggiata non valida;
  un'unità non riconosciuta esattamente è conteggiata come riga non trovata.

| Motore | AFS corretti | ACS corretti | Totale | Tempi per immagine |
| --- | --- | --- | --- | --- |
| Docling | 12/12 | 3/12 | 15/24 | 27,68 s; 24,23 s |
| PaddleOCR | 9/12 | 7/12 | 16/24 | 61,53 s; 71,15 s |

Per Docling: nove celle ACS contenevano simboli o testo aggiuntivo. Per PaddleOCR: cinque celle
contenevano caratteri aggiuntivi e tre unità non erano riconoscibili esattamente. Nei valori
numerici validi confrontati non sono emersi valori diversi dalla trascrizione di riferimento.
Questo dato non esclude altri errori fuori dal campione. Le durate sono misure singole, non
mediane: il primo tempo Docling comprende il caricamento differito dei modelli, mentre PaddleOCR
ha avuto circa 6 secondi di inizializzazione prima della prima immagine.

Entrambi hanno individuato una tabella per immagine. L'HTML prodotto da PaddleOCR contiene celle
unite: l'attuale `water_ocr_table.py` rifiuta correttamente l'intera tabella complessa e non
genera candidati. Successivamente è stato aggiunto `backend/scripts/water_docling.py` per
l'output strutturato Docling; le righe unite o incerte vengono segnalate. I punteggi della
tabella non rappresentano valori già confermati nell'app. La gestione della riga finale dei
totali è stata aggiunta successivamente; associazioni e valori restano da verificare in revisione.

## Prossima verifica

Estendere il campione a tutte le righe e ad altre fotografie; correggere orientamento e qualità
in acquisizione; confrontare una pulizia prudente dei simboli con i valori originali. Valutare
un adattatore per le celle unite che mantenga posizione e avvisi e confrontare il tempo di
correzione effettivo. Le colonne di lettura, costi e riscaldamento non devono essere scambiate
per consumi stagionali. Mantenere sempre la conferma umana.
