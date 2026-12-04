#!/usr/bin/env python3
"""Render 1920x1080 narrated demo video (`demo/intakepulse-demo-16x9.mp4`) for Twilio Voice AI Hackathon."""
import asyncio, html, re, shutil, subprocess
from pathlib import Path
import edge_tts

ROOT = Path(__file__).resolve().parent.parent
DEMO_DIR = ROOT / "demo"
FRAMES_DIR = DEMO_DIR / "frames"
BUNDLED_FFMPEG = Path(r"D:\Projects\taihuteu-tiktok-studio\node_modules\ffmpeg-static\ffmpeg.exe")
CHROME_BIN = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

SLIDES = [
    {
        "title": "IntakePulse Voice",
        "subtitle": "Real-Time Twilio ConversationRelay Voice AI Triage Hotline",
        "bullets": [
            "Built for Twilio Voice AI Hackathon — Track 1: The Voice AI Agent (MIT)",
            "Answers inbound calls via TwiML <Connect><ConversationRelay> + RFC 6455 WebSocket",
            "Handles natural speech prompts, DTMF keypad (1/2/3) & caller barge-in interrupts",
            "Classifies P0 urgent court/breach calls vs P1 contract reviews in real time",
            "Outputs CRM-ready structured Case Tickets on ConversationRelay handoff",
        ],
        "badge": "TWILIO CONVERSATIONRELAY · VOICE AI AGENT",
        "accent": "#f22f46",
    },
    {
        "title": "How IntakePulse Fixes Legacy IVR Hold Trees",
        "subtitle": "Zero robotic phone trees — sub-millisecond state routing + barge-in recovery",
        "bullets": [
            "POST /twiml/voice connects calls straight into ConversationRelay Deepgram + ElevenLabs",
            "Barge-in interrupt handler stops agent speech cleanly and listens immediately",
            "DTMF 1 routes urgent deadlines to P0; DTMF 3 triggers instant live-agent handoff",
            "Extracts caller name, callback number & deadline automatically from speech transcripts",
            "Zero external npm dependencies — pure Node >=18 + WebSocket RFC 6455 server.",
        ],
        "badge": "NATURAL TURN-TAKING + BARGE-IN READY",
        "accent": "#38bdf8",
    },
    {
        "title": "6/6 Tests Passing — Live Simulator & WebSocket Server",
        "subtitle": "Verify live RFC 6455 WebSocket ConversationRelay exchange locally or try online",
        "bullets": [
            "node test/test-intakepulse.mjs -> ALL 6/6 TESTS PASS (incl. live WebSocket exchange)",
            "Tested TwiML XML, P0 legal intake extraction, DTMF 1/2/3 & barge-in interrupts",
            "Ready for Twilio Trial + free $25 Hackathon Promo Code webhook connection",
            "Live Simulator: https://trantai2911-ai.github.io/intakepulse-twilio/",
            "GitHub MIT: https://github.com/trantai2911-ai/intakepulse-twilio",
        ],
        "badge": "6/6 TESTS PASS · MIT OPEN SOURCE",
        "accent": "#22c55e",
    },
]

NARRATION = (
    "Meet IntakePulse Voice, a real-time Twilio ConversationRelay voice AI triage hotline built for the Twilio Voice AI Hackathon. "
    "Instead of forcing callers through frustrating hold music and rigid menus, IntakePulse connects inbound Twilio calls directly to a zero-dependency WebSocket server over ConversationRelay. "
    "It handles natural speech prompts, caller barge-in interrupts, and DTMF keypad routing, extracting caller names, callback numbers, deadlines, and P0 urgency levels into structured CRM case tickets. "
    "Try the interactive call simulator on GitHub Pages or run all six WebSocket and TwiML tests today."
)

