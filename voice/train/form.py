"""The text Ollama gives Qwen3 for a chat with think switched off (the template of qwen3:1.7b, 29 Dec 2026).

Training must see exactly what the model sees when the voice service asks it; check_form() compares the token
count with Ollama's own count.
"""

from __future__ import annotations


def prompt(messages: list[dict[str, str]]) -> str:
    text = ""
    system = [m["content"] for m in messages if m["role"] == "system"]
    if system:
        text += "<|im_start|>system\n\n" + system[0] + "<|im_end|>\n"
    rest = [m for m in messages if m["role"] != "system"]
    last_user = max(i for i, m in enumerate(rest) if m["role"] == "user")
    for i, m in enumerate(rest):
        if m["role"] == "user":
            text += "<|im_start|>user\n" + m["content"] + (" /no_think" if i == last_user else "") + "<|im_end|>\n"
        else:
            text += "<|im_start|>assistant\n" + m["content"] + "<|im_end|>\n"
    return text + "<|im_start|>assistant\n<think>\n\n</think>\n\n"
