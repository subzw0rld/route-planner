const pad2 = (value: number): string => String(value).padStart(2, '0');

/**
 * Formats a Date into `dd-mm-yy HH:mm` suffix required for all saved trips.
 */
export function formatTripDateTimeSuffix(date: Date): string {
  const day = pad2(date.getDate());
  const month = pad2(date.getMonth() + 1);
  const year = pad2(date.getFullYear() % 100);
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  return `${day}-${month}-${year} ${hours}:${minutes}`;
}

export interface FormatTripNameInput {
  customName?: string | null;
  originName: string;
  destinationName: string;
  date?: Date;
}

/**
 * Builds the canonical saved trip name. Uses `customName` when provided,
 * otherwise `Origin - Destination`, and always ensures the `dd-mm-yy HH:mm` suffix.
 */
export function formatTripName({
  customName,
  originName,
  destinationName,
  date = new Date(),
}: FormatTripNameInput): string {
  const suffix = formatTripDateTimeSuffix(date);
  const trimmedCustom = customName?.trim();
  const baseName =
    trimmedCustom && trimmedCustom.length > 0
      ? trimmedCustom
      : `${originName.trim()} - ${destinationName.trim()}`;

  if (baseName.endsWith(` ${suffix}`) || baseName === suffix) {
    return baseName;
  }

  return `${baseName} ${suffix}`;
}
