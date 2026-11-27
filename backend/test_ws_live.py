import asyncio
import json
import websockets


async def verify_backend_ws():
    uri = "ws://127.0.0.1:8000/ws/live"
    print(f"Connecting to {uri} ...")

    async with websockets.connect(uri) as ws:
        # 1. Expect 'connecting' status
        msg1 = json.loads(await ws.recv())
        print("Received:", msg1)

        # 2. Expect 'connected' status
        msg2 = json.loads(await ws.recv())
        print("Received:", msg2)
        assert msg2.get("status") == "connected", "Failed to connect to Gemini Live!"

        # 3. Send a test prompt inside the live session
        await ws.send(json.dumps({
            "type": "text",
            "text": "Hello ZOZO, introduce yourself in one short spoken sentence."
        }))

        audio_bytes_received = 0
        transcript_chunks = []

        # 4. Receive streaming PCM audio and transcript until turn_complete
        while True:
            raw = await asyncio.wait_for(ws.recv(), timeout=20.0)
            if isinstance(raw, bytes):
                audio_bytes_received += len(raw)
            else:
                event = json.loads(raw)
                print("Event:", event)
                if event.get("type") == "output_transcript":
                    transcript_chunks.append(event.get("text", ""))
                elif event.get("type") == "turn_complete":
                    break
                elif event.get("type") == "error":
                    raise RuntimeError(event.get("message"))

        print(f"\nAudio bytes received (24kHz PCM): {audio_bytes_received}")
        print("ZOZO spoken transcript:", "".join(transcript_chunks))

        # 5. Clean stop
        await ws.send(json.dumps({"type": "stop"}))
        print("SUCCESS: /ws/live verified and closed cleanly.")


if __name__ == "__main__":
    asyncio.run(verify_backend_ws())