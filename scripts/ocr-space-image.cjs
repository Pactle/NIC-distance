#!/usr/bin/env node

const fs = require("node:fs/promises");
const path = require("node:path");

const OCR_ENDPOINT = "https://api.ocr.space/parse/image";

function parseArgs(argv) {
  const args = {
    engine: "2",
    language: "eng",
    overlay: false,
    scale: true,
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--image") args.image = next, i += 1;
    else if (arg === "--url") args.url = next, i += 1;
    else if (arg === "--apikey") args.apikey = next, i += 1;
    else if (arg === "--engine") args.engine = next, i += 1;
    else if (arg === "--language") args.language = next, i += 1;
    else if (arg === "--overlay") args.overlay = true;
    else if (arg === "--no-scale") args.scale = false;
    else if (arg === "--help") {
      console.log(`Usage:
  OCR_SPACE_API_KEY=your_key node scripts/ocr-space-image.cjs --image ./sample.png
  OCR_SPACE_API_KEY=your_key node scripts/ocr-space-image.cjs --url https://example.com/image.png

Options:
  --image PATH       Local image path
  --url URL          Public image URL
  --apikey KEY       API key, preferably use OCR_SPACE_API_KEY instead
  --engine 1|2|3     OCR.space engine, default: 2
  --language eng     OCR language, default: eng
  --overlay          Include word overlay data
  --no-scale         Disable OCR.space image scaling`);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  args.apikey ||= process.env.OCR_SPACE_API_KEY;
  if (!args.apikey) throw new Error("Missing API key. Set OCR_SPACE_API_KEY or pass --apikey.");
  if (!args.image && !args.url) throw new Error("Pass either --image PATH or --url URL.");
  if (args.image && args.url) throw new Error("Pass only one of --image or --url.");

  return args;
}

function mimeFromPath(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".tif" || ext === ".tiff") return "image/tiff";
  if (ext === ".pdf") return "application/pdf";
  return "image/png";
}

async function runOcr(args) {
  const form = new FormData();
  form.set("apikey", args.apikey);
  form.set("OCREngine", args.engine);
  form.set("language", args.language);
  form.set("isOverlayRequired", String(args.overlay));
  form.set("scale", String(args.scale));

  if (args.url) {
    form.set("url", args.url);
  } else {
    const bytes = await fs.readFile(args.image);
    const blob = new Blob([bytes], { type: mimeFromPath(args.image) });
    form.set("file", blob, path.basename(args.image));
  }

  const response = await fetch(OCR_ENDPOINT, {
    method: "POST",
    body: form,
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(`OCR.space HTTP ${response.status}: ${JSON.stringify(data)}`);
  }
  if (data.IsErroredOnProcessing) {
    throw new Error(`OCR.space error: ${JSON.stringify(data.ErrorMessage || data.ErrorDetails)}`);
  }

  const parsedText = (data.ParsedResults || [])
    .map((result) => result.ParsedText || "")
    .join("\n")
    .trim();

  return {
    parsedText,
    raw: data,
  };
}

async function main() {
  const args = parseArgs(process.argv);
  const result = await runOcr(args);
  console.log(JSON.stringify({
    parsedText: result.parsedText,
  }, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
