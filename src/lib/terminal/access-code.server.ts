import { createHash, timingSafeEqual } from "node:crypto";

export function accessCodeHash(code: string): string {
  return createHash("sha256").update(code, "utf8").digest("hex");
}

export function accessCodesMatch(candidate: string, expected: string): boolean {
  const candidateBytes = Buffer.from(candidate, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  return (
    candidateBytes.length > 0 &&
    candidateBytes.length === expectedBytes.length &&
    timingSafeEqual(candidateBytes, expectedBytes)
  );
}