def render_slide_html(slide, idx, total):
    items = "\n".join(f"<li>{html.escape(b)}</li>" for b in slide["bullets"])
    accent = slide["accent"]
    return f"""<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{{box-sizing:border-box;margin:0;padding:0;}}
body{{width:1920px;height:1080px;overflow:hidden;background:radial-gradient(circle at 85% 15%,rgba(242,47,70,.16),transparent 45%),#0a0910;color:#f3f1ff;font-family:"Segoe UI",Inter,sans-serif;padding:58px;display:flex;}}
.frame{{flex:1;background:#151321;border:2px solid #2f2a47;border-radius:26px;border-top:10px solid {accent};padding:52px 66px;display:flex;flex-direction:column;justify-content:space-between;}}
.badge{{display:inline-block;padding:9px 20px;border-radius:999px;font-size:21px;font-weight:700;background:#1d1a2e;border:2px solid {accent};color:{accent};}}
h1{{font-size:54px;line-height:1.15;margin-top:22px;}}
.sub{{font-size:28px;color:#a29bc2;margin-top:10px;padding-bottom:22px;border-bottom:2px solid #2f2a47;}}
ul{{list-style:none;margin-top:26px;display:grid;gap:18px;}}
li{{font-size:27px;line-height:1.32;background:#1d1a2e;border-left:6px solid {accent};padding:16px 22px;border-radius:12px;color:#e2e8f0;}}
.foot{{display:flex;justify-content:space-between;font-size:22px;color:#a29bc2;margin-top:20px;}}
.page{{color:{accent};font-weight:800;}}
</style></head><body><div class="frame"><div><span class="badge">{html.escape(slide["badge"])}</span><h1>{html.escape(slide["title"])}</h1><div class="sub">{html.escape(slide["subtitle"])}</div><ul>{items}</ul></div><div class="foot"><span>https://trantai2911-ai.github.io/intakepulse-twilio/ | Twilio ConversationRelay</span><span class="page">{idx} / {total}</span></div></div></body></html>"""

def probe_duration(ff, p):
    r = subprocess.run([ff, "-i", str(p)], capture_output=True, text=True)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", r.stderr or "")
    return int(m.group(1))*3600 + int(m.group(2))*60 + float(m.group(3)) if m else 0.0

async def _tts(mp3, voice):
    c = edge_tts.Communicate(NARRATION, voice=voice, rate="+4%")
    n = 0
    with open(mp3, "wb") as f:
        async for ch in c.stream():
            if ch.get("type") == "audio":
                n += len(ch["data"]); f.write(ch["data"])
    return n

async def synth(mp3, ff):
    for v in ["en-US-GuyNeural", "en-US-AndrewMultilingualNeural"]:
        try:
            if await asyncio.wait_for(_tts(mp3, v), timeout=15.0) > 10000:
                print(f"[TTS OK] {v}"); return
        except Exception: await asyncio.sleep(1.0)
    wav = mp3.with_suffix(".wav")
    ps = f"Add-Type -AssemblyName System.Speech;$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;$s.SetOutputToWaveFile('{str(wav).replace(chr(39),chr(39)*2)}');$s.Speak('{NARRATION.replace(chr(39),chr(39)*2)}');$s.Dispose()"
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)
    subprocess.run([ff, "-y", "-i", str(wav), "-c:a", "libmp3lame", "-b:a", "192k", str(mp3)], check=True, capture_output=True)
    wav.unlink(missing_ok=True)

def main():
    DEMO_DIR.mkdir(parents=True, exist_ok=True); FRAMES_DIR.mkdir(parents=True, exist_ok=True)
    ff = shutil.which("ffmpeg") or str(BUNDLED_FFMPEG)
    mp3, out = DEMO_DIR / "intakepulse-narration.mp3", DEMO_DIR / "intakepulse-demo-16x9.mp4"
    asyncio.run(synth(mp3, ff))
    per = max(4.0, (probe_duration(ff, mp3) + 1.0) / len(SLIDES))
    lines = []
    for i, sl in enumerate(SLIDES, 1):
        hf, png = FRAMES_DIR / f"slide_{i}.html", FRAMES_DIR / f"slide_{i}.png"
        hf.write_text(render_slide_html(sl, i, len(SLIDES)), encoding="utf-8")
        subprocess.run([CHROME_BIN, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--window-size=1920,1080", f"--screenshot={png}", hf.as_uri()], check=True, capture_output=True)
        lines.extend([f"file '{png.as_posix()}'", f"duration {per:.2f}"])
    lines.append(f"file '{(FRAMES_DIR / f'slide_{len(SLIDES)}.png').as_posix()}'")
    ct = FRAMES_DIR / "slides.txt"; ct.write_text("\n".join(lines)+"\n", encoding="utf-8")
    subprocess.run([ff, "-y", "-f", "concat", "-safe", "0", "-i", str(ct), "-i", str(mp3), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "192k", "-shortest", str(out)], check=True, capture_output=True)
    mp3.unlink(missing_ok=True)
    print(f"[DEMO VIDEO OK] {out} ({out.stat().st_size} bytes, {probe_duration(ff, out):.1f}s)")

if __name__ == "__main__": main()
