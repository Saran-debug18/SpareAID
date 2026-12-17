import { parse as parseCsv } from "csv-parse/sync";
import ExcelJS from "exceljs";
import { IMPORT_ACCEPTED_EXTENSIONS } from "./config.ts";

/**
 * Read an .xlsx or .csv stock list into raw rows.
 *
 * This module does not trust filenames or cell contents. It reads values only:
 * XLSX formula cells use the cached result (or null) and macros are never run.
 * Rows keep their original spreadsheet row number and raw cell values.
 */

export type ImportFileType = "xlsx" | "csv";
export type RawCell = string | number | boolean | null;

export type RawRowData = {
  cells: RawCell[];
  columns: Record<string, RawCell>;
  headersDetected: boolean;
  warnings: string[];
};

export type ParsedImportRow = {
  rowNumber: number;
  rawData: RawRowData;
  rawText: string;
};

export type ParsedImportFile = {
  fileType: ImportFileType;
  headers: string[];
  headersDetected: boolean;
  rows: ParsedImportRow[];
  warnings: string[];
};

export type ImportFileErrorCode =
  | "UNSUPPORTED_TYPE"
  | "INVALID_MIME"
  | "EMPTY_FILE"
  | "TOO_LARGE"
  | "CORRUPT_FILE"
  | "TOO_MANY_ROWS"
  | "NO_ROWS";

export class ImportFileError extends Error {
  code: ImportFileErrorCode;
  status: number;

  constructor(code: ImportFileErrorCode, status: number, message: string) {
    super(message);
    this.name = "ImportFileError";
    this.code = code;
    this.status = status;
  }
}

const CSV_MIMES = new Set([
  "text/csv",
  "application/csv",
  "text/plain",
  "application/vnd.ms-excel",
  "application/octet-stream",
]);

const XLSX_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream",
]);

export function detectFileType(filename: string): ImportFileType {
  const lower = (filename ?? "").trim().toLowerCase();
  for (const extension of IMPORT_ACCEPTED_EXTENSIONS) {
    if (lower.endsWith(extension)) return extension.slice(1) as ImportFileType;
  }
  throw new ImportFileError(
    "UNSUPPORTED_TYPE",
    415,
    "Only .xlsx and .csv files are supported.",
  );
}

export function validateImportFileMeta(params: {
  filename: string;
  mimeType: string;
  size: number;
  maxBytes: number;
}): ImportFileType {
  const fileType = detectFileType(params.filename);
  if (!Number.isFinite(params.size) || params.size <= 0) {
    throw new ImportFileError(
      "EMPTY_FILE",
      422,
      "The file is empty. Upload a file with a header and at least one data row.",
    );
  }
  if (params.size > params.maxBytes) {
    const mb = Math.max(1, Math.round(params.maxBytes / (1024 * 1024)));
    throw new ImportFileError(
      "TOO_LARGE",
      413,
      `The file is larger than the ${mb} MB upload limit.`,
    );
  }

  const mime = (params.mimeType ?? "").split(";")[0].trim().toLowerCase();
  const allowed = fileType === "csv" ? CSV_MIMES : XLSX_MIMES;
  if (!mime || !allowed.has(mime)) {
    throw new ImportFileError(
      "INVALID_MIME",
      415,
      `The file type does not match the .${fileType} extension. Upload a real .${fileType} file.`,
    );
  }
  return fileType;
}

// --------------------------------------------------------------- headers ---

