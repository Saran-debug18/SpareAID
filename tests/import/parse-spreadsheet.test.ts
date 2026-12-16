import assert from "node:assert/strict";
import { describe, it } from "node:test";
import ExcelJS from "exceljs";
import {
  ImportFileError,
  parseSpreadsheet,
  validateImportFileMeta,
} from "../../src/lib/import/parse-spreadsheet.ts";

const LIMITS = { maxBytes: 5 * 1024 * 1024, maxRows: 200 };

async function buildXlsx(
  fill: (workbook: ExcelJS.Workbook) => void,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  fill(workbook);
  const raw = await workbook.xlsx.writeBuffer();
  return Buffer.from(raw as ArrayBuffer);
}

describe("spreadsheet parser: CSV", () => {
  it("parses a valid CSV, keeps raw cells and skips blank rows with original row numbers", async () => {
    const csv = [
      "Part Description,Qty,Brand,Part No,Bore (mm),Outer Diameter (mm),Width (mm),Condition,Bin",
      "SKF 6205-2RS new,5,SKF,6205-2RS,25,52,15,NEW,A-01",
      "",
      "FAG 6305,3,FAG,6305-2RS,,,62,USED,B-02",
    ].join("\n");

    const parsed = await parseSpreadsheet({
      filename: "stock.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv, "utf8"),
      ...LIMITS,
    });

    assert.equal(parsed.fileType, "csv");
    assert.equal(parsed.headersDetected, true);
    assert.equal(parsed.rows.length, 2);
    assert.deepEqual(
      parsed.rows.map((row) => row.rowNumber),
      [2, 4],
      "blank row 3 is skipped and original row numbers remain",
    );
    const first = parsed.rows[0];
    assert.equal(first.rawData.columns["Part Description"], "SKF 6205-2RS new");
    assert.equal(first.rawData.columns["Qty"], "5");
    assert.deepEqual(first.rawData.cells.slice(0, 4), [
      "SKF 6205-2RS new",
      "5",
      "SKF",
      "6205-2RS",
    ]);
    assert.match(first.rawText, /SKF 6205-2RS new/);
    assert.equal(parsed.rows[1].rawData.columns["Bore (mm)"], "");
  });

  it("detects semicolon delimiters and a header row below a title and blank line", async () => {
    const csv = "Stock list 2026\n\nDesignation;Qty;Condition\n6205-2RS;5;NEW\n";
    const parsed = await parseSpreadsheet({
      filename: "semicolon.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv, "utf8"),
      ...LIMITS,
    });
    assert.equal(parsed.headersDetected, true);
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].rawData.columns["Designation"], "6205-2RS");
    assert.equal(parsed.rows[0].rawData.columns["Qty"], "5");
    assert.equal(parsed.rows[0].rawData.columns["Condition"], "NEW");
    assert.ok(parsed.warnings.some((warning) => warning.includes("before the header")));
  });

  it("keeps unknown and duplicate headers as raw columns and disambiguates keys", async () => {
    const csv = "Desc,Part No,Part No,Weird Column\nSKF 6205-2RS,6205-2RS,ALT-1,hello\n";
    const parsed = await parseSpreadsheet({
      filename: "ambiguous.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv, "utf8"),
      ...LIMITS,
    });
    const columns = parsed.rows[0].rawData.columns;
    assert.equal(columns["Desc"], "SKF 6205-2RS");
    assert.equal(columns["Part No"], "6205-2RS");
    assert.equal(columns["Part No (2)"], "ALT-1");
    assert.equal(columns["Weird Column"], "hello");
  });

  it("handles missing headers by labelling raw columns instead of failing", async () => {
    const csv =
      "SKF 6205-2RS NEW qty 5 pcs 25x52x15\nFAG 6305-2RS USED qty 3 pcs\n";
    const parsed = await parseSpreadsheet({
      filename: "no-header.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv, "utf8"),
      ...LIMITS,
    });
    assert.equal(parsed.headersDetected, false);
    assert.equal(parsed.rows.length, 2);
    assert.equal(parsed.rows[0].rowNumber, 1);
    assert.equal(parsed.rows[0].rawData.columns["Column 1"], "SKF 6205-2RS NEW qty 5 pcs 25x52x15");
    assert.ok(parsed.warnings.some((warning) => warning.includes("No recognised header row")));
  });

  it("flags duplicate raw rows but keeps both rows for review", async () => {
    const csv =
      "Description,Qty\nSKF 6205-2RS NEW 25x52x15,5\nSKF 6205-2RS NEW 25x52x15,5\n";
    const parsed = await parseSpreadsheet({
      filename: "dupes.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv, "utf8"),
      ...LIMITS,
    });
    assert.equal(parsed.rows.length, 2);
    assert.ok(
      parsed.rows[1].rawData.warnings.some((warning) => warning.includes("Duplicate raw row")),
    );
  });
});

