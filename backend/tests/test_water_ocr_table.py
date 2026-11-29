import importlib.util
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location('water_ocr_table', Path(__file__).parents[1] / 'scripts/water_ocr_table.py')
ocr_table = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ocr_table)


class OcrTableTest(unittest.TestCase):
    def test_raw_model_output_multiple_years(self):
        raw = '''<PAGE><BLOCK>table[1,2,3,4]<FORK><table>
        <tr><th>APPARTAMENTO</th><th>AFS 2024</th><th>AFS 2023</th><th>ACS 2024</th></tr>
        <tr><td>A1</td><td>12,5</td><td>13</td><td>7</td></tr></table>'''
        result = ocr_table.extract(raw)
        self.assertEqual([(r['kind'], r['period_label'], r['amount']) for r in result['rows']],
                         [('cold', '2024', '12.5'), ('cold', '2023', '13'), ('hot', '2024', '7')])
        self.assertTrue(all(r['period_start'] is None and 'ocr_requires_review' in r['warnings'] for r in result['rows']))
        self.assertEqual(result['rows'][0]['source_row'], 'tabella 1, riga 2, colonna 2')

    def test_invalid_values_remain_for_review(self):
        raw = '<table><tr><th>Appartamento</th><th>AFS LETTURA</th><th>ANNO</th></tr><tr><td>A2</td><td>l2,O</td><td>21-22</td></tr></table>'
        row = ocr_table.extract(raw)['rows'][0]
        self.assertIsNone(row['amount'])
        self.assertEqual(row['raw_amount'], 'l2,O')
        self.assertIn('invalid_or_missing_amount', row['warnings'])

    def test_merged_cells_are_not_guessed(self):
        raw = '<table><tr><th rowspan="2">Appartamento</th><th>AFS 2024</th></tr><tr><td>A1</td><td>12</td></tr></table>'
        result = ocr_table.extract(raw)
        self.assertEqual(result['rows'], [])
        self.assertEqual(result['warnings'][0]['reason'], 'complex_table')

    def test_misaligned_rows_are_skipped(self):
        raw = '<table><tr><th>Appartamento</th><th>AFS 2024</th></tr><tr><td>A1</td></tr></table>'
        result = ocr_table.extract(raw)
        self.assertEqual(result['rows'], [])
        self.assertEqual(result['warnings'][0]['reason'], 'misaligned_row')

    def test_unrecognized_output_is_explicit(self):
        self.assertEqual(ocr_table.extract('<PAGE>no table')['warnings'][0]['reason'], 'no_tables')

    def test_conflicting_period_labels_are_flagged(self):
        raw = '<table><tr><th>Appartamento</th><th>AFS 2024</th><th>ANNO</th></tr><tr><td>A1</td><td>1</td><td>2023</td></tr></table>'
        self.assertIn('conflicting_period_labels', ocr_table.extract(raw)['rows'][0]['warnings'])

    def test_photographed_cold_water_table_uses_season_not_meter_or_euros(self):
        raw = '''<PAGE><BLOCK>table[1,2,3,4]<FORK><table>
          <tr><th>NOMINATIVO</th><th>APP.</th><th>AFS LETTURA 23/24 (mc)</th>
          <th>AFS STAGIONE 23/24 (mc)</th><th>AFS CONSUMO 23/24 (€)</th></tr>
          <tr><td>Persona</td><td>A1</td><td>400,62</td><td>95,82</td><td>255,71</td></tr></table>'''
        result = ocr_table.extract(raw)
        self.assertEqual(len(result['rows']), 1)
        row = result['rows'][0]
        self.assertEqual((row['unit_label'], row['kind'], row['period_label'], row['amount']), ('A1', 'cold', '23/24', '95.82'))
        self.assertIsNone(row['period_start'])
        self.assertNotIn('Persona', str(result))

    def test_photographed_hot_water_table_ignores_heating_and_costs(self):
        raw = '''<table><tr><th>APP.</th><th>ACS LETTURA 24/07/24 (mc)</th>
          <th>ACS STAGIONE 23/24</th><th>ACS 23/24 (€)</th><th>RISC STAGIONE 23/24</th></tr>
          <tr><td>A1</td><td>175,57</td><td>36,57</td><td>267,18</td><td>3,50</td></tr></table>'''
        rows = ocr_table.extract(raw)['rows']
        self.assertEqual([(r['kind'], r['period_label'], r['amount']) for r in rows], [('hot', '23/24', '36.57')])

    def test_meter_reading_alone_is_never_automatically_treated_as_consumption(self):
        raw = '<table><tr><th>APPARTAMENTO</th><th>AFS LETTURA</th><th>ANNO</th></tr><tr><td>A1</td><td>400,62</td><td>23/24</td></tr></table>'
        row = ocr_table.extract(raw)['rows'][0]
        self.assertIsNone(row['amount'])
        self.assertEqual(row['raw_amount'], '400,62')
        self.assertIn('meter_reading_not_consumption', row['warnings'])


if __name__ == '__main__':
    unittest.main()