const HEADER_ALIASES: Record<string, string[]> = {
  description: [
    "description",
    "desc",
    "part description",
    "item description",
    "item",
    "part name",
    "name",
    "detail",
    "details",
    "bezeichnung",
    "benennung",
    "mo ta",
  ],
  designation: [
    "designation",
    "part designation",
    "part number",
    "part no",
    "partno",
    "p n",
    "pn",
    "catalog no",
    "catalogue no",
    "catalog number",
    "code",
    "model",
    "type",
    "ref",
    "reference",
    "artikelnummer",
    "ky hieu",
  ],
  manufacturer: [
    "manufacturer",
    "maker",
    "brand",
    "mfg",
    "make",
    "supplier",
    "hersteller",
    "marke",
    "hang san xuat",
  ],
  quantity: [
    "quantity",
    "qty",
    "qty pcs",
    "stock",
    "on hand",
    "count",
    "amount",
    "available",
    "menge",
    "stuck",
    "stk",
    "so luong",
  ],
  unit: ["unit", "uom", "units", "don vi"],
  condition: ["condition", "state", "zustand", "tinh trang"],
  category: ["category", "group", "class", "familie", "kategorie", "nhom"],
  boreMm: [
    "bore",
    "bore mm",
    "bore diameter",
    "inside diameter",
    "inner diameter",
    "id",
    "bohrung",
    "duong kinh trong",
  ],
  outerDiameterMm: [
    "outer diameter",
    "outside diameter",
    "outer dia",
    "od",
    "od mm",
    "aussendurchmesser",
    "duong kinh ngoai",
  ],
  widthMm: [
    "width",
    "width mm",
    "thickness",
    "breadth",
    "breite",
    "chieu rong",
  ],
  manufacturerPartNumber: [
    "manufacturer part number",
    "manufacturer part no",
    "mpn",
    "oem",
    "oem number",
    "oem part number",
    "article number",
    "art no",
    "hersteller nummer",
  ],
  binLocation: [
    "bin",
    "bin location",
    "location",
    "shelf",
    "rack",
    "storage",
    "storage location",
    "lagerplatz",
    "vi tri",
  ],
  additionalSpecifications: [
    "specification",
    "specifications",
    "spec",
    "specs",
    "notes",
    "note",
    "remarks",
    "comment",
    "comments",
    "extra",
    "additional info",
    "ghi chu",
  ],
};

const NORMALIZED_ALIASES: { alias: string; canonical: string }[] = Object.entries(
  HEADER_ALIASES,
)
  .flatMap(([canonical, aliases]) =>
    aliases.map((alias) => ({
      alias: normalizeHeaderText(alias),
      canonical,
    })),
  )
  .filter((entry) => entry.alias.length > 0)
  .sort((a, b) => b.alias.length - a.alias.length);

function normalizeHeaderText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function matchHeader(raw: string): string | null {
  const normalized = normalizeHeaderText(raw);
  if (!normalized) return null;
  // A header label is short. Long description text that happens to contain
  // a word like "qty" must not turn a data row into a header row.
  if (normalized.length > 40 || normalized.split(" ").length > 5) return null;
  for (const entry of NORMALIZED_ALIASES) {
    if (
      normalized === entry.alias ||
      normalized.startsWith(`${entry.alias} `) ||
      normalized.endsWith(` ${entry.alias}`) ||
      normalized.includes(` ${entry.alias} `)
    ) {
      return entry.canonical;
    }
  }
  return null;
}

const HEADER_KEY_ORDER = Object.keys(HEADER_ALIASES);

function toCellText(cell: RawCell): string {
  if (cell === null || cell === undefined) return "";
  return String(cell);
}

function rowIsBlank(cells: RawCell[]): boolean {
  return cells.every((cell) => toCellText(cell).trim().length === 0);
}

function safeColumnKey(header: string, index: number, used: Set<string>): string {
  const trimmed = header.trim();
  let base = trimmed.length > 0 ? trimmed.slice(0, 80) : `Column ${index + 1}`;
  if (["__proto__", "constructor", "prototype"].includes(base.toLowerCase())) {
    base = `Column ${index + 1} (${base})`;
  }
  let key = base;
  let suffix = 2;
  while (used.has(key)) {
    key = `${base} (${suffix})`;
    suffix += 1;
  }
  used.add(key);
  return key;
}

