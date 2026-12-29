"""A LoRA for Qwen3-1.7B on data/examples.jsonl, on a 4 GB card (4-bit base, one example at a time).

Only the answer is learnt: the loss covers the answer tokens and the end mark, never the prompt, and the output
layer runs only over those positions (over the whole 2,300-token prompt it would not fit in memory).
Nothing is downloaded: the base model must already be in the Hugging Face cache.

    .venv-train/bin/python voice/train/lora.py --trial 20        # speed and memory, then stop
    .venv-train/bin/python voice/train/lora.py [--resume]        # the full run; saves every 200 steps
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import os
import random
import sys
import time
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")

import torch  # noqa: E402
from peft import LoraConfig, PeftModel, get_peft_model, prepare_model_for_kbit_training  # noqa: E402
from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig  # noqa: E402

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
from form import prompt  # noqa: E402

BASE = glob.glob(os.path.expanduser("~/.cache/huggingface/hub/models--Qwen--Qwen3-1.7B/snapshots/*/"))[0]
OUT = HERE / "out"
EPOCHS, ACCUMULATE, RATE, WARMUP, HELD_OUT = 2, 8, 1e-4, 20, 0.04


def examples(tok: AutoTokenizer) -> list[tuple[list[int], int]]:
    """(token ids, how many at the end are the answer)."""
    rows = []
    for line in (HERE / "data" / "examples.jsonl").read_text("utf-8").splitlines():
        e = json.loads(line)
        asked = tok(prompt(e["messages"]), add_special_tokens=False)["input_ids"]
        answer = tok(e["answer"] + "<|im_end|>", add_special_tokens=False)["input_ids"]
        rows.append((asked + answer, len(answer)))
    return rows


def loss_of(model: torch.nn.Module, ids: list[int], answer: int) -> torch.Tensor:
    x = torch.tensor([ids], device="cuda")
    logits = model(input_ids=x, logits_to_keep=answer + 1, use_cache=False).logits[0, :-1].float()
    return torch.nn.functional.cross_entropy(logits, x[0, -answer:])


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--trial", type=int, default=0)
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    torch.manual_seed(0)
    tok = AutoTokenizer.from_pretrained(BASE)
    model = AutoModelForCausalLM.from_pretrained(
        BASE,
        quantization_config=BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
                                               bnb_4bit_compute_dtype=torch.bfloat16),
        device_map="cuda", dtype=torch.bfloat16,
    )
    model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
    if args.resume:
        model = PeftModel.from_pretrained(model, OUT / "adapter", is_trainable=True)
    else:
        model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=0.05, task_type="CAUSAL_LM",
                                                 target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]))
    rows = examples(tok)
    random.Random(0).shuffle(rows)
    held = max(1, int(len(rows) * HELD_OUT))
    test, train = rows[:held], rows[held:]
    total = math.ceil(len(train) * EPOCHS / ACCUMULATE)
    params = [p for p in model.parameters() if p.requires_grad]
    optimiser = torch.optim.AdamW(params, lr=RATE, weight_decay=0.0)
    schedule = torch.optim.lr_scheduler.LambdaLR(
        optimiser, lambda s: min(1.0, (s + 1) / WARMUP) * 0.5 * (1 + math.cos(math.pi * min(s, total) / total)))
    start = 0
    if args.resume:
        state = torch.load(OUT / "state.pt")
        optimiser.load_state_dict(state["optimiser"])
        schedule.load_state_dict(state["schedule"])
        start = state["step"]
    print(f"{len(train)} training, {len(test)} held out, {total} steps of {ACCUMULATE}; from step {start}", flush=True)
    order = [i for _ in range(EPOCHS) for i in random.Random(1).sample(range(len(train)), len(train))]
    log = open(OUT.mkdir(exist_ok=True) or OUT / "log.txt", "a")
    began, running = time.time(), []
    model.train()
    for step in range(start, total):
        for i in order[step * ACCUMULATE:(step + 1) * ACCUMULATE]:
            loss = loss_of(model, *train[i]) / ACCUMULATE
            loss.backward()
            running.append(loss.item() * ACCUMULATE)
        torch.nn.utils.clip_grad_norm_(params, 1.0)
        optimiser.step(), schedule.step(), optimiser.zero_grad(set_to_none=True)
        done = step + 1 - start
        if done % 10 == 0 or args.trial:
            per = (time.time() - began) / done
            line = (f"step {step + 1}/{total} loss {sum(running) / len(running):.4f} {per:.1f} s/step, "
                    f"about {per * (total - step - 1) / 3600:.1f} h left, card {torch.cuda.max_memory_allocated() / 2**30:.2f} GB")
            print(line, flush=True), log.write(line + "\n"), log.flush()
            running = []
        if args.trial and done >= args.trial:
            return
        if (step + 1) % 200 == 0 or step + 1 == total:
            model.save_pretrained(OUT / "adapter")
            torch.save({"optimiser": optimiser.state_dict(), "schedule": schedule.state_dict(), "step": step + 1}, OUT / "state.pt")
            model.eval()
            with torch.no_grad():
                held_loss = sum(loss_of(model, *r).item() for r in test) / len(test)
            model.train()
            line = f"saved at step {step + 1}; held-out loss {held_loss:.4f}"
            print(line, flush=True), log.write(line + "\n"), log.flush()


if __name__ == "__main__":
    main()
