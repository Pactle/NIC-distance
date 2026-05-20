#!/usr/bin/env node

const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");
const { URL } = require("node:url");

let JSDOM;
try {
  ({ JSDOM } = require("jsdom"));
} catch {
  console.error("Missing dependency: jsdom. Run this from the parent project where jsdom is installed.");
  process.exit(1);
}

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 8787);
const DEFAULT_BASE_URL = process.env.NIC_BASE_URL || "https://einvoice1.gst.gov.in";
const DEFAULT_PAGE_PATH = process.env.NIC_PAGE_PATH || "/Others/GetPinCodeDistance";
const DEFAULT_CAPTCHA_PATH = process.env.NIC_CAPTCHA_PATH || "/get-captcha-image";

const sessions = new Map();

process.on("uncaughtException", (error) => {
  console.error("uncaughtException", error.stack || error.message);
});

process.on("unhandledRejection", (reason) => {
  console.error("unhandledRejection", reason && reason.stack ? reason.stack : reason);
});

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  store(setCookieHeaders = []) {
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders].filter(Boolean);
    for (const header of list) {
      const [pair] = String(header).split(";");
      const index = pair.indexOf("=");
      if (index > 0) this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
  }

  header() {
    return [...this.cookies.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
  }

  json() {
    return Object.fromEntries(this.cookies.entries());
  }
}

function json(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload, null, 2));
}

function serveFile(res, filePath, contentType) {
  fs.readFile(filePath, (error, body) => {
    if (error) {
      json(res, 404, { error: "File not found" });
      return;
    }
    res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store" });
    res.end(body);
  });
}

function absoluteUrl(baseUrl, pathOrUrl) {
  return new URL(pathOrUrl, baseUrl).toString();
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
        "User-Agent": "Mozilla/5.0 NIC-distance-local-proxy/1.0",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        ...headers,
        ...(bodyBuffer ? { "Content-Length": bodyBuffer.length } : {}),
      },
    }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve({
        statusCode: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks),
      }));
    });

    req.on("timeout", () => req.destroy(new Error(`Timed out: ${method} ${urlString}`)));
    req.on("error", reject);
    if (bodyBuffer) req.write(bodyBuffer);
    req.end();
  });
}

function parseForm(html, baseUrl) {
  const dom = new JSDOM(html);
  const document = dom.window.document;
  const form = document.querySelector("#FormPincodeSearch") || document.querySelector("form");
  if (!form) throw new Error("No distance form found on NIC page.");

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
    method: (form.getAttribute("method") || "POST").toUpperCase(),
    fields,
    hidden: [...form.querySelectorAll("input[type='hidden']")].map((el) => ({
      name: el.name,
      length: (el.value || "").length,
      prefix: (el.value || "").slice(0, 80),
    })),
  };
}

function parseDistance(html) {
  const dom = new JSDOM(html);
  const document = dom.window.document;

  for (const table of document.querySelectorAll("table")) {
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

  const message = document.querySelector(".divError")?.textContent || document.body?.textContent || "";
  return {
    distance: null,
    errorText: message.replace(/\s+/g, " ").trim().slice(0, 1000),
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function newSessionId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

async function createNicSession({ baseUrl = DEFAULT_BASE_URL, pagePath = DEFAULT_PAGE_PATH, captchaPath = DEFAULT_CAPTCHA_PATH }) {
  const pageUrl = absoluteUrl(baseUrl, pagePath);
  const captchaUrl = absoluteUrl(baseUrl, captchaPath);
  const jar = new CookieJar();

  const page = await request("GET", pageUrl);
  jar.store(page.headers["set-cookie"]);
  if (page.statusCode >= 400) throw new Error(`NIC page returned HTTP ${page.statusCode}`);

  const form = parseForm(page.body.toString("utf8"), pageUrl);
  const captcha = await request("GET", captchaUrl, {
    headers: {
      Cookie: jar.header(),
      Referer: pageUrl,
      Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
    },
  });
  jar.store(captcha.headers["set-cookie"]);
  if (captcha.statusCode >= 400) throw new Error(`NIC captcha returned HTTP ${captcha.statusCode}`);

  const sessionId = newSessionId();
  const contentType = captcha.headers["content-type"] || "image/png";
  sessions.set(sessionId, {
    createdAt: Date.now(),
    baseUrl,
    pageUrl,
    captchaUrl,
    jar,
    form,
    captcha: captcha.body,
    captchaContentType: contentType,
  });

  return {
    sessionId,
    pageUrl,
    action: form.action,
    hidden: form.hidden,
    cookies: jar.json(),
    captchaUrl: `/api/captcha/${encodeURIComponent(sessionId)}`,
  };
}

async function submitDistance({ sessionId, from, to, captcha }) {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session expired. Refresh captcha and try again.");

  const payload = new URLSearchParams({
    ...session.form.fields,
    "PincodeDistance.FromPincode": from,
    "PincodeDistance.ToPincode": to,
    CaptchaCode: captcha,
    submit: "Save",
  }).toString();

  const response = await request("POST", session.form.action, {
    headers: {
      Cookie: session.jar.header(),
      Referer: session.pageUrl,
      Origin: new URL(session.baseUrl).origin,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    },
    body: payload,
  });
  session.jar.store(response.headers["set-cookie"]);

  const html = response.body.toString("utf8");
  return {
    statusCode: response.statusCode,
    payload,
    result: parseDistance(html),
    html,
  };
}

setInterval(() => {
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [sessionId, session] of sessions) {
    if (session.createdAt < cutoff) sessions.delete(sessionId);
  }
}, 60 * 1000).unref();

const publicDir = path.join(__dirname, "public");
const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === "GET" && reqUrl.pathname === "/healthz") {
      json(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && reqUrl.pathname === "/") {
      serveFile(res, path.join(publicDir, "index.html"), "text/html; charset=utf-8");
      return;
    }
    if (req.method === "GET" && reqUrl.pathname === "/styles.css") {
      serveFile(res, path.join(publicDir, "styles.css"), "text/css; charset=utf-8");
      return;
    }
    if (req.method === "GET" && reqUrl.pathname === "/app.js") {
      serveFile(res, path.join(publicDir, "app.js"), "text/javascript; charset=utf-8");
      return;
    }
    if (req.method === "POST" && reqUrl.pathname === "/api/session") {
      const body = await readBody(req);
      json(res, 200, await createNicSession(body));
      return;
    }
    if (req.method === "GET" && reqUrl.pathname.startsWith("/api/captcha/")) {
      const sessionId = decodeURIComponent(reqUrl.pathname.split("/").pop());
      const session = sessions.get(sessionId);
      if (!session) {
        json(res, 404, { error: "Session expired" });
        return;
      }
      res.writeHead(200, {
        "Content-Type": session.captchaContentType,
        "Cache-Control": "no-store",
      });
      res.end(session.captcha);
      return;
    }
    if (req.method === "POST" && reqUrl.pathname === "/api/distance") {
      const body = await readBody(req);
      const output = await submitDistance(body);
      fs.writeFileSync(path.join(__dirname, "last-response.html"), output.html);
      delete output.html;
      json(res, 200, output);
      return;
    }

    json(res, 404, { error: "Not found" });
  } catch (error) {
    json(res, 500, { error: error.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`NIC distance frontend running at http://${HOST}:${PORT}`);
  console.log(`Target: ${DEFAULT_BASE_URL}${DEFAULT_PAGE_PATH}`);
});
