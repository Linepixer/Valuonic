// Shared by every price/portfolio chart so their axes and tooltips read the same way, and by the date filters.
// Days are calendar days in Argentina, like the history the API returns, so they never go through UTC.

// Built from the parts so "2026-10-17" stays that calendar day; new Date(iso) would read it as UTC midnight.
export const toLocalDate = (iso) => {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
};

// The local day of a Date as "YYYY-MM-DD"; toISOString() would give the UTC one, already tomorrow after 21:00.
export const toIsoDate = (date) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

// Every day of the last year up to today, so a chart with nothing to show yet still has real dates on its axis.
export const lastYearDays = (today = new Date()) => Array.from({ length: 366 }, (_, i) => (
  toIsoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 365 + i))
));

const formatDayMonth = (iso) => toLocalDate(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });

const formatMonthYear = (iso) => toLocalDate(iso).toLocaleDateString('es-AR', { month: 'short', year: 'numeric' });

const DAY_MS = 86400000;

// "17 oct" fits up to a year of data; beyond that the axis needs the year instead of the day, and only the first
// day of each month can carry a label, or the same month would show up twice.
export const dateAxisProps = (data) => {
  const days = data.map(d => d.date);
  if (days.length === 0 || toLocalDate(days.at(-1)) - toLocalDate(days[0]) < 367 * DAY_MS) {
    return { tickFormatter: formatDayMonth };
  }
  return {
    tickFormatter: formatMonthYear,
    ticks: days.filter((day, i) => i === 0 || day.slice(0, 7) !== days[i - 1].slice(0, 7)),
  };
};

export const formatTooltipDate = (iso) => `${formatDayMonth(iso)} ${toLocalDate(iso).getFullYear()}`;
