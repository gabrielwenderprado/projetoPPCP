(function installPlanMonthDemand(global) {
  'use strict';

  function numberValue(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    const parsed = Number(String(value ?? '').replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function syncPlanMonthDemands({ items = [], planMonth = {}, resolveStructure }) {
    const periods = Array.isArray(planMonth.periods) ? planMonth.periods : [];
    const demandByCode = new Map();
    const unmatchedModels = new Set();
    const resolver = typeof resolveStructure === 'function' ? resolveStructure : () => [];

    (planMonth.models || []).forEach(modelEntry => {
      const components = resolver(modelEntry.modelo) || [];
      if (!components.length) {
        const quantities = periods.map(period => numberValue(modelEntry.quantidades?.[period.key] ?? modelEntry.quantidades?.[period.month]));
        if (quantities.some(quantity => quantity > 0)) unmatchedModels.add(String(modelEntry.modelo || ''));
        return;
      }
      periods.forEach(period => {
        const plannedMachines = numberValue(modelEntry.quantidades?.[period.key] ?? modelEntry.quantidades?.[period.month]);
        if (!plannedMachines) return;
        components.forEach(component => {
          const code = String(component.code || '').trim();
          if (!code) return;
          const byPeriod = demandByCode.get(code) || {};
          byPeriod[period.key] = numberValue(byPeriod[period.key]) + numberValue(component.quantity) * plannedMachines;
          demandByCode.set(code, byPeriod);
        });
      });
    });

    items.forEach(item => {
      const planned = demandByCode.get(String(item.code || '').trim()) || {};
      item.demands = Object.fromEntries(periods.map(period => [
        `DEM ${period.key}`, numberValue(planned[period.key])
      ]));
    });

    return {
      periods,
      demandByCode,
      unmatchedModels: [...unmatchedModels],
      itemsWithDemand: items.filter(item => Object.values(item.demands || {}).some(value => numberValue(value) > 0)).length,
      totalDemand: items.reduce((sum, item) => sum + Object.values(item.demands || {}).reduce((subtotal, value) => subtotal + numberValue(value), 0), 0)
    };
  }

  global.PCPPlanMonthDemand = Object.freeze({ syncPlanMonthDemands, numberValue });
  if (typeof module !== 'undefined' && module.exports) module.exports = global.PCPPlanMonthDemand;
})(typeof window !== 'undefined' ? window : globalThis);
