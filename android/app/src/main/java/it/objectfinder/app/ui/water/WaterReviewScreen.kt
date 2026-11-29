package it.objectfinder.app.ui.water

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.Image
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import android.net.Uri
import android.graphics.BitmapFactory
import android.graphics.Matrix
import androidx.exifinterface.media.ExifInterface
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.saveable.rememberSaveable
import it.objectfinder.app.data.AppContainer
import it.objectfinder.app.data.ImageProcessor
import it.objectfinder.app.data.remote.WaterDraftDto
import it.objectfinder.app.data.remote.WaterReviewRowDto
import it.objectfinder.app.data.remote.WaterReviewSnapshot
import it.objectfinder.app.data.remote.WaterReviewWrite
import it.objectfinder.app.data.remote.WaterUnitDto
import it.objectfinder.app.data.remote.WaterDocumentDto
import java.io.ByteArrayOutputStream
import java.io.ByteArrayInputStream
import java.time.LocalDate
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal fun reviewedValue(unit: String, kind: String, from: String, to: String, amount: String): WaterReviewWrite? {
    if (unit.isBlank() || kind !in setOf("cold", "hot")) return null
    val start = runCatching { LocalDate.parse(from) }.getOrNull() ?: return null
    val end = runCatching { LocalDate.parse(to) }.getOrNull() ?: return null
    if (end < start || !amount.matches(Regex("[0-9]+([.,][0-9]{1,3})?"))) return null
    val value = amount.replace(',', '.').toDoubleOrNull() ?: return null
    return if (value >= 0 && value < 1_000_000_000) WaterReviewWrite(unit, kind, from, to, value) else null
}

