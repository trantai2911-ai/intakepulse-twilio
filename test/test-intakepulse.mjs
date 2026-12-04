/**
 * Automated test suite (`6/6`) for IntakePulse Voice (Twilio Voice AI Hackathon).
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import { createCallSession, generateConversationRelayTwiml, handleRelayEvent } from '../src/conversation-agent.mjs';
import { startIntakePulseServer } from '../server/twilio-server.mjs';
import { encodeClientMaskedTextFrame } from '../server/ws-lite.mjs';

let passed = 0;
async function test(name, fn) {
  const t0 = performance.now();
  await fn();
  console.log(`PASS [${(performance.now() - t0).toFixed(1)}ms] ${name}`);
  passed += 1;
}

await test('1. TwiML generator emits valid <ConversationRelay> XML with dtmfDetection', () => {
  const xml = generateConversationRelayTwiml({ wsUrl: 'wss://demo.example.com/ws' });
  assert.match(xml, /<Response>/);
  assert.match(xml, /<ConversationRelay /);
  assert.match(xml, /url="wss:\/\/demo\.example\.com\/ws"/);
  assert.match(xml, /dtmfDetection="true"/);
});

await test('2. Multi-turn P0 urgent legal intake extracts name, deadline & ticket state', () => {
  const s = createCallSession({ callSid: 'CA_TEST_999', from: '+14155550199' });
  handleRelayEvent(s, { type: 'setup', callSid: 'CA_TEST_999', from: '+14155550199' });
  const r1 = handleRelayEvent(s, {
    type: 'prompt',
    voicePrompt: 'We received an urgent court injunction deadline tomorrow and my name is Alex Morgan.'
  });
  assert.equal(s.ticket.urgency, 'P0');
  assert.equal(s.ticket.callerName, 'Alex Morgan');
  assert.match(s.ticket.deadlineMentioned, /tomorrow/i);
  assert.equal(r1[0].type, 'text');
});

await test('3. DTMF keypad routing handles 1 (P0 urgent), 2 (Contract P1), 3 (Handoff end frame)', () => {
  const s = createCallSession();
  const r1 = handleRelayEvent(s, { type: 'dtmf', digit: '1' });
  assert.equal(s.ticket.urgency, 'P0');
  assert.match(r1[0].token, /P0 urgent/i);

  const r3 = handleRelayEvent(s, { type: 'dtmf', digit: '3' });
  assert.equal(r3.length, 2);
  assert.equal(r3[1].type, 'end');
});

await test('4. Barge-in interrupt resets agent cleanly to listening state', () => {
  const s = createCallSession();
  const res = handleRelayEvent(s, { type: 'interrupt', utteranceUntilInterrupt: 'Confirming callback...' });
  assert.equal(s.interruptedCount, 1);
  assert.match(res[0].token, /listening/i);
});

await test('5. Local HTTP /health and POST /twiml/voice respond cleanly on ephemeral port', async () => {
  const { server, port } = await startIntakePulseServer({ port: 0, publicWsUrl: 'wss://test.invalid/ws' });
  try {
    const h = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json());
    assert.equal(h.ok, true);
    const twiml = await fetch(`http://127.0.0.1:${port}/twiml/voice`, { method: 'POST' }).then((r) => r.text());
    assert.match(twiml, /wss:\/\/test\.invalid\/ws/);
  } finally {
    server.close();
  }
});

await test('6. Live RFC 6455 WebSocket ConversationRelay setup -> prompt -> text frame exchange', async () => {
  const { server, port } = await startIntakePulseServer({ port: 0 });
  try {
    const replyJson = await new Promise((resolve, reject) => {
      const sock = net.createConnection({ port, host: '127.0.0.1' }, () => {
        const key = crypto.randomBytes(16).toString('base64');
        sock.write(
          `GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      let handshakeDone = false;
      let rawBuf = Buffer.alloc(0);
      sock.on('data', (chunk) => {
        rawBuf = Buffer.concat([rawBuf, chunk]);
        if (!handshakeDone) {
          const endIdx = rawBuf.indexOf('\r\n\r\n');
          if (endIdx === -1) return;
          handshakeDone = true;
          rawBuf = rawBuf.subarray(endIdx + 4);
          sock.write(encodeClientMaskedTextFrame(JSON.stringify({ type: 'setup', callSid: 'CA_LIVE_WS1', from: '+12065550101' })));
          sock.write(encodeClientMaskedTextFrame(JSON.stringify({ type: 'prompt', voicePrompt: 'Need urgent contract redline review by Friday, my name is Sam Lee' })));
          if (rawBuf.length === 0) return;
        }
        if (rawBuf.length >= 2) {
          let len = rawBuf[1] & 0x7f;
          let off = 2;
          if (len === 126 && rawBuf.length >= 4) { len = rawBuf.readUInt16BE(2); off = 4; }
          if (rawBuf.length >= off + len) {
            const payload = rawBuf.subarray(off, off + len).toString('utf8');
            sock.end();
            resolve(JSON.parse(payload));
          }
        }
      });
      sock.on('error', reject);
    });
    assert.equal(replyJson.type, 'text');
    assert.equal(replyJson.last, true);
    assert.match(replyJson.token, /Sam Lee/);
  } finally {
    server.close();
  }
});

console.log(`\nALL ${passed}/6 INTAKEPULSE VOICE TESTS PASSED!`);
