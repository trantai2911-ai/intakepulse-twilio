import { createCallSession, generateConversationRelayTwiml, handleRelayEvent } from './src/conversation-agent.mjs';

const els = {
  transcriptBox: document.getElementById('transcriptBox'),
  promptInput: document.getElementById('promptInput'),
  sendPromptBtn: document.getElementById('sendPromptBtn'),
  interruptBtn: document.getElementById('interruptBtn'),
  resetCallBtn: document.getElementById('resetCallBtn'),
  ticketPre: document.getElementById('ticketPre'),
  protocolPre: document.getElementById('protocolPre')
};

let session;
let latestFrames = [];

function startNewCall() {
  session = createCallSession({ callSid: 'CA_SIM_' + Math.floor(100 + Math.random() * 899), from: '+14155550142' });
  handleRelayEvent(session, { type: 'setup', callSid: session.callSid, from: session.from });
  session.turns.push({
    role: 'agent',
    text: 'Welcome to IntakePulse Legal and Ops Intake. Press 1 for urgent deadlines, press 2 for contract review, or tell me how I can help.'
  });
  latestFrames = [{ type: 'setup', callSid: session.callSid, from: session.from }];
  els.promptInput.value = 'We received an urgent court injunction deadline tomorrow and my name is Alex Morgan, callback +14155550199.';
  render();
}

function render() {
  els.transcriptBox.innerHTML = session.turns
    .map((t) => `<div class="msg msg-${t.role}"><strong>${t.role.toUpperCase()}:</strong> ${t.text}</div>`)
    .join('');
  els.transcriptBox.scrollTop = els.transcriptBox.scrollHeight;
  els.ticketPre.textContent = JSON.stringify(session.ticket, null, 2);
  els.protocolPre.textContent = `${generateConversationRelayTwiml({ wsUrl: 'wss://intakepulse.example/ws' })}\n\nLatest ConversationRelay Frames:\n${JSON.stringify(latestFrames, null, 2)}`;
}

els.sendPromptBtn.addEventListener('click', () => {
  const txt = els.promptInput.value.trim();
  if (!txt) return;
  latestFrames = handleRelayEvent(session, { type: 'prompt', voicePrompt: txt });
  els.promptInput.value = '';
  render();
});

for (const btn of document.querySelectorAll('.dtmf-btn')) {
  btn.addEventListener('click', () => {
    latestFrames = handleRelayEvent(session, { type: 'dtmf', digit: btn.dataset.d });
    render();
  });
}

els.interruptBtn.addEventListener('click', () => {
  latestFrames = handleRelayEvent(session, { type: 'interrupt', utteranceUntilInterrupt: 'Confirming callback...' });
  render();
});

els.resetCallBtn.addEventListener('click', startNewCall);

startNewCall();
