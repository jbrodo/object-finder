import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / 'scripts'))
from water_docling import extract_document


def cell(text, row_span=1, col_span=1):
    return {'text': text, 'row_span': row_span, 'col_span': col_span}


def document(rows):
    return {'tables': [{'data': {'num_rows': len(rows), 'num_cols': len(rows[0]), 'grid': rows}}]}


class DoclingWaterTest(unittest.TestCase):
    def test_extracts_seasonal_volume_and_keeps_private_names_out(self):
        data = document([[cell('NOMINATIVO'), cell('APP.'), cell('AFS LETTURA 23/24 (mc)'), cell('AFS STAGIONE 23/24 (mc)')],
                         [cell('Persona privata'), cell('A1'), cell('400,62'), cell('95,82')]])
        result = extract_document(data)
        self.assertEqual(result['rows'][0]['amount'], '95.82')
        self.assertEqual(result['rows'][0]['period_label'], '23/24')
        self.assertNotIn('Persona privata', str(result))
        self.assertEqual(result['warnings'], [])

    def test_ambiguous_amount_is_preserved_but_never_autofilled(self):
        data = document([[cell('APP.'), cell('ACS STAGIONE 23/24')], [cell('A2'), cell('€ 23.88 €')]])
        row = extract_document(data)['rows'][0]
        self.assertIsNone(row['amount'])
        self.assertEqual(row['raw_amount'], '€ 23.88 €')
        self.assertIn('invalid_or_missing_amount', row['warnings'])

    def test_merged_relevant_cell_is_not_guessed(self):
        data = document([[cell('APP.'), cell('AFS STAGIONE 23/24')], [cell('A1'), cell('95', row_span=2)]])
        result = extract_document(data)
        self.assertEqual(result['rows'], [])
        self.assertEqual(result['warnings'][0]['reason'], 'ambiguous_cell')

    def test_total_row_is_ignored_but_missing_unit_is_reported(self):
        data = document([[cell('NOME'), cell('APP.'), cell('AFS STAGIONE')],
                         [cell('Totali'), cell(''), cell('100')], [cell('Altra persona'), cell(''), cell('5')]])
        result = extract_document(data)
        self.assertEqual(len(result['warnings']), 1)
        self.assertEqual(result['warnings'][0]['reason'], 'missing_unit')

    def test_malformed_grid_is_reported(self):
        data = document([[cell('APP.'), cell('AFS STAGIONE')], [cell('A1')]])
        self.assertEqual(extract_document(data)['warnings'][0]['reason'], 'invalid_grid')

    def test_explicit_final_total_with_merged_unit_is_ignored(self):
        data = document([[cell('NOME'), cell('APP.'), cell('AFS STAGIONE')],
                         [cell('Persona'), cell('A1'), cell('95')],
                         [cell('Totali', col_span=2), cell('Totali', col_span=2), cell('95')]])
        result = extract_document(data)
        self.assertEqual(len(result['rows']), 1)
        self.assertEqual(result['warnings'], [])

    def test_final_merged_total_after_footer_label_is_ignored(self):
        merged = cell('95 100', col_span=3)
        data = document([[cell('NOME'), cell('APP.'), cell('AFS STAGIONE')],
                         [cell('Persona'), cell('A1 Totali'), cell('95')],
                         [merged, merged, merged]])
        result = extract_document(data)
        self.assertEqual(len(result['rows']), 1)
        self.assertEqual(result['rows'][0]['unit_label'], 'A1 Totali')
        self.assertEqual(result['warnings'], [])

    def test_merged_last_row_without_total_marker_remains_blocked(self):
        merged = cell('95 100', col_span=3)
        data = document([[cell('NOME'), cell('APP.'), cell('AFS STAGIONE')],
                         [cell('Persona'), cell('A1'), cell('95')], [merged, merged, merged]])
        self.assertEqual(extract_document(data)['warnings'][0]['reason'], 'ambiguous_cell')

    def test_total_marker_in_person_name_does_not_hide_an_apartment(self):
        data = document([[cell('NOME'), cell('APP.'), cell('AFS STAGIONE')],
                         [cell('Totali'), cell('A1'), cell('95')]])
        result = extract_document(data)
        self.assertEqual(len(result['rows']), 1)
        self.assertEqual(result['rows'][0]['unit_label'], 'A1')


if __name__ == '__main__':
    unittest.main()
