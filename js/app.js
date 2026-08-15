const SHEET_ID = "1iOvdDFGum8JFcbhtX_RuGUcOoyjVCrK984cDmCbd8ic";
const SHEET_GID = "0";
const REFRESH_MS = 20000;

const searchInput = document.getElementById("search-input");
const tbody = document.getElementById("prompt-tbody");
const emptyState = document.getElementById("empty-state");
const resultCount = document.getElementById("result-count");

let prompts = [];
const expandedIds = new Set();
let refreshTimer = null;

function normalize(value) {
  return value.trim().toLowerCase();
}

function needsClamp(text) {
  return text.length > 90;
}

function filterPrompts(query) {
  const q = normalize(query);
  if (!q) return prompts;
  return prompts.filter((item) => {
    return normalize(item.name).includes(q) || normalize(item.prompt).includes(q);
  });
}

function render(list) {
  tbody.innerHTML = "";
  resultCount.textContent = `${list.length}개`;

  if (list.length === 0) {
    emptyState.hidden = false;
    emptyState.textContent = "검색 결과가 없습니다.";
    return;
  }

  emptyState.hidden = true;

  const fragment = document.createDocumentFragment();

  list.forEach((item) => {
    const tr = document.createElement("tr");
    tr.className = "prompt-row";
    tr.dataset.id = String(item.id);
    if (expandedIds.has(item.id)) tr.classList.add("is-expanded");

    const nameTd = document.createElement("td");
    nameTd.textContent = item.name;

    const promptTd = document.createElement("td");
    const body = document.createElement("p");
    body.className = "prompt-body";
    body.textContent = item.prompt;
    promptTd.appendChild(body);

    if (needsClamp(item.prompt)) {
      const expandBtn = document.createElement("button");
      expandBtn.type = "button";
      expandBtn.className = "expand-btn";
      expandBtn.textContent = expandedIds.has(item.id) ? "접기" : "펼치기";
      expandBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        toggleExpand(item.id, tr, expandBtn);
      });
      promptTd.appendChild(expandBtn);
    }

    const copyTd = document.createElement("td");
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "copy-btn";
    copyBtn.textContent = "복사";
    copyBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      copyPrompt(item.prompt, copyBtn);
    });
    copyTd.appendChild(copyBtn);

    tr.append(nameTd, promptTd, copyTd);

    if (needsClamp(item.prompt)) {
      tr.addEventListener("click", (event) => {
        if (event.target.closest("button")) return;
        const btn = tr.querySelector(".expand-btn");
        toggleExpand(item.id, tr, btn);
      });
    }

    fragment.appendChild(tr);
  });

  tbody.appendChild(fragment);
}

function toggleExpand(id, row, button) {
  const isOpen = expandedIds.has(id);
  if (isOpen) {
    expandedIds.delete(id);
    row.classList.remove("is-expanded");
    if (button) button.textContent = "펼치기";
  } else {
    expandedIds.add(id);
    row.classList.add("is-expanded");
    if (button) button.textContent = "접기";
  }
}

async function copyPrompt(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }

  const previous = button.textContent;
  button.textContent = "복사됨";
  button.classList.add("is-copied");
  window.setTimeout(() => {
    button.textContent = previous;
    button.classList.remove("is-copied");
  }, 1400);
}

function onSearch() {
  render(filterPrompts(searchInput.value));
}

function cellValue(cell) {
  if (!cell) return "";
  if (cell.v == null) return "";
  return String(cell.v).trim();
}

function isHeaderRow(name, prompt) {
  const combined = `${name} ${prompt}`.replace(/\s+/g, "");
  return combined.includes("프롬프트이름") || combined.toLowerCase().includes("prompt");
}

function parseSheetRows(response) {
  const rows = response?.table?.rows;
  if (!Array.isArray(rows)) throw new Error("invalid sheet response");

  const items = [];
  rows.forEach((row, index) => {
    const cells = row.c || [];
    const name = cellValue(cells[0]);
    const prompt = cellValue(cells[1]);
    if (!name && !prompt) return;
    if (index === 0 && isHeaderRow(name, prompt)) return;
    items.push({ id: index, name, prompt });
  });

  return items;
}

function loadSheet() {
  return new Promise((resolve, reject) => {
    const callbackName = `__onSheetData_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    const script = document.createElement("script");
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      delete window[callbackName];
      script.remove();
    };

    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const timer = window.setTimeout(() => fail(new Error("sheet timeout")), 8000);

    window[callbackName] = (response) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (response?.status && response.status !== "ok") {
        reject(new Error(response.status));
        return;
      }
      resolve(parseSheetRows(response));
    };

    script.onerror = () => fail(new Error("sheet script error"));
    const tqx = encodeURIComponent(`out:json;responseHandler:${callbackName}`);
    script.src = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=${tqx}&gid=${SHEET_GID}&_t=${Date.now()}`;
    document.head.appendChild(script);
  });
}

async function loadLocalFallback() {
  const response = await fetch("data/prompts.json", { cache: "no-store" });
  if (!response.ok) throw new Error("failed to load prompts");
  return response.json();
}

function samePrompts(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function refreshPrompts({ silent = false } = {}) {
  try {
    const next = await loadSheet();
    if (samePrompts(prompts, next)) return;
    prompts = next;
    render(filterPrompts(searchInput.value));
  } catch (error) {
    if (silent && prompts.length) {
      console.warn(error);
      return;
    }
    try {
      prompts = await loadLocalFallback();
      render(filterPrompts(searchInput.value));
    } catch (fallbackError) {
      emptyState.hidden = false;
      emptyState.textContent = "프롬프트 데이터를 불러오지 못했습니다.";
      resultCount.textContent = "0개";
      console.error(fallbackError);
    }
  }
}

function startAutoRefresh() {
  if (refreshTimer) window.clearInterval(refreshTimer);
  refreshTimer = window.setInterval(() => {
    if (document.visibilityState === "hidden") return;
    refreshPrompts({ silent: true });
  }, REFRESH_MS);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      refreshPrompts({ silent: true });
    }
  });
}

async function init() {
  searchInput.addEventListener("input", onSearch);
  await refreshPrompts();
  startAutoRefresh();
}

init();