type GridRow = { rowNumber: number; cells: RawCell[]; warnings: string[] };

function detectHeader(
  grid: GridRow[],
): { index: number; map: (string | null)[]; recognized: number } | null {
  const scan = grid.slice(0, 20);
  let best: { index: number; map: (string | null)[]; recognized: number } | null = null;
  for (let i = 0; i < scan.length; i += 1) {
    const row = scan[i];
    if (rowIsBlank(row.cells)) continue;
    const map = row.cells.map((cell) => matchHeader(toCellText(cell)));
    const recognized = map.filter((entry) => entry !== null).length;
    if (recognized === 0) continue;
    if (!best || recognized > best.recognized) {
      best = { index: i, map, recognized };
    }
    // Two or more recognised headers is a strong signal. Stop at the first one.
    if (recognized >= 2) break;
  }
  return best;
}

function buildRowsFromGrid(
  grid: GridRow[],
  headerIndex: number | null,
  knownMap: (string | null)[] | null,
  headersDetected: boolean,
): ParsedImportFile["rows"] {
  const dataGrid = headerIndex === null ? grid : grid.slice(headerIndex + 1);
  const maxColumns = dataGrid.reduce(
    (max, row) => Math.max(max, row.cells.length),
    knownMap?.length ?? 0,
  );

  const rawHeaders: string[] = [];
  if (headerIndex !== null) {
    const headerCells = grid[headerIndex].cells;
    for (let i = 0; i < maxColumns; i += 1) {
      const text = toCellText(headerCells[i] ?? null).trim();
      rawHeaders.push(text);
    }
  }

  const used = new Set<string>();
  const keys: string[] = [];
  const canonical: (string | null)[] = [];
  for (let i = 0; i < maxColumns; i += 1) {
    if (headerIndex !== null) {
      keys.push(safeColumnKey(rawHeaders[i] ?? "", i, used));
      canonical.push(knownMap?.[i] ?? null);
    } else {
      keys.push(`Column ${i + 1}`);
      canonical.push(null);
    }
  }

  const rows: ParsedImportRow[] = [];
  for (const source of dataGrid) {
    if (rowIsBlank(source.cells)) continue;
    const cells: RawCell[] = [];
    for (let i = 0; i < maxColumns; i += 1) {
      cells.push(source.cells[i] ?? null);
    }

    const columns: Record<string, RawCell> = {};
    const warnings = [...source.warnings];
    for (let i = 0; i < keys.length; i += 1) {
      columns[keys[i]] = cells[i] ?? null;
    }
    if (headerIndex !== null && source.cells.length > keys.length) {
      const extra = source.cells.length - keys.length;
      warnings.push(`Row has ${extra} extra cell${extra === 1 ? "" : "s"} beyond the header row.`);
    }

    const rawText = source.cells
      .map((cell) => toCellText(cell).trim())
      .filter((text) => text.length > 0)
      .join(" | ");

    rows.push({
      rowNumber: source.rowNumber,
      rawData: {
        cells,
        columns,
        headersDetected,
        warnings,
      },
      rawText,
    });
  }

  return rows;
}

function flagDuplicateRawRows(rows: ParsedImportRow[]): void {
  const seen = new Map<string, number>();
  for (const row of rows) {
    const signature = row.rawData.cells
      .map((cell) => toCellText(cell).trim().toLowerCase())
      .filter(Boolean)
      .join("\u001f");
    if (!signature) continue;
    const first = seen.get(signature);
    if (first !== undefined) {
      row.rawData.warnings.push(
        `Duplicate raw row: same cells as row ${first}.`,
      );
    } else {
      seen.set(signature, row.rowNumber);
    }
  }
}

// ------------------------------------------------------------------ CSV ---

