# NIC PIN Distance Research Utility

This folder contains a small reverse-engineering/debugging kit for NIC PIN-to-PIN distance pages.

## Files

- `docs/findings.md` - technical findings report.
- `docs/captcha-automation-policy.md` - compliant captcha/OCR policy and future architecture notes.
- `docs/deployment.md` - hosting instructions for Render/Railway-style Node services.
- `server.cjs` - local frontend + backend proxy that displays the NIC captcha, accepts manual captcha entry, submits to NIC, and renders the distance.
- `public/` - local frontend assets.
- `scripts/raw-http-pincode-distance.cjs` - raw HTTP prototype with cookie jar, captcha download, manual captcha prompt, POST submit, and HTML result parsing.
- `scripts/playwright-pincode-distance.cjs` - browser prototype that logs full document POSTs, form submissions, hidden fields, cookies, and extracts the distance table.

## Captured Endpoint

The HTML you captured posts here:

```text
POST /Others/GetPinCodeDistance
```

with these core fields:

```text
PincodeDistance.FromPincode
PincodeDistance.ToPincode
CaptchaCode
submit=Save
__RequestVerificationToken
```

## Raw HTTP Run

```powershell
node .\scripts\raw-http-pincode-distance.cjs --base-url https://einvoice1.gst.gov.in --from 560038 --to 201310
```

The script saves the captcha image to `captcha.png`, then prompts for the code.

## Local Frontend

Start the local proxy UI:

```powershell
cd C:\Users\moksh\Downloads\hitech\nic-pin-distance-research
node .\server.cjs
```

Open:

```text
http://127.0.0.1:8787/
```

Flow:

1. The backend fetches the NIC page and stores its cookies/token in a local session.
2. The frontend displays the captcha image proxied from NIC.
3. You type the captcha into the local form.
4. The backend posts the form to `/Others/GetPinCodeDistance`.
5. The frontend renders the returned distance table.

Verified sample:

```json
{
  "from": "560038",
  "to": "201310",
  "distance": 2123
}
```

## Deploy

This app should be hosted as a Node web service, not a static-only site.

[Deploy to Render](https://render.com/deploy?repo=https://github.com/Pactle/NIC-distance)

Deployment details are in `docs/deployment.md`.

Replay tests:

```powershell
node .\scripts\raw-http-pincode-distance.cjs --base-url https://einvoice1.gst.gov.in --from 560038 --to 201310 --replay-same
node .\scripts\raw-http-pincode-distance.cjs --base-url https://einvoice1.gst.gov.in --from 560038 --to 201310 --mutate-to 110001
```

## Playwright Run

Install Playwright in the project if it is not already present:

```powershell
pnpm add -D playwright
pnpm exec playwright install chromium
```

Then run:

```powershell
node .\scripts\playwright-pincode-distance.cjs --base-url https://einvoice1.gst.gov.in --from 560038 --to 201310
```

The Playwright script runs headful by default so the captcha can be solved manually.

## OCR.space Helper

For images you own or are authorized to process:

```powershell
$env:OCR_SPACE_API_KEY="your_key_here"
node .\scripts\ocr-space-image.cjs --image .\sample.png
```

Or with a public image URL:

```powershell
$env:OCR_SPACE_API_KEY="your_key_here"
node .\scripts\ocr-space-image.cjs --url "https://example.com/image.png"
```

This helper is intentionally standalone and is not wired to the NIC captcha flow.

## Result Shape

Expected successful output:

```json
{
  "from": "560038",
  "to": "201310",
  "distance": 2123
}
```

cd C:\Users\moksh\Downloads\hitech\nic-pin-distance-research
$env:OCR_SPACE_API_KEY="your_key_here"
node .\scripts\ocr-space-image.cjs --image .\sample.png

K82694696788957
