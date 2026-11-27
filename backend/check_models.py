
from dotenv import load_dotenv
from google import genai

load_dotenv()

client = genai.Client()

print("Checking available Gemini Live models...\n")

try:
    models = client.models.list()

    found = False

    for model in models:
        name = model.name or ""

        if "live" in name.lower():
            print(name)
            found = True

    if not found:
        print("No Live models appeared in the model list.")

except Exception as error:
    print("MODEL CHECK FAILED")
    print(type(error).__name__)
    print(str(error))

