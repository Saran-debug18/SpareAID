import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { describe, it } from "node:test";
import { failureForError } from "../src/lib/api-errors.ts";
import { EnvValidationError } from "../src/lib/env.ts";

/**
 * Pure unit test for the error mapper. No server and no database are needed.
 * The database-error case is exercised by building a real Prisma error object,
 * which is the same class the route handler receives.
 */

function knownRequestError(code: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("test message", {
    code,
    clientVersion: "test",
    meta: {},
  });
}

describe("failureForError", () => {
  it("maps a unique conflict to 409", () => {
    const failure = failureForError(knownRequestError("P2002"));
    assert.equal(failure.status, 409);
    assert.equal(failure.code, "CONFLICT");
  });

  it("maps a missing record to 404", () => {
    const failure = failureForError(knownRequestError("P2025"));
    assert.equal(failure.status, 404);
    assert.equal(failure.code, "NOT_FOUND");
  });

  it("maps a foreign-key failure to 409", () => {
    const failure = failureForError(knownRequestError("P2003"));
    assert.equal(failure.status, 409);
  });

  it("maps database-unreachable codes to 503", () => {
    for (const code of ["P1001", "P1002", "P1008", "P1017"]) {
      const failure = failureForError(knownRequestError(code));
      assert.equal(failure.status, 503, code);
      assert.equal(failure.code, "SERVICE_UNAVAILABLE", code);
    }
  });

  it("maps a bad environment to 503 without leaking details", () => {
    const failure = failureForError(new EnvValidationError(["DATABASE_URL"]));
    assert.equal(failure.status, 503);
    assert.equal(failure.details, null);
  });

  it("maps an unknown error to 500 and never echoes its message", () => {
    const failure = failureForError(new Error("sensitive connection string details"));
    assert.equal(failure.status, 500);
    assert.equal(failure.code, "INTERNAL_ERROR");
    assert.equal(JSON.stringify(failure).includes("sensitive connection"), false);
  });
});
