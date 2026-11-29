package it.objectfinder.app.ui.water

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.objectfinder.app.data.AppContainer
import it.objectfinder.app.data.remote.WaterBuildingDto
import it.objectfinder.app.data.remote.WaterReadingDto
import it.objectfinder.app.data.remote.WaterUnitDto
import it.objectfinder.app.data.remote.WaterDraftDto
import java.text.NumberFormat
import java.util.Locale
import kotlinx.coroutines.CancellationException

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WaterScreen(container: AppContainer, onBack: () -> Unit) {
    val session by container.authRepository.session.collectAsStateWithLifecycle()
    val project by container.settings.activeProject.collectAsStateWithLifecycle()
    val projectId = project?.id
    var retry by remember { mutableIntStateOf(0) }
    var buildings by remember(projectId, session?.userId) { mutableStateOf<List<WaterBuildingDto>>(emptyList()) }
    var selected by remember(projectId, session?.userId) { mutableStateOf<String?>(null) }
    var units by remember(projectId, session?.userId) { mutableStateOf<List<WaterUnitDto>>(emptyList()) }
    var readings by remember(projectId, session?.userId) { mutableStateOf<List<WaterReadingDto>>(emptyList()) }
    var state by remember(projectId, session?.userId) { mutableStateOf("Caricamento…") }
    var allowed by remember(projectId, session?.userId) { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var canImport by remember(projectId, session?.userId) { mutableStateOf(false) }
    var canEdit by remember(projectId, session?.userId) { mutableStateOf(false) }
    var drafts by remember(projectId, session?.userId) { mutableStateOf<List<WaterDraftDto>>(emptyList()) }
    var currentDraft by remember(projectId, session?.userId) { mutableStateOf<WaterDraftDto?>(null) }

    LaunchedEffect(projectId, session?.userId, retry) {
        buildings = emptyList(); selected = null; units = emptyList(); readings = emptyList(); drafts = emptyList(); currentDraft = null; allowed = false; canImport = false; canEdit = false
        if (session == null || projectId == null) { state = "Accedi e scegli un progetto per consultare i consumi."; return@LaunchedEffect }
        state = "Caricamento…"
        try {
            allowed = container.waterApi.waterAllowed(projectId, "view")
            if (!allowed) { state = "La funzione non è attiva o non hai il permesso di consultarla."; return@LaunchedEffect }
            canImport = container.waterApi.waterAllowed(projectId, "import")
            canEdit = container.waterApi.waterAllowed(projectId, "edit")
            buildings = container.waterApi.waterBuildings(projectId)
            selected = buildings.firstOrNull()?.id
            state = if (selected == null) "Nessun edificio nel progetto." else "Caricamento…"
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { state = "Impossibile caricare i consumi. Controlla la connessione e riprova." }
    }
    LaunchedEffect(projectId, selected, session?.userId, retry) {
        val building = selected ?: return@LaunchedEffect
        val currentProject = projectId ?: return@LaunchedEffect
        units = emptyList(); readings = emptyList(); drafts = emptyList(); currentDraft = null; state = "Caricamento…"
        try {
            units = container.waterApi.waterUnits(currentProject, building)
            readings = container.waterApi.waterReadings(currentProject, building).sortedByDescending { it.periodStart }
            if (canImport) drafts = container.waterApi.waterDrafts(currentProject, building).filter { it.confirmedAt == null }
            state = if (readings.isEmpty()) "Nessun consumo registrato per questo edificio." else ""
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { state = "Impossibile caricare i consumi. Controlla la connessione e riprova." }
    }

    val draft = currentDraft
    if (draft != null && projectId != null && selected != null && session != null) {
        WaterReviewScreen(container, projectId, selected!!, session!!.userId, draft, units, canEdit,
            onBack = { currentDraft = null; retry++ }, onDone = { currentDraft = null; retry++ })
        return
    }
    Scaffold(topBar = { TopAppBar(title = { Text("Consumi d’acqua") }, navigationIcon = {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Indietro") }
    }) }) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(project?.name ?: "Nessun progetto", style = MaterialTheme.typography.titleMedium)
            Text("I dati dei consumi richiedono una connessione.", style = MaterialTheme.typography.bodySmall)
            if (allowed && buildings.isNotEmpty()) {
                androidx.compose.foundation.layout.Box {
                    OutlinedButton(onClick = { menu = true }) { Text(buildings.firstOrNull { it.id == selected }?.name ?: "Edificio") }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        buildings.forEach { building -> DropdownMenuItem(text = { Text(building.name) }, onClick = { selected = building.id; menu = false }) }
                    }
                }
            }
            if (state.isNotEmpty()) {
                Text(state, style = MaterialTheme.typography.bodyMedium)
                if (state.startsWith("Impossibile")) OutlinedButton(onClick = { retry++ }) { Text("Riprova") }
            }
            if (canImport && selected != null) {
                Text("Importazioni da rivedere", style = MaterialTheme.typography.titleMedium)
                if (drafts.isEmpty()) Text("Nessuna bozza per questo edificio.")
                drafts.forEach { item ->
                    TextButton(onClick = { currentDraft = item }) { Text(item.sourceName) }
                }
            }
            val byUnit = remember(units) { units.associateBy { it.id } }
            LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items(readings, key = { it.id }) { row ->
                    val unit = byUnit[row.unitId]
                    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(listOfNotNull(unit?.section?.takeIf(String::isNotBlank), unit?.label).joinToString(" · ").ifBlank { "Appartamento non disponibile" }, style = MaterialTheme.typography.titleMedium)
                        Text("${if (row.kind == "cold") "Acqua fredda" else "Acqua calda"} · ${row.periodStart} – ${row.periodEnd}")
                        Text("${NumberFormat.getNumberInstance(Locale.ITALY).format(row.amount)} m³", style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }
        }
    }
}