function detectDelimiter(text: string): string {
  // A title line above the header may have no delimiter. Count over the first
  // few non-empty lines so the real table determines the separator.
  const lines = text
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .slice(0, 5);
  const candidates = [",", ";", "\t"];
  let best = ",";
  let bestCount = 0;
  for (const candidate of candidates) {
    const count = lines.reduce(
      (total, line) => total + (line.split(candidate).length - 1),
      0,
    );
    if (count > bestCount) {
      bestCount = count;
      best = candidate;
    }
  }
  return best;
}

function parseCsvBuffer(buffer: Buffer, filename: string): GridRow[] {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    throw new ImportFileError(
      "CORRUPT_FILE",
      422,
      "The CSV file is not valid UTF-8 text.",
    );
  }
  if (text.includes("\u0000")) {
    throw new ImportFileError(
      "CORRUPT_FILE",
      422,
      "The CSV file contains binary data and cannot be read as text.",
    );
  }

  const delimiter = detectDelimiter(text);
  let records: { record: string[]; info: { lines: number } }[];
  try {
    records = parseCsv(text, {
      delimiter,
      bom: true,
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: false,
      trim: false,
      info: true,
    }) as unknown as { record: string[]; info: { lines: number } }[];
  } catch {
    throw new ImportFileError(
      "CORRUPT_FILE",
      422,
      "The CSV file could not be parsed. Check its quoting and line endings.",
    );
  }

  const grid: GridRow[] = [];
  let rowNumber = 0;
  for (const entry of records) {
    rowNumber += 1;
    const cells = entry.record.map((cell) => cell ?? "");
    if (rowIsBlank(cells)) continue;
    // `info.lines` is the physical line where the record ends; for normal
    // single-line rows it matches the spreadsheet row number.
    const number =
      typeof entry.info?.lines === "number" && entry.info.lines > 0
        ? entry.info.lines
        : rowNumber;
    grid.push({ rowNumber: number, cells, warnings: [] });
  }
  void filename;
  return grid;
}

// ----------------------------------------------------------------- XLSX ---

function rawCellFromExcel(value: ExcelJS.CellValue | undefined): RawCell {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    const record = value as unknown as Record<string, unknown>;
    // Formula cells: read the cached result only. Never evaluate the formula.
    if ("formula" in record || "sharedFormula" in record) {
      const result = record.result;
      if (result === null || result === undefined) return null;
      return rawCellFromExcel(result as ExcelJS.CellValue);
    }
    if ("richText" in record && Array.isArray(record.richText)) {
      return (record.richText as { text?: string }[])
        .map((part) => part.text ?? "")
        .join("");
    }
    if ("text" in record && typeof record.text === "string") return record.text;
    if ("result" in record) {
      return rawCellFromExcel(record.result as ExcelJS.CellValue);
    }
    if (value instanceof Error) return null;
  }
  return String(value);
}

async function parseXlsxBuffer(buffer: Buffer): Promise<GridRow[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new ImportFileError(
      "CORRUPT_FILE",
      422,
      "The XLSX file could not be read. It may be damaged or not a real Excel workbook.",
    );
  }

  let worksheet: ExcelJS.Worksheet | null = null;
  for (const sheet of workbook.worksheets) {
    if (sheet.actualRowCount > 0) {
      worksheet = sheet;
      break;
    }
  }
  if (!worksheet) {
    throw new ImportFileError(
      "NO_ROWS",
      422,
      "The workbook has no worksheet with data.",
    );
  }

  const grid: GridRow[] = [];
  let maxColumns = 0;
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    let cells: RawCell[] = [];
    const warnings: string[] = [];
    if (Array.isArray(row.values)) {
      const values = row.values as unknown[];
      cells = values.slice(1).map((value) => rawCellFromExcel(value as ExcelJS.CellValue));
    } else {
      const last = Math.max(row.cellCount, worksheet!.columnCount);
      for (let column = 1; column <= last; column += 1) {
        const cell = row.getCell(column);
        if (cell.value && typeof cell.value === "object" && ("formula" in cell.value || "sharedFormula" in cell.value)) {
          warnings.push(`Row ${rowNumber}, column ${column}: formula read from cached value only.`);
        }
        cells.push(rawCellFromExcel(cell.value));
      }
    }
    while (cells.length > 0 && toCellText(cells[cells.length - 1]).trim() === "") {
      cells.pop();
    }
    if (rowIsBlank(cells)) return;
    maxColumns = Math.max(maxColumns, cells.length);
    grid.push({ rowNumber, cells, warnings });
  });

  // Keep a rectangular grid so header columns line up across rows.
  for (const row of grid) {
    while (row.cells.length < maxColumns) row.cells.push(null);
  }
  return grid;
}

