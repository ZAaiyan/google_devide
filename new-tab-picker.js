const COLOR_MAP = {
  blue: "#2563eb",
  green: "#16a34a",
  yellow: "#ca8a04",
  pink: "#db2777",
  purple: "#7c3aed",
  cyan: "#0891b2",
  orange: "#ea580c",
  red: "#dc2626",
  grey: "#6b7280"
};

const params = new URLSearchParams(window.location.search);
const targetTabId = Number(params.get("tabId"));

const tabInfo = document.getElementById("tabInfo");
const categoryChoices = document.getElementById("categoryChoices");
const keepUnclassifiedButton = document.getElementById("keepUnclassifiedButton");
const message = document.getElementById("message");
const categoryChoiceTemplate = document.getElementById("categoryChoiceTemplate");

document.addEventListener("DOMContentLoaded", init);
keepUnclassifiedButton.addEventListener("click", onKeepUnclassified);

async function init() {
  if (!Number.isInteger(targetTabId)) {
    showMessage("缺少目标标签页", true);
    keepUnclassifiedButton.disabled = true;
    return;
  }

  try {
    const response = await sendMessage("get-new-tab-picker-state", { tabId: targetTabId });
    render(response);
  } catch (error) {
    showMessage(error.message, true);
    keepUnclassifiedButton.disabled = true;
  }
}

function render(data) {
  tabInfo.textContent = data.tab?.title || "新标签页";

  if (!data.categories?.length) {
    categoryChoices.className = "choice-list empty-state";
    categoryChoices.textContent = "暂无可选分类，请先在主界面创建分类。";
    return;
  }

  categoryChoices.className = "choice-list";
  categoryChoices.replaceChildren();

  for (const category of data.categories) {
    const node = categoryChoiceTemplate.content.firstElementChild.cloneNode(true);
    node.querySelector(".choice-chip__color").style.background = COLOR_MAP[category.color] || "#2563eb";
    node.querySelector(".choice-chip__label").textContent = category.name;
    node.addEventListener("click", () => onPickCategory(category.id, category.name));
    categoryChoices.appendChild(node);
  }
}

async function onPickCategory(categoryId, categoryName) {
  try {
    await sendMessage("assign-tab", {
      tabId: targetTabId,
      categoryId
    });
    showMessage(`已归类到：${categoryName}`);
    await closeCurrentWindowSoon();
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function onKeepUnclassified() {
  try {
    await sendMessage("assign-tab", {
      tabId: targetTabId,
      categoryId: null
    });
    showMessage("已保持未分类");
    await closeCurrentWindowSoon();
  } catch (error) {
    showMessage(error.message, true);
  }
}

function showMessage(text, isError = false) {
  message.textContent = text;
  message.style.color = isError ? "#b91c1c" : "#2563eb";
}

function sendMessage(type, payload = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, payload }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      if (!response?.ok) {
        reject(new Error(response?.error || "操作失败"));
        return;
      }

      resolve(response);
    });
  });
}

async function closeCurrentWindowSoon() {
  keepUnclassifiedButton.disabled = true;
  await new Promise((resolve) => window.setTimeout(resolve, 250));
  const currentWindow = await chrome.windows.getCurrent();
  await chrome.windows.remove(currentWindow.id);
}
