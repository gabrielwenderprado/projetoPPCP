#!/usr/bin/env python3
"""Importa o catálogo fixo do workbook Kanban para o JSON usado pelo dashboard.

Uso: python3 scripts/importar_catalogo_kanban.py [workbook.xlsx] [catalogo.json]
Por omissão, lê data/kanban-catalog-source.xlsx e grava data/kanban-catalog.json.
O estoque dinâmico não é copiado deste Excel: vem da Explosão carregada no dashboard.
"""
from __future__ import annotations

import json
import re
import sys
import unicodedata
from datetime import date
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = ROOT / "data" / "kanban-catalog-source.xlsx"
DEFAULT_OUTPUT = ROOT / "data" / "kanban-catalog.json"


def clean_text(value: Any) -> str:
    return " ".join(str(value or "").replace("\xa0", " ").split())


def normalized_text(value: Any) -> str:
    return unicodedata.normalize("NFKD", clean_text(value)).encode("ascii", "ignore").decode("ascii").casefold()


def parse_number(value: Any) -> float | int | None:
    if isinstance(value, bool) or value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return int(value) if float(value).is_integer() else float(value)
    text = clean_text(value).replace(".", "").replace(",", ".")
    try:
        number = float(text)
        return int(number) if number.is_integer() else number
    except ValueError:
        return None


def maximum_value(value: Any, minimum: int | float | None) -> int | float | None:
    number = parse_number(value)
    if number is not None:
        return number
    formula = str(value or "").replace(" ", "")
    match = re.fullmatch(r"=[A-Z]+\d+\*([0-9]+(?:\.[0-9]+)?)", formula, re.I)
    if match and minimum is not None:
        result = minimum * float(match.group(1))
        return int(result) if result.is_integer() else result
    return None


def import_catalog(source: Path) -> dict[str, Any]:
    workbook = load_workbook(source, data_only=False, read_only=True)
    categories: list[str] = []
    by_code: dict[str, dict[str, Any]] = {}

    for sheet in workbook.worksheets:
        if sheet.title.strip().casefold() == "estoque":
            continue
        header_row = None
        for row_number, row in enumerate(sheet.iter_rows(values_only=True), start=1):
            values = [normalized_text(value) for value in row[:6]]
            first = values[0] if values else ""
            joined = " ".join(values)
            if "codigo" in first and "descri" in joined and ("udm" in joined or "unidade" in joined):
                header_row = row_number
                break
        if header_row is None:
            continue
        categories.append(sheet.title)

        for row in sheet.iter_rows(min_row=header_row + 1, values_only=True):
            if not row or row[0] is None:
                continue
            code = clean_text(row[0])
            if not code or code.startswith("=") or code.casefold() == "#value!":
                continue
            description = clean_text(row[1] if len(row) > 1 else "")
            unit = clean_text(row[2] if len(row) > 2 else "") or "UN"
            minimum = parse_number(row[4] if len(row) > 4 else None)
            maximum = maximum_value(row[5] if len(row) > 5 else None, minimum)
            if minimum is None:
                raise ValueError(f"Estoque mínimo ausente ou inválido para {code} na aba {sheet.title}.")

            if code not in by_code:
                by_code[code] = {
                    "code": code,
                    "description": description,
                    "unit": unit,
                    "minimum": minimum,
                    "maximum": maximum,
                    "categories": [sheet.title],
                }
            else:
                item = by_code[code]
                if sheet.title not in item["categories"]:
                    item["categories"].append(sheet.title)
                item["minimum"] = max(item["minimum"], minimum)
                if item["maximum"] is None:
                    item["maximum"] = maximum
                if not item["description"]:
                    item["description"] = description

    if not categories or not by_code:
        raise ValueError("Não foram encontradas abas de categoria com itens Kanban.")

    return {
        "sourceWorkbook": source.name,
        "generatedAt": date.today().isoformat(),
        "categories": categories,
        "items": list(by_code.values()),
    }


def main() -> None:
    source = Path(sys.argv[1]).expanduser().resolve() if len(sys.argv) > 1 else DEFAULT_SOURCE
    output = Path(sys.argv[2]).expanduser().resolve() if len(sys.argv) > 2 else DEFAULT_OUTPUT
    catalog = import_catalog(source)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"KANBAN_CATALOG_OK categories={len(catalog['categories'])} rows={len(catalog['items'])} output={output}")


if __name__ == "__main__":
    main()
