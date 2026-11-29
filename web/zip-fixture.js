// Test helper: builds small ZIP/XLSX archives without dependencies.
import { crc32 } from './xlsx.js';

async function deflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}
// Writes a plain ZIP; even entries are deflated, odd ones stored, to exercise both methods.
export async function zip(files) {
  const encoder = new TextEncoder(); const locals = []; const central = []; let offset = 0; let index = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = encoder.encode(text); const nameBytes = encoder.encode(name);
    const method = index++ % 2 === 0 ? 8 : 0; const data = method === 8 ? await deflate(raw) : raw;
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true); header.setUint16(4, 20, true); header.setUint16(8, method, true);
    header.setUint32(14, crc32(raw), true); header.setUint32(18, data.length, true); header.setUint32(22, raw.length, true); header.setUint16(26, nameBytes.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(10, method, true);
    entry.setUint32(16, crc32(raw), true); entry.setUint32(20, data.length, true); entry.setUint32(24, raw.length, true);
    entry.setUint16(28, nameBytes.length, true); entry.setUint32(42, offset, true);
    locals.push(new Uint8Array(header.buffer), nameBytes, data); central.push(new Uint8Array(entry.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const size = central.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, central.length / 2, true); end.setUint16(10, central.length / 2, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  const parts = [...locals, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0)); let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