private fun reviewBitmap(bytes: ByteArray): android.graphics.Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    val options = BitmapFactory.Options().apply { inSampleSize = ImageProcessor.sampleSize(bounds.outWidth, bounds.outHeight, 2048) }
    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
    val rotation = runCatching { ExifInterface(ByteArrayInputStream(bytes)).rotationDegrees }.getOrDefault(0)
    if (rotation == 0) return decoded
    val rotated = android.graphics.Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height,
        Matrix().apply { postRotate(rotation.toFloat()) }, true)
    if (rotated !== decoded) decoded.recycle()
    return rotated
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WaterReviewScreen(container: AppContainer, projectId: String, buildingId: String, userId: String,
    draft: WaterDraftDto, units: List<WaterUnitDto>, canEdit: Boolean, onBack: () -> Unit, onDone: () -> Unit) {
    val scope = rememberCoroutineScope()
    val editable = draft.createdBy == userId
    var rows by remember(draft.id) { mutableStateOf<List<WaterReviewRowDto>>(emptyList()) }
    var checked by remember(draft.id) { mutableStateOf<Set<String>>(emptySet()) }
    var dirty by remember(draft.id) { mutableStateOf<Set<String>>(emptySet()) }
    var status by remember(draft.id) { mutableStateOf("Caricamento…") }
    var busy by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf(false) }
    var leave by remember { mutableStateOf(false) }
    var addUnit by remember { mutableStateOf(false) }
    var unitName by remember { mutableStateOf("") }
    var unitSection by remember { mutableStateOf("") }
    var removeRow by remember { mutableStateOf<String?>(null) }
    var knownUnits by remember(units) { mutableStateOf(units) }
    val appContext = LocalContext.current
    var cameraUri by rememberSaveable { mutableStateOf<String?>(null) }
    var documents by remember(draft.id) { mutableStateOf<List<WaterDocumentDto>>(emptyList()) }
    var image by remember(draft.id) { mutableStateOf<android.graphics.Bitmap?>(null) }
    fun attach(uri: Uri) {
        if (!editable || busy) return
        busy = true; status = "Caricamento della foto…"
        scope.launch {
            try {
                val bytes = withContext(Dispatchers.IO) {
                    val source = appContext.contentResolver.openInputStream(uri) ?: error("file unavailable")
                    source.use { input ->
                        val out = ByteArrayOutputStream(); val buf = ByteArray(8192); var n: Int
                        while (input.read(buf).also { n = it } >= 0) {
                            if (out.size() + n > 6 * 1024 * 1024) error("file too large")
                            out.write(buf, 0, n)
                        }
                        out.toByteArray()
                    }
                }
                val mime = when {
                    bytes.size >= 3 && bytes[0] == 0xff.toByte() && bytes[1] == 0xd8.toByte() && bytes[2] == 0xff.toByte() -> "image/jpeg"
                    bytes.size >= 8 && bytes.sliceArray(0..7).contentEquals(byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) -> "image/png"
                    else -> error("invalid image")
                }
                container.waterApi.waterUploadDocument(projectId, buildingId, draft.id, bytes, mime)
                documents = container.waterApi.waterDocuments(projectId, buildingId, draft.id)
                status = "Foto caricata."
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { status = "Impossibile caricare la foto. Usa un JPEG o PNG fino a 6 MB e riprova." }
            finally {
                if (uri.authority == "${appContext.packageName}.fileprovider") runCatching { appContext.contentResolver.delete(uri, null, null) }
                busy = false
            }
        }
    }
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri -> if (uri != null) attach(uri) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val uri = cameraUri?.let(Uri::parse); cameraUri = null
        if (ok && uri != null) attach(uri)
        else if (uri != null) runCatching { appContext.contentResolver.delete(uri, null, null) }
    }
    fun back() { if (busy) return; if (dirty.isNotEmpty()) leave = true else onBack() }
    androidx.activity.compose.BackHandler { back() }
    LaunchedEffect(draft.id) {
        try {
            rows = container.waterApi.waterReviewRows(projectId, buildingId, draft.id)
            documents = container.waterApi.waterDocuments(projectId, buildingId, draft.id)
            status = if (rows.isEmpty()) "Nessuna riga nella bozza." else ""
        }
        catch (e: CancellationException) { throw e }
        catch (_: Exception) { status = "Impossibile caricare la bozza. Torna indietro e riprova." }
    }
    if (leave) AlertDialog(onDismissRequest = { leave = false }, title = { Text("Modifiche non salvate") },
        text = { Text("Vuoi uscire senza salvare le righe modificate?") },
        confirmButton = { TextButton(onClick = { leave = false; onBack() }) { Text("Esci") } },
        dismissButton = { TextButton(onClick = { leave = false }) { Text("Resta") } })
    if (addUnit) AlertDialog(onDismissRequest = { if (!busy) addUnit = false }, title = { Text("Aggiungi appartamento") },
        text = { Column {
            OutlinedTextField(value = unitName, onValueChange = { unitName = it.take(120) }, label = { Text("Appartamento") }, singleLine = true)
            OutlinedTextField(value = unitSection, onValueChange = { unitSection = it.take(80) }, label = { Text("Scala (facoltativa)") }, singleLine = true)
        } }, confirmButton = { TextButton(enabled = !busy && unitName.isNotBlank(), onClick = {
            busy = true
            scope.launch {
                try {
                    knownUnits = knownUnits + container.waterApi.waterCreateUnit(projectId, buildingId, unitName.trim(), unitSection.trim())
                    addUnit = false; unitName = ""; unitSection = ""; status = "Appartamento aggiunto."
                } catch (e: CancellationException) { throw e }
                catch (_: Exception) { status = "Impossibile aggiungere l’appartamento. Controlla che non esista già." }
                finally { busy = false }
            }
        }) { Text("Aggiungi") } }, dismissButton = { TextButton(enabled = !busy, onClick = { addUnit = false }) { Text("Annulla") } })
    removeRow?.let { rowId -> AlertDialog(onDismissRequest = { if (!busy) removeRow = null }, title = { Text("Escludere la riga?") },
        text = { Text("La riga sarà rimossa definitivamente dalla bozza.") },
        confirmButton = { TextButton(enabled = !busy, onClick = {
            busy = true
            scope.launch {
                try { container.waterApi.waterDeleteReviewRow(draft.id, rowId); rows = rows.filterNot { it.id == rowId }; dirty = dirty - rowId; checked = checked - rowId; removeRow = null; status = "Riga esclusa." }
                catch (e: CancellationException) { throw e }
                catch (_: Exception) { status = "Impossibile escludere la riga. Riprova." }
                finally { busy = false }
            }
        }) { Text("Escludi") } }, dismissButton = { TextButton(enabled = !busy, onClick = { removeRow = null }) { Text("Annulla") } }) }
    if (confirm) AlertDialog(onDismissRequest = { confirm = false }, title = { Text("Confermare l’importazione?") },
        text = { Text("I consumi controllati saranno registrati nel progetto.") },
        confirmButton = { TextButton(onClick = {
            confirm = false; busy = true
            scope.launch {
                try {
                    val snapshot = rows.map { WaterReviewSnapshot(it.id, it.unitId!!, it.kind!!, it.periodStart!!, it.periodEnd!!, it.amount!!) }
                    container.waterApi.waterConfirmReviewed(draft.id, snapshot); onDone()
                } catch (e: CancellationException) { throw e }
                catch (_: Exception) { status = "Impossibile confermare. Controlla duplicati o modifiche da un’altra scheda e riprova." }
                finally { busy = false }
            }
        }) { Text("Conferma") } }, dismissButton = { TextButton(onClick = { confirm = false }) { Text("Annulla") } })
    Scaffold(topBar = { TopAppBar(title = { Text("Rivedi importazione") }, navigationIcon = {
        IconButton(onClick = ::back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Indietro") }
    }) }) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Text(draft.sourceName, style = MaterialTheme.typography.titleLarge)
                Text("Confronta i dati con il documento originale.")
                if (editable) Text("La foto originale può contenere metadati, inclusa la posizione.", style = MaterialTheme.typography.bodySmall)
                if (editable) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { gallery.launch("image/*") }, enabled = !busy) { Text("Scegli foto") }
                    OutlinedButton(onClick = {
                        val uri = container.photoRepository.newCameraUri(); cameraUri = uri.toString(); camera.launch(uri)
                    }, enabled = !busy) { Text("Fotografa") }
                }
                documents.filter { it.mediaType == "image/jpeg" || it.mediaType == "image/png" }.forEach { document ->
                    TextButton(onClick = {
                        busy = true
                        scope.launch {
                            try {
                                val bytes = container.waterApi.waterDownloadDocument(document.storagePath)
                                image = withContext(Dispatchers.Default) { reviewBitmap(bytes) }
                                status = if (image == null) "Impossibile leggere la foto." else ""
                            } catch (e: CancellationException) { throw e }
                            catch (_: Exception) { status = "Impossibile aprire la foto. Riprova." }
                            finally { busy = false }
                        }
                    }, enabled = !busy) { Text("Mostra ${document.filename}") }
                }
                image?.let { Image(bitmap = it.asImageBitmap(), contentDescription = "Documento originale", modifier = Modifier.fillMaxWidth()) }
                if (!editable) Text("Solo chi ha creato la bozza può modificarla.")
                if (editable && !canEdit) Text("Per confermare serve anche il permesso di modifica.")
                if (knownUnits.isEmpty()) Text("Aggiungi un appartamento prima di continuare.")
                if (editable && canEdit) OutlinedButton(onClick = { addUnit = true }, enabled = !busy) { Text("Aggiungi appartamento") }
                if (status.isNotEmpty()) Text(status)
            }
            items(rows, key = { it.id }) { row ->
                ReviewRow(row, knownUnits, editable && !busy, row.id in checked,
                    onChange = { dirty = dirty + row.id; checked = checked - row.id },
                    onCheck = { checked = if (it) checked + row.id else checked - row.id },
                    onRemove = { removeRow = row.id },
                    onSave = { value ->
                        busy = true
                        scope.launch {
                            try {
                                val saved = container.waterApi.waterSaveReviewRow(draft.id, row.id, value)
                                rows = rows.map { if (it.id == row.id) saved else it }; dirty = dirty - row.id; checked = checked - row.id
                                status = "Riga salvata. Segnala quando l’hai controllata."
                            } catch (e: CancellationException) { throw e }
                            catch (_: Exception) { status = "Impossibile salvare la riga. Controlla i dati e riprova." }
                            finally { busy = false }
                        }
                    })
            }
            item {
                OutlinedButton(onClick = { confirm = true }, enabled = editable && canEdit && !busy && rows.isNotEmpty() && dirty.isEmpty() && checked.size == rows.size) { Text("Conferma importazione") }
            }
        }
    }
}

