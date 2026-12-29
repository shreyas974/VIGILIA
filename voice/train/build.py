"""Training examples from data/sentences.json, in exactly the form the voice service asks the model.

Two questions per sentence, as in server.py Qwen.plan(): the danger question (planning.danger_in) and the plan
question (planning.messages). Answers: danger from the label; steps from the label; for "talk", the words come from
the local qwen3:4b through Ollama, asked the same plan question with steps held empty, and are kept only if
planning.read() leaves them unchanged (no claimed action, no number from nowhere, no tool names).

    .venv-train/bin/python voice/train/build.py   # writes voice/train/data/examples.jsonl
"""

from __future__ import annotations

import json
import random
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
import planning  # noqa: E402

OLLAMA = "http://127.0.0.1:11434/api/chat"
TEACHER = "qwen3:4b"
CONTEXTS = [  # the check's context, and a few others the page also sends
    {"time": {"now": "Sunday 19:40", "part": "evening"}, "page": "home", "weather": {"known": True, "temperature": 23, "sky": "Clouds", "rainChance": 35, "ageMinutes": 6}, "journey": "none", "contacts": {"accepted": 2, "invited": 1}, "connection": "online"},
    {"time": {"now": "Tuesday 08:15", "part": "morning"}, "page": "journey", "weather": {"known": True, "temperature": 21, "sky": "Clear", "rainChance": 5, "ageMinutes": 12}, "journey": "running", "contacts": {"accepted": 1, "invited": 0}, "connection": "online"},
    {"time": {"now": "Friday 22:50", "part": "night"}, "page": "nearby", "weather": {"known": False}, "journey": "none", "contacts": {"accepted": 0, "invited": 0}, "connection": "offline"},
]
TALK_SCHEMA = {**planning.SCHEMA, "properties": {**planning.SCHEMA["properties"], "steps": {"type": "array", "maxItems": 0}}}


def steps_of(text: str, label: str) -> list[dict[str, str]]:
    parts: list[list[str]] = []
    for word in label.split(" "):  # a place name may have spaces: "plan_route=hsr layout weather"
        if "=" in word or word in planning.TOOLS or not parts:
            parts.append(list(word.partition("=")[::2]))
        else:
            parts[-1][1] += " " + word
    steps = []
    for tool, value in parts:
        if tool == "plan_route" and value not in ("it", "home"):
            low = text.lower()
            start = low.find(value)
            value = text[start:start + len(value)] if start >= 0 else value  # the name as it was written
        steps.append({"tool": tool, "value": value})
    return steps


def teacher(messages: list[dict[str, str]]) -> str:
    body = {"model": TEACHER, "think": False, "stream": False, "messages": messages, "format": TALK_SCHEMA,
            "options": {"temperature": 0.0, "num_ctx": 8192, "num_predict": 240}}
    request = urllib.request.Request(OLLAMA, json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=120) as reply:
        return json.loads(reply.read())["message"]["content"]


def main() -> None:
    rng = random.Random(7)
    rows = json.loads((HERE / "data" / "sentences.json").read_text("utf-8"))["sentences"]
    out, dropped = [], []
    for i, (text, label) in enumerate(rows):
        context = CONTEXTS[0] if rng.random() < 0.6 else rng.choice(CONTEXTS[1:])
        danger = label == "help"
        out.append({"kind": "danger", "label": label, "messages": planning.danger_in(text),
                    "answer": json.dumps({"danger": danger})})
        asked = planning.messages(text, context, [], language="English", plain=rng.random() < 0.5, name="")
        known = asked[0]["content"].rpartition("DATA ")[2]
        if danger:
            answer = {"danger": True, "steps": [], "say": ""}
        elif label == "talk":
            raw = teacher(asked)
            said = json.loads(raw).get("say", "") if raw.strip().startswith("{") else ""
            checked = planning.read(json.dumps({"danger": False, "steps": [], "say": said}), known)
            if not said or checked["steps"] or checked["say"] != said.strip():
                dropped.append((text, said))
                continue
            answer = {"danger": False, "steps": [], "say": said.strip()}
        else:
            steps, refused = planning.steps_in(steps_of(text, label))
            assert not refused, (text, label)
            answer = {"danger": False, "steps": steps, "say": ""}
        out.append({"kind": "plan", "label": label, "messages": asked, "answer": json.dumps(answer, ensure_ascii=False)})
        if i % 100 == 0:
            print(i, "of", len(rows), flush=True)
    path = HERE / "data" / "examples.jsonl"
    path.write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in out), "utf-8")
    print(len(out), "examples;", len(dropped), "talk replies dropped by the checks")
    for text, said in dropped:
        print("  dropped:", text, "->", said[:100])


if __name__ == "__main__":
    main()