// --------------------------------------------------------------- public ---

const MAX_XLSX_ZIP_ENTRIES = 250;
const MAX_XLSX_COMPRESSION_RATIO = 100;

/**
 * Inspect ZIP central directory metadata before handing the buffer to ExcelJS
 * so decompression bombs, extreme XML bloat, and macro payloads are rejected
 * with bounded memory usage.
 */
export function inspectXlsxZipContainer(
  buffer: Buffer,
  options: { maxUncompressedBytes?: number; maxEntries?: number } = {},
): void {
  const maxEntries = options.maxEntries ?? MAX_XLSX_ZIP_ENTRIES;
  const maxUncompressedBytes = options.maxUncompressedBytes ?? 25 * 1024 * 1024;

  if (buffer.length < 22 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new ImportFileError(
      "CORRUPT_FILE",
      422,
      "The XLSX file is damaged or not a real Excel workbook.",
    );
  }

  // Locate End of Central Directory (PK\x05\x06) scanning backwards up to 64 KB comment window.
  const searchStart = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= searchStart; offset -= 1) {
    if (
      buffer[offset] === 0x50 &&
      buffer[offset + 1] === 0x4b &&
      buffer[offset + 2] === 0x05 &&
      buffer[offset + 3] === 0x06
    ) {
      eocdOffset = offset;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new ImportFileError(
      "CORRUPT_FILE",
      422,
      "The XLSX archive header is malformed or truncated.",
    );
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (
    totalEntries === 0xffff ||
    centralDirSize === 0xffffffff ||
    centralDirOffset === 0xffffffff
  ) {
    throw new ImportFileError(
      "TOO_LARGE",
      413,
      "The XLSX archive exceeds supported size limits.",
    );
  }

  if (totalEntries === 0 || totalEntries > maxEntries) {
    throw new ImportFileError(
      totalEntries === 0 ? "CORRUPT_FILE" : "TOO_LARGE",
      totalEntries === 0 ? 422 : 413,
      totalEntries === 0
        ? "The XLSX archive contains no entries."
        : `The XLSX archive contains too many XML entries (${totalEntries}; limit is ${maxEntries}).`,
    );
  }

  if (
    centralDirOffset >= eocdOffset ||
    centralDirOffset + centralDirSize > eocdOffset
  ) {
    throw new ImportFileError(
      "CORRUPT_FILE",
      422,
      "The XLSX archive directory table is malformed.",
    );
  }

  let cursor = centralDirOffset;
  let parsedEntries = 0;
  let totalUncompressed = 0;

  while (cursor + 46 <= centralDirOffset + centralDirSize && parsedEntries < totalEntries) {
    if (
      buffer[cursor] !== 0x50 ||
      buffer[cursor + 1] !== 0x4b ||
      buffer[cursor + 2] !== 0x01 ||
      buffer[cursor + 3] !== 0x02
    ) {
      throw new ImportFileError(
        "CORRUPT_FILE",
        422,
        "The XLSX central directory entry signature is invalid.",
      );
    }

    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);

    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw new ImportFileError(
        "TOO_LARGE",
        413,
        "The XLSX archive contains an oversized compressed entry.",
      );
    }

    const entryEnd = cursor + 46 + nameLen + extraLen + commentLen;
    if (entryEnd > buffer.length) {
      throw new ImportFileError(
        "CORRUPT_FILE",
        422,
        "The XLSX archive entry header extends past the file length.",
      );
    }

    const entryName = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLen).toLowerCase();
    if (entryName.endsWith("vbaproject.bin") || entryName.includes("../")) {
      throw new ImportFileError(
        "CORRUPT_FILE",
        422,
        "Unsupported macro or unsafe archive path inside XLSX upload.",
      );
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > maxUncompressedBytes) {
      throw new ImportFileError(
        "TOO_LARGE",
        413,
        "The uncompressed XLSX content exceeds safe memory limits.",
      );
    }

    if (uncompressedSize > 1024 * 1024) {
      const ratio = uncompressedSize / Math.max(1, compressedSize);
      if (ratio > MAX_XLSX_COMPRESSION_RATIO) {
        throw new ImportFileError(
          "TOO_LARGE",
          413,
          "The XLSX archive compression ratio exceeds safe decompression limits.",
        );
      }
    }

    cursor = entryEnd;
    parsedEntries += 1;
  }
}

