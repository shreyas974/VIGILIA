# Archived: the phone (hardware) phase

On 27 November 2026 the team decided to build VIGILIA as software only: a browser web app instead
of an Android app, and no field pilot with phones
([amendment v1.3](../../docs/protocol/amendment_v1_3.md)). The phone work is kept here, unchanged,
in case it is needed again. Nothing in the project imports or tests it.

| Item | What it was |
| --- | --- |
| `engine-kotlin/` | Kotlin port of the decision engine and safety guard. It matched the Python engine on all 6,463 reference decisions (largest difference 7e-15) when archived. Its reference cases now live in `tests/reference_cases/engine.json.gz`, where the browser port is checked against them |
| `phone_export/` | `vigilia.phone.export`: exported the sound expert to TensorFlow Lite and wrote the phone configuration |
| `hardware_handover.md` | The plan for the phone phase, written on 23 November 2026 |

The exported phone files (`sound.tflite`, 13.9 MB, and `phone_config.json`) are not in git; they
were moved to `data/archive/hardware/phone/`.
