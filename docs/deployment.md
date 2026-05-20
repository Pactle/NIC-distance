# Deployment Guide

## Recommended Host

Use a Node web-service host such as Render, Railway, Fly.io, or a VPS.

This app is not only static HTML. It has a backend proxy (`server.cjs`) that:

- fetches the NIC page
- stores cookies and anti-forgery token in a short-lived server session
- proxies the captcha image
- submits the user-entered captcha and PIN form to NIC
- parses the returned distance table

Because of that, static-only Netlify hosting is not the right default. Netlify would require converting the backend into serverless functions and adding external session storage.

## Render Blueprint

This repo includes:

```text
render.yaml
package.json
package-lock.json
Procfile
```

Render can deploy this directly from GitHub.

Steps:

1. Push this repo to GitHub.
2. Open Render.
3. Choose "New" > "Blueprint".
4. Connect the GitHub repo.
5. Render will read `render.yaml`.
6. Deploy the `nic-distance-desk` web service.

The blueprint sets:

```text
HOST=0.0.0.0
NIC_BASE_URL=https://einvoice1.gst.gov.in
NIC_PAGE_PATH=/Others/GetPinCodeDistance
NIC_CAPTCHA_PATH=/get-captcha-image
```

Render will provide `PORT` automatically.

## Railway

Railway can run the app using:

```text
npm start
```

Required environment variables:

```text
HOST=0.0.0.0
NIC_BASE_URL=https://einvoice1.gst.gov.in
NIC_PAGE_PATH=/Others/GetPinCodeDistance
NIC_CAPTCHA_PATH=/get-captcha-image
```

Railway provides `PORT` automatically.

## Local Verification

```powershell
npm install
npm run check
npm start
```

Open:

```text
http://127.0.0.1:8787/
```

Health check:

```text
http://127.0.0.1:8787/healthz
```

## Production Notes

- Keep captcha manual.
- Do not deploy OCR/captcha-solving logic for NIC captcha.
- Add caching before high-volume usage.
- Use HTTPS on the public host.
- Expect upstream NIC throttling if many users submit requests from one hosted IP.
