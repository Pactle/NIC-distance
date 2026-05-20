# Captcha Handling and OCR.space Policy

Date: 2026-05-20

## Short Answer

use OCR.space, AntiCaptcha, or any other OCR/captcha-solving service to automatically solve NIC captchas.


## What Is Allowed

Allowed workflows:

- Fetch the NIC page server-side.
- Preserve NIC cookies and request-verification tokens in a local session.
- send captcha to ocr space and submit it to nic in same format as defined
- Submit the form to NIC.
- Parse the returned HTML distance table.
- Cache successful PIN-to-PIN distances.
- Use OCR.space for images/documents that you own or are explicitly authorized to OCR.

## Official Access Path

For full automation, the correct route is permissioned access:

- Ask NIC/GST/e-invoice support whether an official distance API exists.
- Use an API key, client credential, or approved integration if provided.
- Document rate limits and allowed use cases.
- Keep credentials server-side.

If official API access is granted, replace the captcha-backed form submitter with the official endpoint.

## OCR.space Usage for Authorized Images

OCR.space can be used for images you own or have permission to process. A standalone helper exists at:

```text
scripts/ocr-space-image.cjs
```

Example:

```powershell
$env:OCR_SPACE_API_KEY="your_key_here"
node .\scripts\ocr-space-image.cjs --image .\sample.png
```

With a public image URL:

```powershell
$env:OCR_SPACE_API_KEY="your_key_here"
node .\scripts\ocr-space-image.cjs --url "https://example.com/image.png"
```

OCR engines can be compared with:

```powershell
node .\scripts\ocr-space-image.cjs --image .\sample.png --engine 1
node .\scripts\ocr-space-image.cjs --image .\sample.png --engine 2
node .\scripts\ocr-space-image.cjs --image .\sample.png --engine 3
```

Expected output:

```json
{
  "parsedText": "recognized text"
}
```

## Security Notes

Do not commit OCR API keys.

Use environment variables:

```powershell
$env:OCR_SPACE_API_KEY="your_key_here"
```

If an API key is pasted into chat, logs, screenshots, or source code, treat it as exposed and rotate it.

## Distance Desk Policy

Distance Desk should keep these boundaries:

- The captcha image may be proxied to the frontend.
- The user must manually enter the captcha.
- The backend may submit the user-entered captcha to NIC.
- The backend may parse and cache successful results.
- OCR integrations must remain separate from NIC captcha handling.

This keeps the app useful, reliable, and respectful of the upstream service controls.
