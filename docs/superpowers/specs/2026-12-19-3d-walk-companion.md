# VIGILIA · A light along the way

## Comparison
| Reference | What it does well | What VIGILIA uses |
| --- | --- | --- |
| [Lusion](https://lusion.co/) | Uses real-time 3D and motion to tell a visual story. | One original, composed scene leads the eye to the companion. The app does not delay for a cinematic intro. |
| [Bruno Simon](https://bruno-simon.com/) | A tangible, explorable three-dimensional world gives buttons and actions a setting. | A small illustrated street makes the product understandable. It is not a real map, needs no driving or dragging, and never represents a danger level. |
| Previous VIGILIA | Warm illustration, bilingual picture cards and local voice worked. The cards mainly directed people to another page. | The companion carries an optional timed check-in from voice or picture to walk setup, checks in while the page is open, and lets the walker reply or end the walk. |

## Safety boundary
The companion is an automated interface, not a human guard or an emergency service. A timed check-in is in-page only, needs an explicit live start and never sends alerts. No reply, a late reply, or switching tabs cannot share location or contact anyone. SOS still requires a direct user action; a written inbox request is not a read receipt, phone call, or SMS. Location remains separately consented. The preview is fictional and no control there sends anything. Timed reminders are separate from the existing signal-based engine; they do not validate danger detection.

## Test scope
Node tests cover schedule bounds, elapsed deadlines, acknowledgement, cancel, explicit navigation and emergency priority. The Firebase emulator and synthetic browser inputs let us verify the workflow without notifying real contacts. On-device recognition depends on language support and remains optional; tapping works without speaking or typing. The test scope does not establish actual protection or emergency response.
