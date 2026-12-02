const dayMs = 86400000;
const hongKongOffset = 8 * 3600000;

// Use Hong Kong calendar days for both the axis and the records, including midnight.
export function dailyTrend(records, dateField, end = Date.now(), start = null) {
  const last = Math.floor((end + hongKongOffset) / dayMs);
  const first = start === null ? last - 6 : Math.max(last - 6, Math.floor((start + hongKongOffset) / dayMs));
  const days = Array.from({length:last - first + 1}, (_, i) => ({
    date:new Date((first + i) * dayMs).toISOString().slice(0, 10), value:0,
  }));
  for (const record of records) {
    const index = Math.floor((Date.parse(record[dateField]) + hongKongOffset) / dayMs) - first;
    if (days[index]) days[index].value++;
  }
  return days;
}
