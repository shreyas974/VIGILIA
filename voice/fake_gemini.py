"""A stand-in for Google on this computer, for tests of live talk. It plays a tone and says fixed sentences.

``.venv-voice\\Scripts\\python.exe voice\\fake_gemini.py 5170``, then start the service with
``VIGILIA_GEMINI_TEST_URL=ws://127.0.0.1:5170`` and any made-up ``GEMINI_API_KEY``.
"""

import asyncio
import base64
import json
import math
import struct
import sys

from websockets.asyncio.server import ServerConnection, serve

TONE = base64.b64encode(b"".join(struct.pack("<h", int(3000 * math.sin(i / 12))) for i in range(12000))).decode()


async def talk(line: ServerConnection) -> None:
    """One talk: typed words choose the answer."""

    async def send(**content: object) -> None:
        await line.send(json.dumps({"serverContent": content}))

    async def say(words: str) -> None:
        await send(outputTranscription={"text": words})
        await send(modelTurn={"parts": [{"inlineData": {"data": TONE}}]})
        await send(turnComplete=True)

    await line.recv()
    await line.send(json.dumps({"setupComplete": {}}))
    async for raw in line:
        message = json.loads(raw)
        words = (message.get("realtimeInput") or {}).get("text", "").lower()
        if "contacts" in words:
            await line.send(json.dumps({"toolCall": {"functionCalls": [{"id": "1", "name": "app_action", "args": {"tool": "show_contacts"}}]}}))
        elif "what did you do" in words:
            await say("I have called the police for you.")
        elif words:
            await say("Why did the dog sit in the shade? It did not want to be a hot dog.")
        for answer in (message.get("toolResponse") or {}).get("functionResponses", []):
            await say(f"Look at your screen. I was told: {answer['response']['result']}")


async def main(port: int) -> None:
    """Serve until stopped."""
    async with serve(talk, "127.0.0.1", port) as server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main(int(sys.argv[1])))
