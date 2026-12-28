# Security Policy

## Supported versions

MistFall is a static, client-side web app. Security fixes land on the `main` branch and in the
latest release; older snapshots are not patched.

| Version | Supported |
| --- | --- |
| `main` / latest release | ✅ |
| older commits | ❌ |

## What is in scope

- The app in `src/` and `index.html` (including the DOM/HUD layer, photo-mode downloads and the
  Web Audio code)
- The making-of tooling in `making-of/` and `tools/` (Colab notebook, capture driver, TTS
  generator, Remotion editor scripts)
- Supply-chain issues in the npm dependency trees (`package-lock.json`,
  `making-of/editor/package-lock.json`)

MistFall has **no backend, no accounts, no cookies and no analytics**. It does not send project
data anywhere; the only network requests are for its own static files.

## Out of scope

- Anything that needs an already-compromised browser, operating system, GPU driver or extension
- Denial of service against your own machine (huge viewport, exhausted GPU memory, etc.)
- Findings that only apply to outdated browsers or the dependencies' own upstream code without a
  way to exploit them here
- Self-XSS or social engineering

## Reporting a vulnerability

Please **do not open a public issue** for a vulnerability.

- Preferred: open a private report through GitHub's
  [Security Advisories](https://github.com/uzairdeveloper223/MistFall/security/advisories/new) on
  this repository ("Report a vulnerability").
- Alternative: email **contact@uzair.is-a.dev** with `MistFall security` in the subject.

Include what you can: affected file or URL, steps to reproduce, browser and version, impact, and a
proof of concept if you have one. Please give me a reasonable window to fix the issue before
disclosing it publicly; I will credit you in the fix commit and the advisory unless you prefer
otherwise.

This is a personal open-source project, so responses are best-effort — expect an acknowledgement
within a few days.

## Safe harbour

Good-faith research that follows this policy, stays within the scope above and does not harm the
project, its users or third-party services will not be pursued or reported.
