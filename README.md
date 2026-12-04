# IntakePulse Voice

**Real-Time Twilio ConversationRelay Voice AI Legal & Ops Triage Agent** built for the **Twilio Voice AI Hackathon** (*Track 1: The Voice AI Agent*).

- **Interactive Live Call Simulator:** https://trantai2911-ai.github.io/intakepulse-twilio/
- **License:** MIT (`zero external dependencies`, Node `>=18` + built-in RFC 6455 WebSocket server)

## Architecture
1. **TwiML Webhook (`POST /twiml/voice`):** Returns `<Response><Connect><ConversationRelay url="wss://.../ws" dtmfDetection="true" interruptible="true" /></Connect></Response>`.
2. **Real-Time WebSocket Server (`WS /ws` in `server/twilio-server.mjs`):** Zero-dependency RFC 6455 server (`server/ws-lite.mjs`) processing Twilio `setup`, `prompt`, `dtmf` (`1/2/3`), and `interrupt` (barge-in) JSON frames.
3. **Structured Intake & Urgency Engine (`src/conversation-agent.mjs`):** Classifies `P0` emergencies vs `P1` contract reviews, extracts caller name, phone & deadlines, and emits a CRM-ready `ticket` JSON on `end` handoff.

## Run Server & Tests Locally
```bash
npm test
PORT=8787 PUBLIC_WS_URL="wss://<your-ngrok-domain>/ws" npm start
```
*(Connect any Twilio Voice Phone Number webhook to `https://<your-ngrok-domain>/twiml/voice` using your free Twilio Trial / `$25` hackathon promo credit.)*