@Composable
private fun ReviewRow(row: WaterReviewRowDto, units: List<WaterUnitDto>, editable: Boolean, checked: Boolean,
    onChange: () -> Unit, onCheck: (Boolean) -> Unit, onRemove: () -> Unit, onSave: (WaterReviewWrite) -> Unit) {
    var unit by remember(row) { mutableStateOf(row.unitId.orEmpty()) }
    var kind by remember(row) { mutableStateOf(row.kind.orEmpty()) }
    var from by remember(row) { mutableStateOf(row.periodStart.orEmpty()) }
    var to by remember(row) { mutableStateOf(row.periodEnd.orEmpty()) }
    var amount by remember(row) { mutableStateOf(row.amount?.toString().orEmpty()) }
    var unitMenu by remember { mutableStateOf(false) }
    var kindMenu by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val savedValid = reviewedValue(row.unitId.orEmpty(), row.kind.orEmpty(), row.periodStart.orEmpty(), row.periodEnd.orEmpty(), row.amount?.toString().orEmpty()) != null
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(row.sourceRow, style = MaterialTheme.typography.titleMedium)
        Text("Estratto: ${row.sourceUnitLabel.ifBlank { "–" }} · ${row.sourcePeriodLabel.ifBlank { "–" }} · ${row.sourceAmount.ifBlank { "–" }}")
        androidx.compose.foundation.layout.Box {
            OutlinedButton(onClick = { unitMenu = true }, enabled = editable) { Text(units.firstOrNull { it.id == unit }?.label ?: "Scegli appartamento") }
            DropdownMenu(expanded = unitMenu, onDismissRequest = { unitMenu = false }) {
                units.forEach { item -> DropdownMenuItem(text = { Text(listOf(item.section, item.label).filter(String::isNotBlank).joinToString(" · ")) }, onClick = { unit = item.id; unitMenu = false; onChange() }) }
            }
        }
        androidx.compose.foundation.layout.Box {
            OutlinedButton(onClick = { kindMenu = true }, enabled = editable) { Text(when (kind) { "cold" -> "Acqua fredda"; "hot" -> "Acqua calda"; else -> "Scegli tipo d’acqua" }) }
            DropdownMenu(expanded = kindMenu, onDismissRequest = { kindMenu = false }) {
                listOf("cold" to "Acqua fredda", "hot" to "Acqua calda").forEach { (value, title) -> DropdownMenuItem(text = { Text(title) }, onClick = { kind = value; kindMenu = false; onChange() }) }
            }
        }
        OutlinedTextField(value = from, onValueChange = { from = it; onChange() }, label = { Text("Dal (AAAA-MM-GG)") }, enabled = editable, singleLine = true)
        OutlinedTextField(value = to, onValueChange = { to = it; onChange() }, label = { Text("Al (AAAA-MM-GG)") }, enabled = editable, singleLine = true)
        OutlinedTextField(value = amount, onValueChange = { amount = it; onChange() }, label = { Text("Consumo (m³)") }, enabled = editable, singleLine = true)
        if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
        if (editable) {
            OutlinedButton(onClick = {
                val value = reviewedValue(unit, kind, from, to, amount)
                if (value == null) error = "Controlla appartamento, tipo, date e consumo." else { error = ""; onSave(value) }
            }) { Text("Salva riga") }
            Row { Checkbox(checked = checked, onCheckedChange = onCheck, enabled = savedValid); Text("Ho controllato questa riga") }
            TextButton(onClick = onRemove) { Text("Escludi riga") }
        }
    }
}
