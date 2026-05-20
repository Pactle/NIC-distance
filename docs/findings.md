# NIC PIN-to-PIN Distance Lookup Findings

Date: 2026-05-20

## Confirmed Targets

There are at least two similar NIC distance pages:

1. Public e-waybill page:
   `https://ewaybillgst.gov.in/Others/P2PDistance.aspx`

   This is legacy ASP.NET WebForms. It uses a single `aspnetForm`, full document POST, `Captcha.aspx`, and hidden state fields:

   - `__VIEWSTATE`
   - `__VIEWSTATEGENERATOR`
   - `__EVENTVALIDATION`
   - `__EVENTTARGET`
   - `__EVENTARGUMENT`
   - `__VIEWSTATEENCRYPTED`
   - `__SCROLLPOSITIONX`
   - `__SCROLLPOSITIONY`

2. Captured e-invoice page:
   `PinCodeDistance - nic.einvoice.web`

   This is not WebForms. It is ASP.NET Core/MVC-style server-rendered HTML. The form posts to:

   ```text
   POST /Others/GetPinCodeDistance
   Content-Type: application/x-www-form-urlencoded
   ```

## Captured E-Invoice Form Mechanics

Form:

```html
<form id="FormPincodeSearch" method="post" action="/Others/GetPinCodeDistance">
```

Important fields:

```text
PincodeDistance.FromPincode=560038
PincodeDistance.ToPincode=201310
CaptchaCode=G3SX9E
submit=Save
__RequestVerificationToken=<anti-forgery token>
```

Captcha:

```text
GET /get-captcha-image
```

Observed result table:

```json
{
  "from": "560038",
  "to": "201310",
  "distance": 2123
}
```

## Request Flow

The browser does not need Fetch/XHR to show the result. The important request is a document navigation POST:

1. `GET /Others/GetPinCodeDistance`
2. Server returns HTML form, captcha image URL, cookies, and `__RequestVerificationToken`.
3. Browser downloads captcha image using the same cookie session.
4. User submits form.
5. Browser sends a full page POST to `/Others/GetPinCodeDistance`.
6. Server validates anti-forgery token, cookies, form fields, and captcha.
7. Server renders the result table in the returned HTML.

## Hidden Token Meaning

For the captured e-invoice page:

- `__RequestVerificationToken` is ASP.NET anti-CSRF state.
- It should be treated as session-bound and page-load-specific.
- It replaces the WebForms `__VIEWSTATE` and `__EVENTVALIDATION` model.

For the public e-waybill WebForms page:

- `__VIEWSTATE` stores server control state.
- `__EVENTVALIDATION` validates submitted control/event values.
- `__VIEWSTATEGENERATOR` identifies the page state generator.
- `__EVENTTARGET` and `__EVENTARGUMENT` are used by `__doPostBack`; the Go button is a normal submit button.

## Automation Feasibility

Automation is feasible only with a human-solved captcha or an approved captcha-solving workflow. There is no evidence of a public unauthenticated REST API for this lookup. The distance value is returned in server-rendered HTML.

Recommended production posture:

- Use Playwright or raw HTTP only for permitted internal/debug workflows.
- Cache successful `(fromPin, toPin) -> distance` results aggressively.
- Treat captcha and anti-forgery token as session-bound.
- Expect replay of the same POST to fail or become unreliable if captcha is single-use.
- Expect rate limiting or WAF behavior on repeated raw requests.
- Keep a fallback source for distance data if this workflow is operationally important.

## Minimum Required Fields

For the captured e-invoice endpoint, the minimum likely POST body is:

```text
PincodeDistance.FromPincode=<6 digit source PIN>
PincodeDistance.ToPincode=<6 digit destination PIN>
CaptchaCode=<manual captcha>
submit=Save
__RequestVerificationToken=<token from same session GET>
```

Cookies from the initial GET must be retained for both captcha download and POST.

## Open Experiments

The scripts in this folder include switches for the remaining validation work:

- replay same POST with same cookies/token/captcha
- mutate one pincode after a successful POST
- compare failures for missing token, missing captcha, and stale cookies

These tests should be run carefully because repeated captcha submissions may trigger throttling.
