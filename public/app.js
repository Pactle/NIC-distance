const form = document.querySelector("#distanceForm");
const fromPin = document.querySelector("#fromPin");
const toPin = document.querySelector("#toPin");
const captchaCode = document.querySelector("#captchaCode");
const freightRate = document.querySelector("#freightRate");
const captchaImage = document.querySelector("#captchaImage");
const reloadCaptcha = document.querySelector("#reloadCaptcha");
const goButton = document.querySelector("#goButton");
const resetButton = document.querySelector("#resetButton");
const statusEl = document.querySelector("#status");
const debugOutput = document.querySelector("#debugOutput");
const resultWrap = document.querySelector("#resultWrap");
const resultFrom = document.querySelector("#resultFrom");
const resultTo = document.querySelector("#resultTo");
const resultDistance = document.querySelector("#resultDistance");
const tableFrom = document.querySelector("#tableFrom");
const tableTo = document.querySelector("#tableTo");
const tableDistance = document.querySelector("#tableDistance");
const tableFreight = document.querySelector("#tableFreight");
const freightTotalWrap = document.querySelector("#freightTotalWrap");
const freightTotal = document.querySelector("#freightTotal");
const sessionState = document.querySelector("#sessionState");

let currentSessionId = null;
let latestDistance = null;

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.classList.toggle("error", isError);
}

function setBusy(isBusy) {
  goButton.disabled = isBusy;
  reloadCaptcha.disabled = isBusy;
}

function showDebug(data) {
  debugOutput.textContent = JSON.stringify(data, null, 2);
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);
}

function updateFreightTotal() {
  const rate = Number(freightRate.value);
  if (!latestDistance || !Number.isFinite(rate) || rate <= 0) {
    freightTotalWrap.classList.add("hidden");
    tableFreight.textContent = freightRate.value ? "Enter valid rate" : "-";
    return;
  }

  const total = latestDistance * rate;
  const formatted = formatCurrency(total);
  freightTotal.textContent = formatted;
  tableFreight.textContent = formatted;
  freightTotalWrap.classList.remove("hidden");
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function clearRequestFields() {
  fromPin.value = "";
  toPin.value = "";
  freightRate.value = "";
  captchaCode.value = "";
}

async function loadCaptcha({ keepResult = false, readyMessage = "Enter the captcha shown from NIC, then press Go." } = {}) {
  setBusy(true);
  setStatus("Loading NIC captcha...");
  sessionState.textContent = "Preparing";
  if (!keepResult) {
    resultWrap.classList.add("hidden");
    latestDistance = null;
    freightTotalWrap.classList.add("hidden");
  }
  captchaCode.value = "";

  try {
    const session = await requestJson("/api/session", {
      method: "POST",
      body: JSON.stringify({}),
    });
    currentSessionId = session.sessionId;
    captchaImage.src = `${session.captchaUrl}?t=${Date.now()}`;
    showDebug({
      sessionId: session.sessionId,
      pageUrl: session.pageUrl,
      action: session.action,
      hidden: session.hidden,
      cookies: Object.keys(session.cookies || {}),
    });
    sessionState.textContent = "Ready";
    setStatus(readyMessage);
  } catch (error) {
    sessionState.textContent = "Error";
    setStatus(error.message, true);
    showDebug({ error: error.message });
  } finally {
    setBusy(false);
  }
}

async function submitDistance(event) {
  event.preventDefault();
  if (!currentSessionId) {
    setStatus("Refresh captcha first.", true);
    return;
  }

  setBusy(true);
  setStatus("Submitting to NIC...");
  sessionState.textContent = "Submitting";
  resultWrap.classList.add("hidden");

  try {
    const data = await requestJson("/api/distance", {
      method: "POST",
      body: JSON.stringify({
        sessionId: currentSessionId,
        from: fromPin.value.trim(),
        to: toPin.value.trim(),
        captcha: captchaCode.value.trim().toUpperCase(),
      }),
    });

    showDebug(data);
    if (data.result && data.result.distance != null) {
      latestDistance = Number(data.result.distance);
      resultFrom.textContent = data.result.from;
      resultTo.textContent = data.result.to;
      resultDistance.textContent = data.result.distance;
      tableFrom.textContent = data.result.from;
      tableTo.textContent = data.result.to;
      tableDistance.textContent = data.result.distance;
      updateFreightTotal();
      resultWrap.classList.remove("hidden");
      sessionState.textContent = "Complete";
      clearRequestFields();
      await loadCaptcha({
        keepResult: true,
        readyMessage: "Distance received. Fresh captcha ready for the next request.",
      });
    } else {
      sessionState.textContent = "Retry";
      const message = data.result?.errorText || "NIC did not return a distance.";
      clearRequestFields();
      setStatus(`${message} Loading a fresh captcha...`, true);
      await loadCaptcha({
        readyMessage: `${message} Fresh captcha ready; try again.`,
      });
    }
  } catch (error) {
    sessionState.textContent = "Error";
    clearRequestFields();
    setStatus(`${error.message} Loading a fresh captcha...`, true);
    showDebug({ error: error.message });
    await loadCaptcha({
      readyMessage: `Previous request failed: ${error.message}. Fresh captcha ready; try again.`,
    });
  } finally {
    setBusy(false);
  }
}

form.addEventListener("submit", submitDistance);
captchaCode.addEventListener("input", () => {
  captchaCode.value = captchaCode.value.replace(/[^a-z0-9]/gi, "").toUpperCase();
});
freightRate.addEventListener("input", updateFreightTotal);
reloadCaptcha.addEventListener("click", loadCaptcha);
resetButton.addEventListener("click", () => {
  clearRequestFields();
  latestDistance = null;
  freightTotalWrap.classList.add("hidden");
  resultWrap.classList.add("hidden");
  loadCaptcha();
});

loadCaptcha();
