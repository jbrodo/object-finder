#!/usr/bin/env python3
"""Convert a local image with Docling into water candidates for human review."""
import argparse
import html
import json
import os
import re
import sys
import tempfile
from pathlib import Path

from water_ocr_table import extract as extract_html

MAX_IMAGE = 10 * 1024 * 1024
MAX_GRID_CELLS = 100000


def text(cell):
    value = cell.get('text', '') if isinstance(cell, dict) else ''
    return value.strip() if isinstance(value, str) else ''


def unmerged(cell):
    return isinstance(cell, dict) and cell.get('row_span', 1) == 1 and cell.get('col_span', 1) == 1


def html_table(headers, row):
    make_row = lambda tag, values: '<tr>' + ''.join(f'<{tag}>{html.escape(v)}</{tag}>' for v in values) + '</tr>'
    return '<table>' + make_row('th', headers) + make_row('td', row) + '</table>'


def extract_document(document):
    result = {'rows': [], 'warnings': []}
    tables = document.get('tables', []) if isinstance(document, dict) else []
    if not isinstance(tables, list) or not tables:
        return {'rows': [], 'warnings': [{'reason': 'no_tables'}]}
    total_cells = 0
    for table_number, table in enumerate(tables, 1):
        data = table.get('data', {}) if isinstance(table, dict) else {}
        if not isinstance(data, dict):
            result['warnings'].append({'table': table_number, 'reason': 'invalid_grid'})
            continue
        grid = data.get('grid')
        rows, cols = data.get('num_rows'), data.get('num_cols')
        if not isinstance(rows, int) or not isinstance(cols, int) or rows < 1 or cols < 1 or not isinstance(grid, list) or len(grid) != rows or any(not isinstance(r, list) or len(r) != cols for r in grid):
            result['warnings'].append({'table': table_number, 'reason': 'invalid_grid'})
            continue
        total_cells += rows * cols
        if total_cells > MAX_GRID_CELLS:
            raise ValueError('Tabella troppo grande')
        headers = [text(c) for c in grid[0]]
        units = [i for i, value in enumerate(headers) if value.upper() in ('APP.', 'APP', 'APPARTAMENTO')]
        if len(units) != 1:
            result['warnings'].append({'table': table_number, 'reason': 'unrecognized_headers'})
            continue
        unit_col = units[0]
        selected = [unit_col]
        for col, header in enumerate(headers):
            if col == unit_col:
                continue
            if header.upper() == 'ANNO' or extract_html(html_table(['APP.', header], ['A1', '1']))['rows']:
                selected.append(col)
        selected_headers = [headers[c] for c in selected]
        if len(selected) == 1 or any(not unmerged(grid[0][c]) for c in selected):
            result['warnings'].append({'table': table_number, 'reason': 'unrecognized_headers'})
            continue
        for row_index, row in enumerate(grid[1:], 2):
            unit = text(row[unit_col])
            if row_index == rows and not unmerged(row[unit_col]):
                explicit_total = unit.upper() in ('TOTALE', 'TOTALI')
                previous_unit = text(grid[row_index - 2][unit_col]) if row_index > 2 else ''
                continued_total = (re.fullmatch(r'[A-Z][0-9]+\s+TOTALI?', previous_unit.upper())
                                   and any(not unmerged(row[c]) and text(row[c]) == unit
                                           for c in selected if c != unit_col))
                if explicit_total or continued_total:
                    continue
            if not unit:
                if any(text(c).upper() in ('TOTALE', 'TOTALI') for c in row):
                    continue
                if any(text(row[c]) for c in selected if c != unit_col):
                    result['warnings'].append({'table': table_number, 'row': row_index, 'reason': 'missing_unit'})
                continue
            if any(not unmerged(row[c]) for c in selected):
                result['warnings'].append({'table': table_number, 'row': row_index, 'reason': 'ambiguous_cell'})
                continue
            extracted = extract_html(html_table(selected_headers, [text(row[c]) for c in selected]))
            for candidate in extracted['rows']:
                column_number = int(candidate['source_row'].rsplit(' ', 1)[1])
                candidate['source_row'] = f'tabella {table_number}, riga {row_index}, colonna {selected[column_number - 1] + 1}'
                result['rows'].append(candidate)
            for warning in extracted['warnings']:
                result['warnings'].append({'table': table_number, 'row': row_index, 'reason': warning['reason']})
    return result


def convert_image(image_path, artifacts_path, rotation, threads):
    if image_path.stat().st_size > MAX_IMAGE:
        raise ValueError('Immagine troppo grande')
    if not artifacts_path.is_dir():
        raise ValueError('Cartella modelli non disponibile')
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'
    from PIL import Image, ImageOps
    from docling.datamodel.base_models import InputFormat
    from docling.datamodel.pipeline_options import PdfPipelineOptions, AcceleratorOptions, AcceleratorDevice
    from docling.document_converter import DocumentConverter, ImageFormatOption

    options = PdfPipelineOptions(artifacts_path=str(artifacts_path), enable_remote_services=False)
    options.accelerator_options = AcceleratorOptions(num_threads=threads, device=AcceleratorDevice.CPU)
    converter = DocumentConverter(format_options={InputFormat.IMAGE: ImageFormatOption(pipeline_options=options)})
    with tempfile.TemporaryDirectory(prefix='water-docling-') as directory:
        with Image.open(image_path) as image:
            if image.format not in ('JPEG', 'PNG'):
                raise ValueError('Sono supportate solo immagini JPEG e PNG')
            prepared = ImageOps.exif_transpose(image).rotate(rotation, expand=True)
            target = Path(directory) / 'image.png'
            prepared.save(target)
        converted = converter.convert(str(target))
        return extract_document(converted.document.export_to_dict())


def main():
    parser = argparse.ArgumentParser(description='Estrae candidati acqua da una foto usando Docling locale.')
    parser.add_argument('image', type=Path)
    parser.add_argument('--models', type=Path, required=True, help='Cartella dei modelli Docling già scaricati')
    parser.add_argument('--rotate', type=int, choices=(0, 90, 180, 270), default=0, help='Rotazione antioraria in gradi')
    parser.add_argument('--threads', type=int, choices=range(1, 33), default=8)
    args = parser.parse_args()
    try:
        result = convert_image(args.image, args.models, args.rotate, args.threads)
        json.dump(result, sys.stdout, ensure_ascii=False, indent=2)
        print()
    except (OSError, ValueError, ImportError) as exc:
        parser.exit(1, f'Elaborazione Docling non riuscita ({type(exc).__name__}). Verificare immagini, dipendenze e modelli locali.\n')


if __name__ == '__main__':
    main()
