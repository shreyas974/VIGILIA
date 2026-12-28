"""What somebody can ask VIGILIA to do, as a closed list.

Fixed patterns are tried first, so that safety requests never wait for a language model. When no
pattern fits, the model may pick one name from the same list; anything else it writes is ignored.
Nothing is carried out here: the page receives the name, shows what it means, and asks the person to
press a button before anything is sent, shared, started or stopped.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

# The list is shared with the page (web/src/assistant/requests.js), which uses it for typed requests when
# this service is off: name -> what it means (for the model), whether the page must wait for a press,
# and the fixed pattern.
SHARED = json.loads(
    (Path(__file__).parents[1] / "web" / "src" / "assistant" / "requests.json").read_text("utf-8")
)
INTENTS: dict[str, tuple[str, bool]] = {
    name: (r["meaning"], r["touch"]) for name, r in SHARED["requests"].items()
}
CHAT = "chat"
_PATTERNS = {name: re.compile(r["pattern"], re.I) for name, r in SHARED["requests"].items()}
# "Show nearby police stations" is a search; "I need help, where is the police station" is not.
_URGENT = re.compile(SHARED["urgent"], re.I)


def recognise(text: str) -> str | None:
    """The request a fixed pattern finds, or None."""
    said = text.replace("\u2019", "'").strip()
    if not _URGENT.search(said):
        for place in ("hospital", "police"):
            if _PATTERNS[place].search(said):
                return place
    return next((name for name, pattern in _PATTERNS.items() if pattern.search(said)), None)


# "I'm okay" is an answer to a check-in, so only the person's plain words count for it, never a guess of
# the model ("Am I safe here?" is not that answer).
GUESSABLE = [name for name in INTENTS if name != "okay"]
SCHEMA = {
    "type": "object",
    "properties": {"intent": {"type": "string", "enum": [*GUESSABLE, CHAT]}},
    "required": ["intent"],
}
EXAMPLES = (
    ("Am I safe on this road?", CHAT),
    ("Please ring my brother", CHAT),
    ("I am scared of the dark", CHAT),
    ("Can you look after me until I get home?", "start"),
    ("I think a man is behind me", "help"),
    ("We have arrived, that's all for today", "stop"),
    ("Which people will get my request?", "contacts"),
    ("Tell me a joke", CHAT),
    ("Does the app hear me right now?", "microphone"),
    ("Let my sister see where I am", "share"),
)
CLASSIFY = (
    "Which request does the sentence make? Pick chat unless the sentence clearly asks for one of the "
    "others. Questions about safety, feelings, and requests that are not on the list are chat.\n"
    + "\n".join(f"{name}: {INTENTS[name][0]}" for name in GUESSABLE)
    + "\nchat: feelings, small talk, general questions, and everything VIGILIA cannot do\n\nExamples:\n"
    + "\n".join(f"{said} -> {name}" for said, name in EXAMPLES)
)


def validated(raw: str) -> str:
    """The model's pick if it is on the list, otherwise ordinary conversation."""
    try:
        picked = json.loads(raw).get("intent")
    except (ValueError, AttributeError):
        return CHAT
    return picked if picked in GUESSABLE else CHAT


def needs_touch(name: str) -> bool:
    """Whether the page must wait for a press of a button."""
    return INTENTS[name][1]


# What the model must never claim: it has no way to do any of it.
CLAIM = re.compile(
    r"\bI(?:'ve| have|'ll| will|'m| am)?\s+(?:just |already |now )?"
    r"(?:call(?:ed|ing)?|sen[dt](?:ing)?|alert(?:ed|ing)?|shar(?:e|ed|ing)|notif(?:y|ied|ying)|"
    r"dispatch(?:ed|ing)?|contact(?:ed|ing)?|track(?:ed|ing)?|monitor(?:ed|ing)?|watch(?:ed|ing)?)\b|"
    r"(?<!if )(?<!whether )(?<!that )\byou(?:'re| are) (?:completely |perfectly |quite )?safe\b|\bstay safe\b|"
    r"(?<!any )(?<!no )\b(?:safest|safer|safe) (?:routes?|roads?|streets?|ways?|paths?|areas?|places?|spots?|walks?|trips?|journeys?)\b|"
    r"\b(?:sounds?|looks?|seems?|feels?|probably|should be) (?:\w+ ){0,2}safe\b|\b(?:road|street|area|place|it)(?:'s| is) (?:very |quite |generally )?safe\b|"
    r"\bhelp (?:is (?:on|coming)|will (?:come|arrive|be))\b|\bpolice (?:are|will)\b|"
    r"\bcontacts? (?:will|have been|has been|were|was) (?:be )?(?:notified|alerted|called|contacted|told)\b|"
    r"\bbutton will help\b",
    re.I,
)
INSTEAD = "I can't do that or see around you myself. Use the buttons here, or call 112 in danger."


def honest(sentence: str) -> str:
    """The sentence, or a plain correction when it claims something VIGILIA cannot do."""
    return INSTEAD if CLAIM.search(sentence.replace("\u2019", "'")) else sentence
