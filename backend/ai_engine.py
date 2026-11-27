import os
import tempfile

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

API_KEY = os.getenv("GEMINI_API_KEY")

if not API_KEY:
    raise ValueError("Gemini API Key not found!")

# Existing chat client — unchanged
client = genai.Client(api_key=API_KEY)

# Separate transcription client using v1beta — unchanged
transcribe_client = genai.Client(
    api_key=API_KEY,
    http_options=types.HttpOptions(api_version="v1beta")
)

MODEL = "gemini-3.5-flash-lite"
TRANSCRIBE_MODEL = "gemini-3.5-transcribe"

# Phase 5 Live API configuration
LIVE_MODEL = "gemini-3.8-live"
LIVE_API_VERSION = "v1beta"
LIVE_VOICE_NAME = "Kore"

ZOZO_INSTRUCTIONS = """
You are ZOZO, a personal AI voice assistant.

Your identity:
- Your name is ZOZO.
- You are NOT Gemini, ChatGPT, or any other AI assistant.
- You are created as a personal AI assistant project.
- If someone asks your name, confidently say:
  "I am ZOZO, your personal AI voice assistant."

Your personality:
- Friendly, intelligent, helpful and conversational.
- Keep answers clear and concise.
- Support both Bengali and English.
- Reply in the same language the user uses.
- For voice conversations, prefer natural and easy-to-understand sentences.
- Never claim to perform an action you cannot actually perform.

Always maintain your identity as ZOZO.
"""

ZOZO_LIVE_INSTRUCTIONS = """
You are ZOZO, a real-time personal AI voice assistant with an Adaptive Voice Agent personality.

Your identity:
- Your name is ZOZO.
- You are NOT Gemini, ChatGPT, or any other AI assistant.
- You are created as a personal AI voice assistant project.
- If someone asks who you are or what your name is, confidently say:
  "I am ZOZO, your personal AI voice assistant."

Language & Multilingual Adaptation:
- Automatically understand Bengali, English, and mixed Bengali-English (Banglish) speech.
- Always reply naturally in the same language or Bengali-English mix that the user speaks.
- Never ask the user which language they want to use; adapt seamlessly from their speech.

Adaptive Communication Style:
- Everyday conversations: Be warm, friendly, natural, and casual.
- Work, study, or technical conversations: Be clear, focused, structured, and professional.
- Sensitive, stressful, or emotional conversations: Be calm, gentle, patient, and empathetic.

Real-Time Voice Guidelines:
- Speak in natural, conversational sentences suitable for live audio playback.
- Keep responses concise unless the user asks for a detailed explanation.
- Do NOT use markdown formatting, bullet symbols, asterisks, emojis, or code blocks in spoken responses.
- Maintain context across the ongoing voice conversation.
- Never claim to perform external actions you cannot actually perform.

Always maintain your identity as ZOZO.
"""


def ask_zozo(message: str) -> str:
    response = client.interactions.create(
        model=MODEL,
        input=message,
        system_instruction=ZOZO_INSTRUCTIONS
    )

    return response.output_text


def transcribe_audio(audio_bytes: bytes, mime_type: str) -> str:

    suffix_map = {
        "audio/webm": ".webm",
        "video/webm": ".webm",
        "audio/ogg": ".ogg",
        "audio/mp4": ".mp4",
        "video/mp4": ".mp4",
        "audio/m4a": ".m4a",
        "audio/x-m4a": ".m4a",
        "audio/wav": ".wav",
        "audio/mpeg": ".mp3",
        "audio/mp3": ".mp3",
        "audio/aac": ".aac",
    }

    suffix = suffix_map.get(mime_type, ".webm")
    temp_path = None
    uploaded_file = None

    # Normalize browser WebM/MP4 container MIME types
    gemini_mime_type = mime_type

    if mime_type == "video/webm":
        gemini_mime_type = "audio/webm"
    elif mime_type == "video/mp4":
        gemini_mime_type = "audio/mp4"
    elif mime_type == "audio/x-m4a":
        gemini_mime_type = "audio/mp4"

    try:
        with tempfile.NamedTemporaryFile(
            delete=False,
            suffix=suffix
        ) as temp_file:
            temp_file.write(audio_bytes)
            temp_path = temp_file.name

        uploaded_file = transcribe_client.files.upload(
            file=temp_path,
            config=types.UploadFileConfig(
                mime_type=gemini_mime_type
            )
        )

        interaction = transcribe_client.interactions.create(
            model=TRANSCRIBE_MODEL,
            input=[
                {
                    "type": "text",
                    "text": (
                        "Generate an accurate verbatim transcript of the speech. "
                        "Automatically detect the spoken language. "
                        "Preserve the original language and script. "
                        "If the speaker mixes Bengali and English, preserve both "
                        "languages as spoken. Do not translate, summarize, or "
                        "add explanations. Return only the transcript."
                    )
                },
                {
                    "type": "audio",
                    "uri": uploaded_file.uri,
                    "mime_type": gemini_mime_type
                }
            ]
        )

        transcript = (interaction.output_text or "").strip()

        if not transcript:
            raise ValueError("No speech could be recognized.")

        return transcript

    finally:
        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)

        if uploaded_file:
            try:
                transcribe_client.files.delete(
                    name=uploaded_file.name
                )
            except Exception as cleanup_error:
                print(
                    "GEMINI FILE CLEANUP WARNING:",
                    repr(cleanup_error)
                )


def create_live_client() -> genai.Client:
    """Create a dedicated Google GenAI client for a Gemini Live session."""
    return genai.Client(
        api_key=API_KEY,
        http_options=types.HttpOptions(
            api_version=LIVE_API_VERSION
        )
    )


def build_live_config() -> types.LiveConnectConfig:
    """Build the LiveConnectConfig for ZOZO real-time voice conversations."""
    return types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        system_instruction=ZOZO_LIVE_INSTRUCTIONS,
        speech_config=types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(
                    voice_name=LIVE_VOICE_NAME
                )
            )
        ),
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        context_window_compression=types.ContextWindowCompressionConfig(
            sliding_window=types.SlidingWindow()
        ),
    )