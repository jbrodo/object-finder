# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

Two surfaces of equal importance on the same Supabase projects and accounts:
- **Android**: native app (Kotlin, Jetpack Compose, Material 3), offline-first. Its visual system is recorded in DESIGN.md.
- **Web**: responsive static app in `web/` (vanilla ES modules, no bundler, no backend of its own beyond Supabase), for phone and computer.

Each surface keeps its own platform conventions; they share product truth, terminology and permissions, not a pixel-identical look.

## Users

- **Private people and families**: keep an inventory of home, cellar, garage; find things again; know what was lent and to whom.
- **Building administrators (amministratori di condominio)**: manage one or more buildings, import water-consumption statements (Excel, photos) and share the confirmed data with residents.
- **Residents and tenants (condomini / inquilini)**: consult their consumption and the building's data, usually read-only.
- **Small organizations** (associations, offices, workshops): track shared equipment across several members.

The same person may be in several projects with different roles (e.g. owner of a home inventory, viewer in their building's project).

## Product Purpose

Object Finder records where physical things are and leads people back to them, and extends the same shared projects to building data such as water consumption. Success: an object is found where the app says it is; a building's consumption is published only after a person has checked it against the original document; every member sees exactly what their role and permissions allow.

## Positioning

Unlike a generic inventory app or a shared spreadsheet, Object Finder combines four things:
- **The "where" first**: every object has a position (structured place, GPS, map) and the app leads you physically back to it.
- **Works offline**: usable in a cellar or garage without signal; it syncs afterwards (Android).
- **Shared projects with explicit permissions**: several people on the same project, each with a role and with optional features enabled per member.
- **Human-verified data**: Excel or photo imports are always drafts, reviewed and confirmed by a person, with traceability to the source document and row.

## Operating Context

- Objects are registered and found on the phone, often on site and without connectivity. Photos, places nested up to 8 levels, loans, plant/photo recognition.
- Water consumption arrives as Excel statements or photographed tables from the building's metering company, with seasonal periods (e.g. «25-26») and current vs. previous year. Values are imported as a draft, linked to apartments and periods, checked row by row and then confirmed.
- Projects are shared by invitation by email; people without an account receive a 30-day invite.
- A building matters only for water consumption; the inventory never requires it.

## Capabilities and Constraints

- Optional features per project, disabled by default: `water` (consumi d'acqua) and `inventory_analytics` (analisi inventario). Per-member permissions are explicit and independent: `view`, `import`, `edit`, `manage`.
- Project roles: owner, admin, editor, viewer, tracker. Only owner/admin manage members and permissions.
- Data access is enforced by Postgres RLS; clients hold only public keys (never service_role or secret keys).
- OCR of photos/PDFs runs locally (Docling CLI); it never publishes values without human review.
- UI language: Italian.
- Open decisions: per-apartment read restriction for residents (today reading is project-wide); automatic invite emails from the web (the Edge Function lacks CORS); hosting of the web app (local for now, Vercel planned later); import from Android.

## Brand Commitments

- Name: **Object Finder**.
- Voice: plain, practical Italian; errors are explained as a sentence with the remedy, never as raw exception text.
- No decorative imagery, illustrations or mascots (see DESIGN.md for the Android visual rules).

## Evidence on Hand

- Real water-consumption statements in Excel held by the user (not in the repository).
- Reference report: repository `jbrodo/consumi-acqua` (Streamlit over Excel: views by period, staircase and apartment; cold water AFS, hot water ACS, heating, costs).
- OCR benchmark notes: `docs/BENCHMARK_OCR_ACQUA.md`.
- No testimonials, customer names, usage figures or press exist: do not invent them.

## Product Principles

1. **Where it is, first.** Every screen about an object answers "where" before anything else.
2. **A person confirms the data.** Nothing extracted automatically becomes official without review and a visible trace to its source.
3. **Explicit access.** Features and permissions are granted deliberately per project and member; the interface explains what is missing and who can enable it.
4. **Works where the things are.** Field tasks must survive no signal and one-handed phone use; administrative tasks may assume a computer.
5. **One project, many uses.** Inventory and building data share projects and people without forcing one domain's concepts on the other.

## Accessibility & Inclusion

Users range from technical owners to older residents consulting their building's data. No formal standard has been chosen yet (open decision); current practice: readable type, visible keyboard focus on the web, touch targets of at least 44px, Italian copy without jargon.
