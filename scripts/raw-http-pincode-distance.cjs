#!/usr/bin/env node

const fs = require("node:fs/promises");
const http = require("node:http");
const https = require("node:https");
const readline = require("node:readline/promises");
const { stdin: input, stdout: output } = require("node:process");
const { URL } = require("node:url");

let JSDOM;
try {
  ({ JSDOM } = require("jsdom"));
} catch {
  console.error("Missing dependency: jsdom. Run this from the parent project or install jsdom.");
  process.exit(1);
}

const DEFAULT_PAGE_PATH = "/Others/GetPinCodeDistance";
const DEFAULT_CAPTCHA_PATH = "/get-captcha-image";

function parseArgs(argv) {
  const args = {
    baseUrl: "https://einvoice1.gst.gov.in",
    pagePath: DEFAULT_PAGE_PATH,
    from: "560038",
    to: "201310",
    captchaPath: DEFAULT_CAPTCHA_PATH,
    captchaFile: "captcha.png",
    replaySame: false,
    mutateTo: null,
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--base-url") args.baseUrl = next, i += 1;
    else if (arg === "--page-path") args.pagePath = next, i += 1;
    else if (arg === "--captcha-path") args.captchaPath = next, i += 1;
    else if (arg === "--captcha-file") args.captchaFile = next, i += 1;
    else if (arg === "--from") args.from = next, i += 1;
    else if (arg === "--to") args.to = next, i += 1;
    else if (arg === "--captcha") args.captcha = next, i += 1;
    else if (arg === "--replay-same") args.replaySame = true;
    else if (arg === "--mutate-to") args.mutateTo = next, i += 1;
    else if (arg === "--help") {
      console.log(`Usage:
  node scripts/raw-http-pincode-distance.cjs --base-url https://einvoice1.gst.gov.in --from 560038 --to 201310

Options:
  --page-path /Others/GetPinCodeDistance
  --captcha-path /get-captcha-image
  --captcha-file captcha.png
  --captcha CODE
  --replay-same
  --mutate-to PIN`);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return args;
}

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  store(setCookieHeaders = []) {
    for (const header of setCookieHeaders) {
      const [pair] = header.split(";");
      const index = pair.indexOf("=");
      if (index > 0) this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
  }

  header() {
    return [...this.cookies.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
  }

  toJSON() {
    return Object.fromEntries(this.cookies.entries());
  }
}

function request(method, urlString, { headers = {}, body = null, timeoutMs = 45_000 } = {}) {
  const url = new URL(urlString);
  const transport = url.protocol === "http:" ? http : https;
  const bodyBuffer = body == null ? null : Buffer.from(body);

  return new Promise((resolve, reject) => {
    const req = transport.request({
      method,
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      timeout: timeoutMs,
      headers: {
        "User-Agent": "Mozilla/5.0 NIC-distance-debug/1.0",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        ...headers,
        ...(bodyBuffer ? { "Content-Length": bodyBuffer.length } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({
        statusCode: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });

    req.on("timeout", () => req.destroy(new Error(`Request timed out: ${method} ${urlString}`)));
    req.on("error", reject);
    if (bodyBuffer) req.write(bodyBuffer);
    req.end();
  });
}

function absoluteUrl(baseUrl, pathOrUrl) {
  return new URL(pathOrUrl, baseUrl).toString();
}

function parseForm(html, baseUrl) {
  const dom = new JSDOM(html);
  const document = dom.window.document;
  const form = document.querySelector("#FormPincodeSearch") || document.querySelector("form");
  if (!form) throw new Error("No form found in HTML.");

  const fields = {};
  for (const el of form.querySelectorAll("input, textarea, select")) {
    if (!el.name || el.disabled) continue;
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (["submit", "button", "image", "file", "reset"].includes(type)) continue;
    if ((type === "checkbox" || type === "radio") && !el.checked) continue;
    fields[el.name] = el.value || "";
  }

  return {
    action: absoluteUrl(baseUrl, form.getAttribute("action") || DEFAULT_PAGE_PATH),
    method: (form.getAttribute("method") || "GET").toUpperCase(),
    fields,
    hidden: [...form.querySelectorAll("input[type='hidden']")].map((el) => ({
      name: el.name,
      length: (el.value || "").length,
      prefix: (el.value || "").slice(0, 80),
    })),
  };
}

function buildPayload(form, from, to, captcha) {
  return new URLSearchParams({
    ...form.fields,
    "PincodeDistance.FromPincode": from,
    "PincodeDistance.ToPincode": to,
    CaptchaCode: captcha,
    submit: "Save",
  }).toString();
}

function parseDistance(html) {
  const dom = new JSDOM(html);
  const document = dom.window.document;
  const tables = [...document.querySelectorAll("table")];

  for (const table of tables) {
    const rows = [...table.querySelectorAll("tr")].map((row) =>
      [...row.querySelectorAll("th,td")].map((cell) => cell.textContent.replace(/\s+/g, " ").trim())
    );
    const headerIndex = rows.findIndex((cells) => cells.some((cell) => /Distance\s*\(\s*KM\s*\)/i.test(cell)));
    if (headerIndex === -1) continue;
    const dataRow = rows.slice(headerIndex + 1).find((cells) => cells.length >= 3 && /^\d{6}$/.test(cells[0]));
    if (!dataRow) continue;
    const distance = Number((dataRow[2].match(/\d+/) || [])[0]);
    return {
      from: dataRow[0],
      to: dataRow[1],
      distance: Number.isFinite(distance) ? distance : null,
    };
  }

  const text = document.body?.textContent?.replace(/\s+/g, " ").trim() || "";
  return { distance: null, errorText: text.slice(0, 1000) };
}

async function main() {
  const args = parseArgs(process.argv);
  const jar = new CookieJar();
  const pageUrl = absoluteUrl(args.baseUrl, args.pagePath);
  const captchaUrl = absoluteUrl(args.baseUrl, args.captchaPath);

  const page = await request("GET", pageUrl);
  jar.store(page.headers["set-cookie"]);
  if (page.statusCode >= 400) throw new Error(`GET failed: ${page.statusCode}`);

  const form = parseForm(page.body.toString("utf8"), pageUrl);
  console.log("Hidden inputs:", JSON.stringify(form.hidden, null, 2));
  console.log("Cookies:", JSON.stringify(jar.toJSON(), null, 2));

  const captcha = await request("GET", captchaUrl, {
    headers: {
      Cookie: jar.header(),
      Referer: pageUrl,
      Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
    },
  });
  jar.store(captcha.headers["set-cookie"]);
  await fs.writeFile(args.captchaFile, captcha.body);
  console.log(`Captcha saved to ${args.captchaFile}`);

  let captchaCode = args.captcha;
  if (!captchaCode) {
    const rl = readline.createInterface({ input, output });
    captchaCode = (await rl.question("Enter captcha code: ")).trim();
    rl.close();
  }

  const payload = buildPayload(form, args.from, args.to, captchaCode);
  console.log("POST body:", payload);

  const submit = await request("POST", form.action, {
    headers: {
      Cookie: jar.header(),
      Referer: pageUrl,
      Origin: new URL(args.baseUrl).origin,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    },
    body: payload,
  });
  jar.store(submit.headers["set-cookie"]);
  const html = submit.body.toString("utf8");
  await fs.writeFile("last-response.html", html);
  console.log("Result:", JSON.stringify(parseDistance(html), null, 2));

  if (args.replaySame || args.mutateTo) {
    const replayPayload = args.mutateTo
      ? buildPayload(form, args.from, args.mutateTo, captchaCode)
      : payload;
    const replay = await request("POST", form.action, {
      headers: {
        Cookie: jar.header(),
        Referer: pageUrl,
        Origin: new URL(args.baseUrl).origin,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: replayPayload,
    });
    const replayHtml = replay.body.toString("utf8");
    await fs.writeFile("replay-response.html", replayHtml);
    console.log("Replay result:", JSON.stringify(parseDistance(replayHtml), null, 2));
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