export async function parseSpreadsheet(params: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  maxBytes: number;
  maxRows: number;
}): Promise<ParsedImportFile> {
  const fileType = validateImportFileMeta({
    filename: params.filename,
    mimeType: params.mimeType,
    size: params.buffer.length,
    maxBytes: params.maxBytes,
  });

  let grid: GridRow[];
  if (fileType === "csv") {
    grid = parseCsvBuffer(params.buffer, params.filename);
  } else {
    inspectXlsxZipContainer(params.buffer, {
      maxUncompressedBytes: Math.max(25 * 1024 * 1024, params.maxBytes * 10),
    });
    grid = await parseXlsxBuffer(params.buffer);
  }

  if (grid.length === 0) {
    throw new ImportFileError(
      "NO_ROWS",
      422,
      "The file has no data rows.",
    );
  }

  const detected = detectHeader(grid);
  const headersDetected = detected !== null;
  const preamble = detected ? grid.slice(0, detected.index).filter((row) => !rowIsBlank(row.cells)) : [];
  const rows = buildRowsFromGrid(
    grid,
    detected ? detected.index : null,
    detected ? detected.map : null,
    headersDetected,
  );

  if (rows.length === 0) {
    throw new ImportFileError(
      "NO_ROWS",
      422,
      "The file has a header but no data rows.",
    );
  }

  if (rows.length > params.maxRows) {
    throw new ImportFileError(
      "TOO_MANY_ROWS",
      422,
      `The file has ${rows.length} data rows. The limit is ${params.maxRows} rows per import.`,
    );
  }

  flagDuplicateRawRows(rows);

  const headers: string[] = [];
  if (detected) {
    for (let i = 0; i < (detected.map?.length ?? 0); i += 1) {
      const label = toCellText(grid[detected.index].cells[i] ?? null).trim();
      headers.push(label || `Column ${i + 1}`);
    }
  }
  // Keep canonical header labels available for the caller without changing raw keys.
  void HEADER_KEY_ORDER;

  const warnings: string[] = [];
  if (!headersDetected) {
    warnings.push(
      "No recognised header row was found. Raw columns were labelled Column 1, Column 2, and sent to AI extraction as they are.",
    );
  }
  if (preamble.length > 0) {
    warnings.push(
      `${preamble.length} row${preamble.length === 1 ? "" : "s"} before the header were skipped.`,
    );
  }
  if (rows.some((row) => row.rawData.warnings.length > 0)) {
    warnings.push("Some rows have layout or duplicate warnings. Review them before approval.");
  }

  return {
    fileType,
    headers: headers.length > 0 ? headers : Object.keys(rows[0].rawData.columns),
    headersDetected,
    rows,
    warnings,
  };
}

export { matchHeader };
