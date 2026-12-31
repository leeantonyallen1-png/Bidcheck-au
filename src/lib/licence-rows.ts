export type LicenceRow = { name: string; jurisdiction: string; expiry?: string };

export function updateLicenceRow(rows: LicenceRow[], index: number, patch: Partial<LicenceRow>): LicenceRow[] {
  return rows.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row));
}
