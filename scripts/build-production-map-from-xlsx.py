#!/usr/bin/env python3
"""Convert the approved Planilha2 production workbook into the static map JSON.

Only columns A:X and AC are read. Columns Y:AB and AD are intentionally ignored.
"""
from __future__ import annotations

import json
import re
from calendar import monthrange
from datetime import date
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

INPUT = Path('/home/ubuntu/upload/planejamento_produtivo.xlsx')
OUTPUT = Path(__file__).resolve().parents[1] / 'data' / 'mapa-produtivo-modelo-planilha2.json'
SHEET = 'Planilha2'
HEADER_ROW = 4
DATA_START_ROW = 5
# Explicit allow-list: A:X and AC, in the requested order.
SOURCE_COLUMNS = list(range(1, 25)) + [29]

MONTHS = {
    'jan': 1, 'fev': 2, 'mar': 3, 'abr': 4, 'mai': 5, 'jun': 6,
    'jul': 7, 'ago': 8, 'set': 9, 'out': 10, 'nov': 11, 'dez': 12,
}
STAGE_DEFINITIONS = [
    ('Corte e dobra', 7, 8),
    ('Solda bases', 9, 10),
    ('Subconjunto', 11, 12),
    ('Terceiro eixo', 13, 14),
    ('Encarroçamento', 15, 16),
    ('Máquinas', 17, 18),
    ('Integração', 19, 20),
    ('Montagem final', 21, 22),
]


def text(value: Any) -> str:
    if value is None:
        return ''
    return str(value).strip()


def clean(value: Any) -> Any:
    if value is None:
        return ''
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return value
    return text(value)


def parse_short_date(value: Any, reference_year: int = 2026) -> tuple[str, int] | None:
    """Parse X's d-mmm. notation without consulting excluded year columns.

    In this workbook December dates roll into January of the following year.
    The small year heuristic is derived only from the X value and the current
    reference date; it does not read columns AA/AB.
    """
    if value is None or value == '':
        return None
    if hasattr(value, 'year') and hasattr(value, 'month') and hasattr(value, 'day'):
        return value.isoformat(), int(value.month)
    raw = text(value).lower().replace('.', '').replace('º', '').strip()
    match = re.match(r'^(\d{1,2})[-/ ]([a-zç]{3,})$', raw)
    if not match:
        return None
    day = int(match.group(1))
    month_key = match.group(2)[:3]
    month = MONTHS.get(month_key)
    if not month:
        return None
    year = reference_year + (1 if reference_year >= 10 + 2000 and month <= 3 else 0)
    # At the December 2026 import, Jan-Mar dates represent 2027.
    if reference_year == 2026 and month <= 3:
        year = 2027
    try:
        return date(year, month, day).isoformat(), month
    except ValueError:
        return None


def status_is_completed(value: Any) -> bool:
    raw = text(value).upper()
    return bool(raw) and raw not in {'N/A', 'NA', '-', '—', 'PENDENTE'}


def iso_week_label(iso_date: str | None) -> str:
    if not iso_date:
        return ''
    parsed = date.fromisoformat(iso_date)
    # A planilha usa semanas corridas do ano: 1-7/01 = Semana 1,
    # 8-14/01 = Semana 2. Isso também evita que 1 de janeiro apareça
    # como semana 53 do ano ISO anterior.
    week = ((parsed - date(parsed.year, 1, 1)).days // 7) + 1
    return f'Semana {week}'


def build_record(values: dict[int, Any]) -> dict[str, Any]:
    parsed_date = parse_short_date(values.get(24))
    final_date = parsed_date[0] if parsed_date else ''
    month_number = parsed_date[1] if parsed_date else None
    raw_status = text(values.get(29))
    stages = []
    for name, planned_col, status_col in STAGE_DEFINITIONS:
        planned = clean(values.get(planned_col))
        stage_status = clean(values.get(status_col))
        stages.append({
            'name': name,
            'planned': planned,
            'statusValue': stage_status,
            'completed': status_is_completed(stage_status),
        })
    return {
        'en': clean(values.get(3)),
        'pv': clean(values.get(1)),
        'pl': clean(values.get(2)),
        'client': clean(values.get(4)),
        'model': clean(values.get(5)),
        'family': clean(values.get(6)),
        'processStatus': clean(values.get(23)),
        'productionStatus': raw_status,
        'productionStatusNormalized': raw_status.upper(),
        'finalDate': final_date,
        'datePcp': clean(values.get(24)),
        'week': iso_week_label(final_date),
        'month': month_number or '',
        'stages': stages,
        'missingItems': [],
        'missingItemsSource': 'calculado pelo sistema',
    }


def main() -> None:
    wb = load_workbook(INPUT, data_only=True, read_only=True)
    ws = wb[SHEET]
    rows = ws.iter_rows(values_only=True)
    for _ in range(HEADER_ROW - 1):
        next(rows)
    header_values = next(rows)
    headers = [clean(header_values[col - 1]) for col in SOURCE_COLUMNS]
    expected = ['PV', 'PL', 'EN', 'CLIENTE', 'MODELO', 'FAMILIA', 'CORTE DOBRA',
                'STATUS CORTE DOBRA', 'SOLDA BASES', 'STATUS SOLDA BASES',
                'SUB CONJUNTO', 'STATUS SUB CONJUNTO', '3° EIXO', 'STATUS 3° EIXO',
                'ENCARROC.', 'STATUS ENCARROC.', 'MÁQUINAS', 'STATUS MÁQUINAS',
                'INTEGRAÇÃO', 'STATUS INEGRAÇÃO', 'MONTAGEM FINAL', 'STATUS MF',
                'STATUS DO PROCESSO', 'DATA PCP', 'STATUS']
    if headers != expected:
        raise ValueError(f'Cabeçalho inesperado em {SHEET}!{HEADER_ROW}: {headers!r}')

    records = []
    for row_values in rows:
        values = {col: row_values[col - 1] if col - 1 < len(row_values) else None for col in SOURCE_COLUMNS}
        if not text(values.get(3)):
            continue
        records.append(build_record(values))

    status_counts: dict[str, int] = {}
    process_counts: dict[str, int] = {}
    for row in records:
        status = row['productionStatus'] or 'SEM STATUS'
        process = row['processStatus'] or 'SEM STATUS DO PROCESSO'
        status_counts[status] = status_counts.get(status, 0) + 1
        process_counts[process] = process_counts.get(process, 0) + 1

    payload = {
        'sourceFile': INPUT.name,
        'sourceSheet': SHEET,
        'generatedAt': date.today().isoformat(),
        'sourceHeaderRow': HEADER_ROW,
        'selectedColumns': ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'AC'],
        'ignoredColumns': ['Y', 'Z', 'AA', 'AB', 'AD'],
        'stageColumns': [
            {'name': name, 'plannedColumn': planned, 'statusColumn': status}
            for name, planned, status in STAGE_DEFINITIONS
        ],
        'summary': {
            'totalENs': len(records),
            'statusCounts': status_counts,
            'processStatusCounts': process_counts,
        },
        'records': records,
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {OUTPUT} with {len(records)} records')


if __name__ == '__main__':
    main()
