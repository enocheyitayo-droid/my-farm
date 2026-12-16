// Older writes passed JSON text to the driver's own JSON serializer.
// Decode on read so existing Neon records need no destructive migration.
export function decodeData(value, column) {
  if (column.name !== 'data' || typeof value !== 'string') return value;
  try {
    for (let i = 0; i < 3 && typeof value === 'string'; i++) {
      value = JSON.parse(value);
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    // Keep the remaining orders visible if a single row is malformed.
  }
  return { dataError: 'Unreadable saved details. Check the original Neon row.' };
}
