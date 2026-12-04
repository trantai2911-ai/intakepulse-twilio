/**
 * Real-time Twilio ConversationRelay Voice AI Triage Orchestrator.
 * Handles `setup`, `prompt`, `dtmf`, and `interrupt` (barge-in) events cleanly,
 * extracting P0/P1/P2 urgency, caller contact, deadline, and structured case tickets.
 */

export function generateConversationRelayTwiml({
  wsUrl = 'wss://your-host.example/ws',
  welcomeGreeting = 'Welcome to IntakePulse Legal and Ops Intake. Press 1 for urgent deadlines, press 2 for contract review, or tell me how I can help today.',
  ttsProvider = 'ElevenLabs',
  transcriptionProvider = 'Deepgram'
} = {}) {
  const esc = (s) =>
    String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay url="${esc(wsUrl)}" welcomeGreeting="${esc(welcomeGreeting)}" transcriptionProvider="${esc(transcriptionProvider)}" ttsProvider="${esc(ttsProvider)}" dtmfDetection="true" interruptible="true" />
  </Connect>
</Response>`;
}

export function createCallSession({ callSid = 'CA_DEMO_001', from = '+14155550100' } = {}) {
  return {
    callSid,
    from,
    stage: 'awaiting_setup',
    interruptedCount: 0,
    turns: [],
    ticket: {
      ticketId: `IP-${callSid.slice(-6).toUpperCase()}`,
      urgency: 'P2',
      category: 'GENERAL_INTAKE',
      callerName: null,
      callbackNumber: from,
      deadlineMentioned: null,
      summaryBullets: [],
      dtmfRoute: null,
      status: 'OPEN'
    }
  };
}

function classifyUrgencyAndCategory(text, currentUrgency) {
  const t = text.toLowerCase();
  if (/\b(subpoena|court|tomorrow|injunction|lawsuit|freeze|arrest|emergency|24 hours|breach|urgent)\b/.test(t)) {
    return { urgency: 'P0', category: 'URGENT_DISPUTE_OR_BREACH' };
  }
  if (/\b(msa|nda|contract|dpa|redline|renewal|signing|vendor|soc2)\b/.test(t)) {
    return { urgency: currentUrgency === 'P0' ? 'P0' : 'P1', category: 'CONTRACT_REVIEW' };
  }
  return { urgency: currentUrgency, category: 'GENERAL_INTAKE' };
}

function extractCallerDetails(text, ticket) {
  const nameMatch = /\b(?:my name is|this is|i'm|i am)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i.exec(text);
  if (nameMatch) ticket.callerName = nameMatch[1].trim();

  const phoneMatch = /(?:\+?\d[\d\s-]{7,}\d)/.exec(text);
  if (phoneMatch) ticket.callbackNumber = phoneMatch[0].replace(/\s+/g, '');

  const deadlineMatch = /\b(today|tomorrow|friday|monday|within\s+\d+\s+(?:hours?|days?)|by\s+[A-Z][a-z]+\s+\d+)\b/i.exec(text);
  if (deadlineMatch) ticket.deadlineMentioned = deadlineMatch[0];
}

/**
 * Processes an inbound Twilio ConversationRelay WebSocket JSON message
 * and returns outbound frames ({ type: 'text', token, last: true } | { type: 'end', ... }).
 */
export function handleRelayEvent(session, event) {
  const type = event?.type;
  const outbound = [];

  if (type === 'setup') {
    session.callSid = event.callSid || session.callSid;
    session.from = event.from || session.from;
    session.ticket.callbackNumber = session.from;
    session.ticket.ticketId = `IP-${session.callSid.slice(-6).toUpperCase()}`;
    session.stage = 'listening';
    return outbound;
  }

  if (type === 'interrupt') {
    session.interruptedCount += 1;
    session.turns.push({ role: 'system', text: `[Barge-in detected: interrupted "${event.utteranceUntilInterrupt || ''}"]` });
    outbound.push({
      type: 'text',
      token: 'Go ahead — I am listening.',
      last: true
    });
    return outbound;
  }

  if (type === 'dtmf') {
    const digit = String(event.digit || '');
    session.ticket.dtmfRoute = digit;
    let reply;
    if (digit === '1') {
      session.ticket.urgency = 'P0';
      session.ticket.category = 'URGENT_DISPUTE_OR_BREACH';
      reply = 'Marked as P0 urgent legal deadline. Please briefly describe the deadline and state your name for the on-call attorney.';
    } else if (digit === '2') {
      session.ticket.urgency = session.ticket.urgency === 'P0' ? 'P0' : 'P1';
      session.ticket.category = 'CONTRACT_REVIEW';
      reply = 'Routed to Commercial Contract Triage. Tell me what agreement needs review and your target signature date.';
    } else if (digit === '3') {
      session.ticket.status = 'CALLBACK_ESCALATED';
      reply = `Confirming callback priority to ${session.ticket.callbackNumber}. Stay on the line or say any extra note before handoff.`;
      outbound.push({ type: 'text', token: reply, last: true });
      outbound.push({ type: 'end', handoffData: JSON.stringify(session.ticket) });
      return outbound;
    } else {
      reply = `Received key ${digit}. Please tell me your name and how we can help.`;
    }
    session.turns.push({ role: 'dtmf', text: `Digit ${digit}` });
    session.turns.push({ role: 'agent', text: reply });
    outbound.push({ type: 'text', token: reply, last: true });
    return outbound;
  }

  if (type === 'prompt') {
    const voicePrompt = String(event.voicePrompt || '').trim();
    session.turns.push({ role: 'caller', text: voicePrompt });

    const { urgency, category } = classifyUrgencyAndCategory(voicePrompt, session.ticket.urgency);
    session.ticket.urgency = urgency;
    if (category !== 'GENERAL_INTAKE' || session.ticket.category === 'GENERAL_INTAKE') {
      session.ticket.category = category;
    }
    extractCallerDetails(voicePrompt, session.ticket);
    if (voicePrompt) session.ticket.summaryBullets.push(voicePrompt);

    let reply;
    if (/\b(goodbye|bye|that's all|done|thank you)\b/i.test(voicePrompt)) {
      session.ticket.status = 'CAPTURED';
      reply = `Thank you${session.ticket.callerName ? ` ${session.ticket.callerName}` : ''}. Case ticket ${session.ticket.ticketId} is logged at ${session.ticket.urgency} priority for callback at ${session.ticket.callbackNumber}. Goodbye.`;
      session.turns.push({ role: 'agent', text: reply });
      outbound.push({ type: 'text', token: reply, last: true });
      outbound.push({ type: 'end', handoffData: JSON.stringify(session.ticket) });
      return outbound;
    }

    if (!session.ticket.callerName) {
      reply = `Got it — tagged ${session.ticket.urgency} under ${session.ticket.category.replace(/_/g, ' ').toLowerCase()}. What is your full name and best callback number?`;
    } else {
      session.ticket.status = 'CAPTURED';
      reply = `Thanks ${session.ticket.callerName}. Ticket ${session.ticket.ticketId} (${session.ticket.urgency}) is ready for ${session.ticket.callbackNumber}. Say "done" to finish or share another detail.`;
    }
    session.turns.push({ role: 'agent', text: reply });
    outbound.push({ type: 'text', token: reply, last: true });
    return outbound;
  }

  return outbound;
}
