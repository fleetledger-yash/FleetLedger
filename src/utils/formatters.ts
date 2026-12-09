export function formatINR(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return '—';
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(amount);
}

export function formatNumberIN(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  return new Intl.NumberFormat('en-IN').format(value);
}

export function formatDateIST(isoOrDateString: string): string {
  if (!isoOrDateString) return '—';
  const parsed = new Date(isoOrDateString);
  if (Number.isNaN(parsed.getTime())) {
    return isoOrDateString;
  }
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function formatDateTimeIST(isoString: string): string {
  if (!isoString) return '—';
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(parsed);
}

/**
 * Formats a Firestore Timestamp (having .toDate()) or Date/string into IST.
 * Returns 'Pending server time...' when a local optimistic snapshot has not yet
 * received its resolved serverTimestamp() from Firestore.
 */
export function formatFirestoreTimestampIST(value: unknown): string {
  if (value === null || value === undefined) {
    return 'Pending server time...';
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    const d = (value as { toDate: () => Date }).toDate();
    return formatDateTimeIST(d.toISOString());
  }
  if (value instanceof Date) {
    return formatDateTimeIST(value.toISOString());
  }
  if (typeof value === 'string') {
    return formatDateTimeIST(value);
  }
  return 'Pending server time...';
}
