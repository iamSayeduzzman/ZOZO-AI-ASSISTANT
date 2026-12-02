import asyncio
import os
from contextlib import suppress
import json

from fastapi import FastAPI, HTTPException, UploadFile, File, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.websockets import WebSocketState
from google.genai import types
from pydantic import BaseModel

from ai_engine import (
    LIVE_MODEL,
    ask_zozo,
    build_live_config,
    create_live_client,
    transcribe_audio,
)


app = FastAPI(
    title="ZOZO AI Assistant",
    description="Your Personal AI Voice Assistant",
    version="1.1.0"
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        os.getenv("FRONTEND_URL", ""),
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    message: str


@app.get("/")
def home():
    return {
        "message": "Welcome to ZOZO AI Assistant!",
        "status": "Online"
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "assistant": "ZOZO"
    }


@app.post("/chat")
def chat(request: ChatRequest):

    if not request.message.strip():
        raise HTTPException(
            status_code=400,
            detail="Message cannot be empty"
        )

    try:
        answer = ask_zozo(request.message)

        return {
            "assistant": "ZOZO",
            "question": request.message,
            "response": answer
        }

    except Exception as e:
        print("ZOZO GEMINI ERROR:", repr(e))

        raise HTTPException(
            status_code=502,
            detail="AI service request failed. Check terminal for details."
        )


@app.post("/transcribe")
async def transcribe(audio: UploadFile = File(...)):

    mime_type = (audio.content_type or "").split(";")[0].strip().lower()

    allowed_types = {
        "audio/webm",
        "video/webm",
        "audio/ogg",
        "audio/mp4",
        "video/mp4",
        "audio/m4a",
        "audio/x-m4a",
        "audio/wav",
        "audio/mpeg",
        "audio/mp3",
        "audio/aac",
    }

    if mime_type not in allowed_types:
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported audio format: {mime_type}"
        )

    try:
        audio_bytes = await audio.read()

        if not audio_bytes:
            raise HTTPException(
                status_code=400,
                detail="Audio recording is empty."
            )

        if len(audio_bytes) > 20 * 1024 * 1024:
            raise HTTPException(
                status_code=413,
                detail="Audio file is too large. Maximum size is 20 MB."
            )

        transcript = transcribe_audio(audio_bytes, mime_type)

        return {
            "assistant": "ZOZO",
            "transcript": transcript
        }

    except HTTPException:
        raise

    except Exception as e:
        print("ZOZO TRANSCRIPTION ERROR:", repr(e))

        raise HTTPException(
            status_code=502,
            detail="Audio transcription failed. Check backend terminal."
        )

    finally:
        await audio.close()


async def _send_ws_json(websocket: WebSocket, payload: dict) -> None:
    """Safely send a JSON event to the connected frontend WebSocket."""
    if websocket.client_state == WebSocketState.CONNECTED:
        await websocket.send_text(json.dumps(payload))


