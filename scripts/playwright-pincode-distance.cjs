#!/usr/bin/env node

const fs = require("node:fs/promises");
const readline = require("node:readline/promises");
const { stdin: input, stdout: output } = require("node:process");

let chromium;

function parseArgs(argv) {
  const args = {
    baseUrl: "https://einvoice1.gst.gov.in",
    pagePath: "/Others/GetPinCodeDistance",
    from: "560038",
    to: "201310",
    headless: false,
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--base-url") args.baseUrl = next, i += 1;
    else if (arg === "--page-path") args.pagePath = next, i += 1;
    else if (arg === "--from") args.from = next, i += 1;
    else if (arg === "--to") args.to = next, i += 1;
    else if (arg === "--captcha") args.captcha = next, i += 1;
    else if (arg === "--headless") args.headless = true;
    else if (arg === "--help") {
      console.log(`Usage:
  node scripts/playwright-pincode-distance.cjs --base-url https://einvoice1.gst.gov.in --from 560038 --to 201310

Options:
  --captcha CODE
  --headless`);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function absoluteUrl(baseUrl, pathOrUrl) {
  return new URL(pathOrUrl, baseUrl).toString();
}

async function dumpForm(page) {
  return page.evaluate(() => {
    const form = document.querySelector("#FormPincodeSearch") || document.querySelector("form");
    if (!form) return null;
    return {
      action: form.action,
      method: form.method,
      hidden: [...form.querySelectorAll("input[type='hidden']")].map((el) => ({
        name: el.name,
        length: (el.value || "").length,
        prefix: (el.value || "").slice(0, 80),
      })),
      controls: [...form.querySelectorAll("input,select,textarea,button")].map((el) => ({
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute("type"),
        id: el.id || null,
        name: el.getAttribute("name"),
        value: (el.value || el.textContent || "").slice(0, 80),
      })),
    };
  });
}

async function parseDistance(page) {
  return page.evaluate(() => {
    for (const table of document.querySelectorAll("table")) {
      const rows = [...table.querySelectorAll("tr")].map((row) =>
        [...row.querySelectorAll("th,td")].map((cell) => cell.textContent.replace(/\s+/g, " ").trim())
      );
      const headerIndex = rows.findIndex((cells) => cells.some((cell) => /Distance\s*\(\s*KM\s*\)/i.test(cell)));
      if (headerIndex === -1) continue;
      const dataRow = rows.slice(headerIndex + 1).find((cells) => cells.length >= 3 && /^\d{6}$/.test(cells[0]));
      if (!dataRow) continue;
      const distance = Number((dataRow[2].match(/\d+/) || [])[0]);
      return { from: dataRow[0], to: dataRow[1], distance };
    }
    return {
      distance: null,
      text: document.body.innerText.replace(/\s+/g, " ").trim().slice(0, 1000),
    };
  });
}

async function main() {
  const args = parseArgs(process.argv);
  try {
    ({ chromium } = require("playwright"));
  } catch {
    console.error("Missing dependency: playwright. Run: pnpm add -D playwright && pnpm exec playwright install chromium");
    process.exit(1);
  }

  const browser = await chromium.launch({ headless: args.headless });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const postLog = [];

  page.on("console", (message) => console.log(`[browser:${message.type()}] ${message.text()}`));
  page.on("request", (request) => {
    if (request.method() !== "POST") return;
    const record = {
      url: request.url(),
      method: request.method(),
      resourceType: request.resourceType(),
      headers: request.headers(),
      postData: request.postData(),
    };
    postLog.push(record);
    console.log("POST request:", JSON.stringify(record, null, 2));
  });
  page.on("response", async (response) => {
    const request = response.request();
    if (request.method() === "POST") {
      console.log("POST response:", JSON.stringify({
        url: response.url(),
        status: response.status(),
        headers: response.headers(),
      }, null, 2));
    }
  });

  await page.addInitScript(() => {
    const originalSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function patchedSubmit() {
      const params = new URLSearchParams(new FormData(this));
      console.log("[form.submit]", JSON.stringify({
        action: this.action,
        method: this.method,
        body: params.toString(),
      }));
      return originalSubmit.apply(this, arguments);
    };

    document.addEventListener("submit", (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const params = new URLSearchParams(new FormData(form));
      const submitter = event.submitter;
      if (submitter && submitter.name) params.append(submitter.name, submitter.value || "");
      console.log("[submit-event]", JSON.stringify({
        action: form.action,
        method: form.method,
        submitter: submitter ? { name: submitter.name, value: submitter.value } : null,
        body: params.toString(),
      }));
    }, true);

    const hookPostBack = () => {
      if (typeof window.__doPostBack !== "function" || window.__doPostBack.__nicHooked) return;
      const original = window.__doPostBack;
      window.__doPostBack = function hookedPostBack(target, argument) {
        console.log("[__doPostBack]", JSON.stringify({ target, argument }));
        return original.apply(this, arguments);
      };
      window.__doPostBack.__nicHooked = true;
    };
    hookPostBack();
    setInterval(hookPostBack, 250);
  });

  const pageUrl = absoluteUrl(args.baseUrl, args.pagePath);
  await page.goto(pageUrl, { waitUntil: "domcontentloaded" });
  console.log("Form:", JSON.stringify(await dumpForm(page), null, 2));
  console.log("Cookies:", JSON.stringify(await context.cookies(), null, 2));

  await page.locator("#FromPincode, [name='PincodeDistance.FromPincode']").fill(args.from);
  await page.locator("#ToPincode, [name='PincodeDistance.ToPincode']").fill(args.to);

  const captcha = page.locator("#captcha_image");
  if (await captcha.count()) {
    await captcha.screenshot({ path: "captcha-playwright.png" });
    console.log("Captcha saved to captcha-playwright.png");
  }

  let captchaCode = args.captcha;
  if (!captchaCode) {
    const rl = readline.createInterface({ input, output });
    captchaCode = (await rl.question("Enter captcha code: ")).trim();
    rl.close();
  }
  await page.locator("#txtCaptchaCode, [name='CaptchaCode']").fill(captchaCode);

  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }).catch(() => null),
    page.locator("#FormPincodeSearch button[type='submit'], #FormPincodeSearch input[type='submit']").click(),
  ]);

  const html = await page.content();
  await fs.writeFile("playwright-last-response.html", html);
  await fs.writeFile("playwright-post-log.json", JSON.stringify(postLog, null, 2));

  console.log("Result:", JSON.stringify(await parseDistance(page), null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
