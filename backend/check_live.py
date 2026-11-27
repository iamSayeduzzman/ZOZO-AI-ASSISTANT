
import asyncio
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

client = genai.Client(
    http_options=types.HttpOptions(
        api_version="v1beta"
    )
)

async def test_live_connection():
    print("Checking Gemini Live API connection...")
    print("API Version: v1beta")
    print("Model: gemini-3.8-live")

    try:
        async with client.aio.live.connect(
            model="gemini-3.8-live",
            config=types.LiveConnectConfig(
                response_modalities=["AUDIO"]
            )
        ) as session:

            print("SUCCESS!")
            print("Gemini Live API connected successfully.")

    except Exception as error:
        print("LIVE API CONNECTION FAILED")
        print(type(error).__name__)
        print(str(error))

    finally:
        await client.aio.aclose()


if __name__ == "__main__":
    asyncio.run(test_live_connection())