@app.websocket("/ws/live")
async def live_voice_endpoint(websocket: WebSocket):
    """
    Bidirectional real-time WebSocket bridge between the browser and Gemini Live API.

    Protocol:
    - Browser -> Backend (binary): Raw 16-bit little-endian PCM audio at 16 kHz mono.
    - Browser -> Backend (JSON text):
        {"type": "text", "text": "..."}           -> Optional text turn inside Live session
        {"type": "audio_stream_end"}              -> Signal end of microphone speech stream
        {"type": "stop"}                          -> Gracefully end the Live session
    - Backend -> Browser (binary): Raw 16-bit little-endian PCM audio at 24 kHz mono.
    - Backend -> Browser (JSON text):
        {"type": "status", "status": "connecting" | "connected", ...}
        {"type": "interrupted"}
        {"type": "input_transcript", "text": "...", "finished": bool}
        {"type": "output_transcript", "text": "...", "finished": bool}
        {"type": "turn_complete"}
        {"type": "go_away", "message": "..."}
        {"type": "error", "message": "..."}
    """
    await websocket.accept()
    live_client = create_live_client()
    live_config = build_live_config()

    try:
        await _send_ws_json(
            websocket,
            {
                "type": "status",
                "status": "connecting",
                "message": "Connecting to ZOZO Live voice engine...",
            },
        )

        async with live_client.aio.live.connect(
            model=LIVE_MODEL,
            config=live_config,
        ) as session:
            await _send_ws_json(
                websocket,
                {
                    "type": "status",
                    "status": "connected",
                    "model": LIVE_MODEL,
                    "input_sample_rate": 16000,
                    "output_sample_rate": 24000,
                    "message": "ZOZO Live session connected.",
                },
            )

            async def client_to_gemini() -> None:
                while True:
                    ws_message = await websocket.receive()
                    msg_type = ws_message.get("type")

                    if msg_type == "websocket.disconnect":
                        break

                    audio_bytes = ws_message.get("bytes")
                    if audio_bytes:
                        await session.send_realtime_input(
                            audio=types.Blob(
                                data=audio_bytes,
                                mime_type="audio/pcm;rate=16000",
                            )
                        )
                        continue

                    text_payload = ws_message.get("text")
                    if text_payload:
                        try:
                            data = json.loads(text_payload)
                        except json.JSONDecodeError:
                            continue

                        event_type = data.get("type")

                        if event_type == "stop":
                            break

                        if event_type == "audio_stream_end":
                            await session.send_realtime_input(
                                audio_stream_end=True
                            )
                            continue

                        if event_type == "text":
                            user_text = (data.get("text") or "").strip()
                            if user_text:
                                await session.send_realtime_input(
                                    text=user_text
                                )

            async def gemini_to_client() -> None:
                while True:
                    async for response in session.receive():
                        if getattr(response, "go_away", None) is not None:
                            await _send_ws_json(
                                websocket,
                                {
                                    "type": "go_away",
                                    "message": "Live session approaching time limit.",
                                },
                            )

                        server_content = response.server_content
                        if not server_content:
                            continue

                        # 1. Immediate Barge-in / Interruption signal
                        if server_content.interrupted is True:
                            await _send_ws_json(
                                websocket,
                                {"type": "interrupted"},
                            )

                        # 2. Live transcription of user speech
                        if (
                            server_content.input_transcription
                            and server_content.input_transcription.text
                        ):
                            await _send_ws_json(
                                websocket,
                                {
                                    "type": "input_transcript",
                                    "text": server_content.input_transcription.text,
                                    "finished": bool(
                                        server_content.input_transcription.finished
                                    ),
                                },
                            )

                        # 3. Live transcription of ZOZO spoken response
                        if (
                            server_content.output_transcription
                            and server_content.output_transcription.text
                        ):
                            await _send_ws_json(
                                websocket,
                                {
                                    "type": "output_transcript",
                                    "text": server_content.output_transcription.text,
                                    "finished": bool(
                                        server_content.output_transcription.finished
                                    ),
                                },
                            )

                        # 4. Streaming 24 kHz PCM audio chunks from ZOZO
                        if server_content.model_turn:
                            for part in server_content.model_turn.parts:
                                if part.inline_data and part.inline_data.data:
                                    if (
                                        websocket.client_state
                                        == WebSocketState.CONNECTED
                                    ):
                                        await websocket.send_bytes(
                                            part.inline_data.data
                                        )

                        # 5. End of current model turn
                        if server_content.turn_complete is True:
                            await _send_ws_json(
                                websocket,
                                {"type": "turn_complete"},
                            )

            send_task = asyncio.create_task(client_to_gemini())
            receive_task = asyncio.create_task(gemini_to_client())

            done, pending = await asyncio.wait(
                [send_task, receive_task],
                return_when=asyncio.FIRST_COMPLETED,
            )

            for task in pending:
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task

            for task in done:
                exc = task.exception()
                if exc and not isinstance(exc, WebSocketDisconnect):
                    raise exc

    except WebSocketDisconnect:
        print("ZOZO LIVE: Client disconnected.")

    except Exception as e:
        print("ZOZO LIVE ERROR:", repr(e))
        with suppress(Exception):
            await _send_ws_json(
                websocket,
                {
                    "type": "error",
                    "message": "Live voice session error. Check backend terminal.",
                },
            )

    finally:
        with suppress(Exception):
            await live_client.aio.aclose()

        if websocket.client_state == WebSocketState.CONNECTED:
            with suppress(Exception):
                await websocket.close()