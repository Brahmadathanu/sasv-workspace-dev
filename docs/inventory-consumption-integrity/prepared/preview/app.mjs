import { summarizeCanonicalConsumption } from '/approval-c-consumption-summary.mjs';
import { plannerPreview, monthsOfStock } from '/contracts.mjs';

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
const selector = document.querySelector('#surface');
const output = document.querySelector('tbody');
const status = document.querySelector('#status');

function render(fixtures) {
  const surface = selector.value;
  output.replaceChildren(...fixtures.map(({ name, rows, dates, stock, plan }) => {
    const history = summarizeCanonicalConsumption(rows, dates);
    const planner = surface === 'explorer' ? null : plannerPreview(surface, plan, history);
    const average = { ...history, quantity: history.quantity === null ? null : history.quantity / dates.length };
    const mos = monthsOfStock(stock, average);
    const tr = document.createElement('tr');
    const recommendation = surface === 'ccf' ? planner?.illustrative_ccf_floor : planner?.recommended_qty;
    const quantities = [name, planner?.consumption_status ?? history.status, history.quantity,
      mos.quantity, recommendation ?? null];
    for (const value of quantities) {
      const td = document.createElement('td');
      td.textContent = value === null ? 'Unavailable' : String(value);
      tr.append(td);
    }
    return tr;
  }));
}

const response = await fetch('/fixtures');
if (response.ok) {
  const fixtures = await response.json();
  status.textContent = 'Fixture reader verified';
  render(fixtures);
  selector.addEventListener('change', () => render(fixtures));
} else {
  status.textContent = response.status === 403 ? 'Reader role required' : response.status === 503 ? 'Offline: protected data unavailable' : 'Sign in to load fixture data';
}
