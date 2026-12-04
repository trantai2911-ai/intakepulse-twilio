/**
 * Zero-dependency RFC 6455 WebSocket upgrade & text frame encoder/decoder
 * built on node:crypto for Twilio ConversationRelay compatibility.
 */

import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export function computeAcceptKey(secKey) {
  return crypto.createHash('sha1').update(`${secKey}${WS_GUID}`).digest('base64');
}

export function encodeTextFrame(text) {
  const payload = Buffer.from(String(text), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

export function encodeClientMaskedTextFrame(text) {
  const payload = Buffer.from(String(text), 'utf8');
  const len = payload.length;
  const mask = crypto.randomBytes(4);
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i += 1) masked[i] = payload[i] ^ mask[i % 4];
  const header = len < 126 ? Buffer.from([0x81, 0x80 | len]) : Buffer.from([0x81, 0x80 | 126, (len >> 8) & 0xff, len & 0xff]);
  return Buffer.concat([header, mask, masked]);
}

export function attachWebSocket(socket) {
  const emitter = new EventEmitter();
  let buf = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = Boolean(b1 & 0x80);
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + len) return;

      let payload = buf.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const maskKey = buf.subarray(offset, offset + 4);
        const decoded = Buffer.alloc(len);
        for (let i = 0; i < len; i += 1) decoded[i] = payload[i] ^ maskKey[i % 4];
        payload = decoded;
      }
      buf = buf.subarray(offset + maskLen + len);

      if (opcode === 0x8) {
        socket.end();
        emitter.emit('close');
        return;
      }
      if (opcode === 0x9) {
        socket.write(Buffer.from([0x8a, 0x00]));
        continue;
      }
      if (opcode === 0x1) {
        emitter.emit('message', payload.toString('utf8'));
      }
    }
  });

  socket.on('close', () => emitter.emit('close'));
  emitter.send = (text) => socket.write(encodeTextFrame(text));
  emitter.close = () => socket.end();
  return emitter;
}
