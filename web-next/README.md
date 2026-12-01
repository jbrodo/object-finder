# Dashboard web in migrazione

Questa app è in costruzione e **non sostituisce ancora** la dashboard in `web/`.
Il codice attuale include accesso, selezione del progetto, elenco e mappa degli
oggetti, scheda con foto e storico e una prima tabella consumi con filtri e permessi.
Il riepilogo, il confronto, il grafico per appartamento e una prima vista Three.js
del complesso sono disponibili; importazioni e gestione non sono ancora migrate.
La parità funzionale e i flussi con Supabase reale sono ancora da collaudare.
La sessione è conservata nella sessionStorage della scheda fino a logout, chiusura
della scheda o scadenza del token; non è previsto il rinnovo automatico.

```bash
cd web-next
bun install --frozen-lockfile
cp .env.example .env.local
# Impostare solo l'URL Supabase e la chiave anon/publishable nel file locale.
bun run dev
```

Il server di sviluppo e `bun run preview` ascoltano su `127.0.0.1`. Per verificare:
`bun run lint`, `bun run test`, `bun run typecheck`, `bun run build`. Non inserire
service role o secret key nel frontend. La dashboard attuale resta avviabile con i
comandi documentati in `web/`; usare quella per le attività reali fino al collaudo.
