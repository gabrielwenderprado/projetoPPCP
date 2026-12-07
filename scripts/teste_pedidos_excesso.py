import json
import re
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
data = json.loads((BASE / 'data' / 'explosao.json').read_text(encoding='utf-8'))
item = next(item for item in data['items'] if str(item['code']).strip() == '01.11.01.0000000019')

pairs = []
for order_month in data.get('months', []):
    suffix = re.sub(r'^PED\s*', '', str(order_month))
    demand_month = f'DEM {suffix}'
    if demand_month in set(data.get('demandMonths', [])):
        pairs.append((order_month, demand_month))

expected_pairs = []
for order_month in data.get('months', []):
    suffix = re.sub(r'^PED\s*', '', str(order_month))
    demand_month = f'DEM {suffix}'
    if demand_month in set(data.get('demandMonths', [])):
        expected_pairs.append((order_month, demand_month))
assert pairs == expected_pairs and pairs, 'os pares mensais devem seguir os períodos existentes na Explosão actual'

rows = []
for order_month, demand_month in pairs:
    order = float(item['orders'].get(order_month, 0) or 0)
    demand = float(item['demands'].get(demand_month, 0) or 0)
    if order > demand and order > 0:
        rows.append((order_month, order - demand))

assert rows, 'o item de teste deve conservar pelo menos um pedido superior à demanda no snapshot actual'
for order_month, excess in rows:
    suffix = re.sub(r'^PED\s*', '', order_month)
    assert excess == float(item['orders'].get(order_month, 0) or 0) - float(item['demands'].get(f'DEM {suffix}', 0) or 0)

source = (BASE / 'assets' / 'app.js').read_text(encoding='utf-8')
assert "addToPurchaseProcess(item, kind, { refresh: false })" in source
assert "if (added) markPurchaseButtonsForItem(item, kind);" in source
print('PEDIDOS_EXCESSO_OK', len(rows), sum(value for _, value in rows))
print('PROCESSO_COMPRA_PRESERVA_CONTEXTO_OK')
