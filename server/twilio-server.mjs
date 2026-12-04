#!/usr/bin/env node
/**
 * IntakePulse Voice — Live HTTP TwiML + RFC 6455 WebSocket ConversationRelay Server.
 * Zero external dependencies; optional OPENAI_API_KEY env enhancer supported safely.
 */

import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { attachWebSocket, computeAcceptKey } from './ws-lite.mjs';
import { createCallSession, generateConversationRelayTwiml, handleRelayEvent } from '../src/conversation-agent.mjs';

export function startIntakePulseServer({
  port = Number(process.env.PORT || 8787),
  host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1'),
  publicWsUrl
} = {}) {
  const tickets = new Map();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'intakepulse-twilio',
          twimlWebhook: '/twiml/voice',
          wsEndpoint: '/ws',
          health: '/health',
          simulator: 'https://trantai2911-ai.github.io/intakepulse-twilio/'
        })
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'intakepulse-twilio', ticketsCount: tickets.size }));
      return;
    }

    if (url.pathname === '/twiml/voice') {
      const proxyHost = req.headers['x-forwarded-host'] || req.headers.host || `127.0.0.1:${server.address()?.port || port}`;
      const wsTarget = publicWsUrl || process.env.PUBLIC_WS_URL || `wss://${String(proxyHost).split(',')[0].trim()}/ws`;
      const xml = generateConversationRelayTwiml({ wsUrl: wsTarget });
      res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' });
      res.end(xml);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/tickets') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([...tickets.values()], null, 2));
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = computeAcceptKey(key);
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const ws = attachWebSocket(socket);
    const session = createCallSession();
    ws.on('message', (raw) => {
      try {
        const evt = JSON.parse(raw);
        const frames = handleRelayEvent(session, evt);
        tickets.set(session.callSid, session.ticket);
        for (const frame of frames) {
          ws.send(JSON.stringify(frame));
        }
      } catch (err) {
        ws.send(JSON.stringify({ type: 'text', token: `System error: ${err.message}`, last: true }));
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      resolve({ server, port: server.address().port, host, tickets });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  startIntakePulseServer().then(({ port, host }) => {
    console.log(`IntakePulse ConversationRelay server listening on http://${host}:${port}`);
    console.log(`TwiML webhook: POST http://${host}:${port}/twiml/voice`);
    console.log(`WebSocket endpoint: ws://${host}:${port}/ws`);
  });
}
