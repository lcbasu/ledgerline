/** Identify the upload by its bytes, not its name or claimed type. */
export function sniff(buf: ArrayBuffer): { mime: string; ext: string } | null {
  const b = new Uint8Array(buf.slice(0, 8));
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return { mime: "application/pdf", ext: "pdf" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 0x2a)) return { mime: "image/tiff", ext: "tif" };
  return null;
}

/** Page count for a PDF without a parser: count page objects. Good enough for a budget guard. */
export function estimatePages(buf: ArrayBuffer, mime: string): number {
  if (mime !== "application/pdf") return 1;
  const text = new TextDecoder("latin1").decode(buf);
  const n = (text.match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
  return Math.max(1, n);
}