describe("spreadsheet parser: XLSX", () => {
  it("parses a valid XLSX, preserves row numbers and uses cached formula results without executing formulas", async () => {
    const buffer = await buildXlsx((workbook) => {
      const sheet = workbook.addWorksheet("Stock");
      sheet.addRow(["Factory spare parts 2026"]);
      sheet.addRow(["Description", "Qty", "Condition", "Calc"]);
      sheet.addRow(["SKF 6205-2RS NEW qty 5 pcs 25x52x15", 5, "NEW", null]);
      sheet.getCell("D3").value = { formula: "1+2", result: 3 } as ExcelJS.CellFormulaValue;
      sheet.addRow([]);
      sheet.addRow(["FAG 6305-2RS USED qty 3 pcs", 3, "USED", null]);
    });

    const parsed = await parseSpreadsheet({
      filename: "stock.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer,
      ...LIMITS,
    });

    assert.equal(parsed.fileType, "xlsx");
    assert.equal(parsed.headersDetected, true);
    assert.equal(parsed.rows.length, 2);
    assert.deepEqual(
      parsed.rows.map((row) => row.rowNumber),
      [3, 5],
      "title row is skipped, blank row 4 is skipped, row numbers stay exact",
    );
    assert.equal(parsed.rows[0].rawData.columns["Description"], "SKF 6205-2RS NEW qty 5 pcs 25x52x15");
    assert.equal(parsed.rows[0].rawData.columns["Qty"], 5);
    assert.equal(parsed.rows[0].rawData.columns["Calc"], 3, "cached formula result only");
    assert.equal(JSON.stringify(parsed.rows[0].rawData).includes("1+2"), false);
  });

  it("handles a sheet with no recognised headers", async () => {
    const buffer = await buildXlsx((workbook) => {
      const sheet = workbook.addWorksheet("Raw");
      sheet.addRow(["SKF 6205-2RS NEW qty 5 pcs 25x52x15"]);
      sheet.addRow(["FAG 6305-2RS USED qty 3 pcs"]);
    });
    const parsed = await parseSpreadsheet({
      filename: "raw.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer,
      ...LIMITS,
    });
    assert.equal(parsed.headersDetected, false);
    assert.equal(parsed.rows.length, 2);
    assert.equal(parsed.rows[0].rawData.columns["Column 1"], "SKF 6205-2RS NEW qty 5 pcs 25x52x15");
  });
});

describe("spreadsheet parser: invalid files and limits", () => {
  it("rejects unsupported extensions and mismatched MIME types", async () => {
    assert.throws(
      () =>
        validateImportFileMeta({
          filename: "stock.xls",
          mimeType: "application/vnd.ms-excel",
          size: 10,
          maxBytes: 1000,
        }),
      (error: unknown) =>
        error instanceof ImportFileError &&
        error.code === "UNSUPPORTED_TYPE" &&
        error.status === 415,
    );
    assert.throws(
      () =>
        validateImportFileMeta({
          filename: "stock.csv",
          mimeType: "image/png",
          size: 10,
          maxBytes: 1000,
        }),
      (error: unknown) =>
        error instanceof ImportFileError &&
        error.code === "INVALID_MIME" &&
        error.status === 415,
    );
  });

  it("rejects empty, oversized, corrupt and rowless files", async () => {
    await assert.rejects(
      parseSpreadsheet({
        filename: "empty.csv",
        mimeType: "text/csv",
        buffer: Buffer.alloc(0),
        ...LIMITS,
      }),
      (error: unknown) =>
        error instanceof ImportFileError && error.code === "EMPTY_FILE" && error.status === 422,
    );

    await assert.rejects(
      parseSpreadsheet({
        filename: "big.csv",
        mimeType: "text/csv",
        buffer: Buffer.alloc(20),
        maxBytes: 10,
        maxRows: 200,
      }),
      (error: unknown) =>
        error instanceof ImportFileError && error.code === "TOO_LARGE" && error.status === 413,
    );

    await assert.rejects(
      parseSpreadsheet({
        filename: "broken.xlsx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: Buffer.from("this is not an excel file"),
        ...LIMITS,
      }),
      (error: unknown) =>
        error instanceof ImportFileError && error.code === "CORRUPT_FILE" && error.status === 422,
    );

    await assert.rejects(
      parseSpreadsheet({
        filename: "header-only.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("Designation,Qty,Manufacturer\n", "utf8"),
        ...LIMITS,
      }),
      (error: unknown) =>
        error instanceof ImportFileError && error.code === "NO_ROWS" && error.status === 422,
    );

    await assert.rejects(
      parseSpreadsheet({
        filename: "too-many.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("Designation,Qty\n6205-2RS,1\n6305-2RS,2\n", "utf8"),
        maxBytes: 1024 * 1024,
        maxRows: 1,
      }),
      (error: unknown) =>
        error instanceof ImportFileError && error.code === "TOO_MANY_ROWS" && error.status === 422,
    );
  });
});
