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

const COLOR_LABELS = {
  blue: "蓝色",
  green: "绿色",
  yellow: "黄色",
  pink: "粉色",
  purple: "紫色",
  cyan: "青色",
  orange: "橙色",
  red: "红色",
  grey: "灰色"
};

const state = {
  categories: [],
  assignments: {},
  tabs: [],
  autoSyncGroups: true
};

const dragState = {
  kind: null,
  tabIds: [],
  categoryId: null
};

const selectedTabIds = new Set();

const categoryForm = document.getElementById("categoryForm");
const categoryInput = document.getElementById("categoryInput");
const categoryColorInput = document.getElementById("categoryColorInput");
const autoSyncToggle = document.getElementById("autoSyncToggle");
const categoryList = document.getElementById("categoryList");
const categoryCount = document.getElementById("categoryCount");
const uncategorizedDropZone = document.getElementById("uncategorizedDropZone");
const boardView = document.getElementById("boardView");
const tabList = document.getElementById("tabList");
const tabCount = document.getElementById("tabCount");
const selectedCount = document.getElementById("selectedCount");
const toggleSelectAllButton = document.getElementById("toggleSelectAllButton");
const invertSelectionButton = document.getElementById("invertSelectionButton");
const clearSelectionButton = document.getElementById("clearSelectionButton");
const message = document.getElementById("message");
const groupTabsButton = document.getElementById("groupTabsButton");
const collapseGroupsButton = document.getElementById("collapseGroupsButton");
const categoryTemplate = document.getElementById("categoryTemplate");
const boardColumnTemplate = document.getElementById("boardColumnTemplate");
const boardTabTemplate = document.getElementById("boardTabTemplate");
const tabTemplate = document.getElementById("tabTemplate");

document.addEventListener("DOMContentLoaded", init);
categoryForm.addEventListener("submit", onCreateCategory);
groupTabsButton.addEventListener("click", onGroupTabs);
collapseGroupsButton.addEventListener("click", onCollapseOtherGroups);
toggleSelectAllButton.addEventListener("click", onToggleSelectAll);
invertSelectionButton.addEventListener("click", onInvertSelection);
clearSelectionButton.addEventListener("click", clearSelectedTabs);
autoSyncToggle.addEventListener("change", onToggleAutoSync);
uncategorizedDropZone.addEventListener("dragover", onUncategorizedDragOver);
uncategorizedDropZone.addEventListener("dragleave", onUncategorizedDragLeave);
uncategorizedDropZone.addEventListener("drop", onUncategorizedDrop);

async function init() {
  populateColorOptions(categoryColorInput, "blue");
  await refreshState();
}

async function refreshState() {
  try {
    const response = await sendMessage("get-state");
    updateState(response);
    render();
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function onCreateCategory(event) {
  event.preventDefault();
  const name = categoryInput.value.trim();
  const color = categoryColorInput.value;

  if (!name) {
    showMessage("请输入分类名称", true);
    return;
  }

  try {
    const response = await sendMessage("create-category", { name, color });
    updateState(response);
    render();
    categoryInput.value = "";
    categoryColorInput.value = getNextSuggestedColor();
    showMessage(`已创建分类：${name}`);
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function onDeleteCategory(categoryId) {
  try {
    const response = await sendMessage("delete-category", { categoryId });
    updateState(response);
    render();
    showMessage("分类已删除");
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function onRenameCategory(categoryId, currentName) {
  const name = window.prompt("请输入新的分类名称", currentName);
  if (name === null) {
    return;
  }

  try {
    const response = await sendMessage("rename-category", { categoryId, name });
    updateState(response);
    render();
    showMessage("分类名称已更新");
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function onUpdateCategoryColor(categoryId, color) {
  try {
    const response = await sendMessage("update-category-color", { categoryId, color });
    updateState(response);
    render();
    showMessage("分类颜色已更新，并同步到标签组");
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function onAssignTab(tabId, categoryId) {
  await onAssignTabs([tabId], categoryId);
}

async function onAssignTabs(tabIds, categoryId, options = {}) {
  const uniqueTabIds = [...new Set(tabIds.filter((tabId) => Number.isInteger(tabId)))];
  if (!uniqueTabIds.length) {
    showMessage("没有可处理的标签页", true);
    return;
  }

  try {
    const response = await sendMessage("assign-tabs", {
      tabIds: uniqueTabIds,
      categoryId: categoryId || null
    });
    updateState(response);

    if (options.clearSelection) {
      for (const tabId of uniqueTabIds) {
        selectedTabIds.delete(String(tabId));
      }
    }

    render();
    if (uniqueTabIds.length > 1) {
      showMessage(categoryId ? `已将 ${uniqueTabIds.length} 个标签页加入分类` : `已取消 ${uniqueTabIds.length} 个标签页的分类`);
    } else {
      showMessage(categoryId ? "标签页已加入分类" : "已取消标签页分类");
    }
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function onReorderCategories(categoryIds) {
  try {
    const response = await sendMessage("reorder-categories", { categoryIds });
    updateState(response);
    render();
    showMessage("分类顺序已更新");
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function onGroupTabs() {
  try {
    const response = await sendMessage("group-tabs");
    updateState(response);
    render();
    showMessage("已按分类生成标签组");
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function onCollapseOtherGroups() {
  try {
    const response = await sendMessage("collapse-other-groups");
    updateState(response);
    render();
    showMessage("已折叠其他标签组");
  } catch (error) {
    showMessage(error.message, true);
  }
}

async function onToggleAutoSync(event) {
  const enabled = event.target.checked;

  try {
    const response = await sendMessage("set-auto-sync-groups", { enabled });
    updateState(response);
    render();
    showMessage(enabled ? "已开启自动同步标签组" : "已关闭自动同步标签组");
  } catch (error) {
    autoSyncToggle.checked = state.autoSyncGroups;
    showMessage(error.message, true);
  }
}

function render() {
  renderToolbar();
  renderCategories();
  renderBoard();
  renderTabs();
}

function renderToolbar() {
  const allSelected = state.tabs.length > 0 && selectedTabIds.size === state.tabs.length;
  selectedCount.textContent = `已选 ${selectedTabIds.size}`;
  toggleSelectAllButton.textContent = allSelected ? "取消全选" : "全选";
  toggleSelectAllButton.disabled = state.tabs.length === 0;
  invertSelectionButton.disabled = state.tabs.length === 0;
  clearSelectionButton.disabled = selectedTabIds.size === 0;
  autoSyncToggle.checked = state.autoSyncGroups;
}

function renderCategories() {
  categoryCount.textContent = String(state.categories.length);

  if (!state.categories.length) {
    categoryList.className = "category-list empty-state";
    categoryList.textContent = "暂无分类，先创建一个分类再为标签页分配。";
    return;
  }

  categoryList.className = "category-list";
  categoryList.replaceChildren();

  for (const category of state.categories) {
    const node = categoryTemplate.content.firstElementChild.cloneNode(true);
    const colorSelect = node.querySelector(".category-color-select");
    node.dataset.categoryId = category.id;
    node.draggable = true;
    node.querySelector(".category-color").style.background = COLOR_MAP[category.color] || "#2563eb";
    node.querySelector(".category-name").textContent = category.name;
    node.querySelector(".category-meta").textContent = `${countAssignedTabs(category.id)} 个标签页 · ${countGroupedTabs(category.id)} 已进组`;
    populateColorOptions(colorSelect, category.color);
    node.addEventListener("dragover", (event) => onCategoryDragOver(event, category.id));
    node.addEventListener("dragleave", onCategoryDragLeave);
    node.addEventListener("drop", (event) => onCategoryDrop(event, category.id));
    node.addEventListener("dragstart", (event) => onCategoryDragStart(event, category.id));
    node.addEventListener("dragend", onCategoryDragEnd);
    colorSelect.addEventListener("change", (event) => onUpdateCategoryColor(category.id, event.target.value));
    node
      .querySelector(".rename-button")
      .addEventListener("click", () => onRenameCategory(category.id, category.name));
    node.querySelector(".delete-button").addEventListener("click", () => onDeleteCategory(category.id));
    categoryList.appendChild(node);
  }
}

function renderTabs() {
  tabCount.textContent = String(state.tabs.length);

  if (!state.tabs.length) {
    tabList.className = "tab-list empty-state";
    tabList.textContent = "当前窗口没有可分类的标签页。";
    return;
  }

  tabList.className = "tab-list";
  tabList.replaceChildren();

  for (const tab of state.tabs) {
    const node = tabTemplate.content.firstElementChild.cloneNode(true);
    const checkbox = node.querySelector(".tab-checkbox");
    const icon = node.querySelector(".tab-icon");
    const title = node.querySelector(".tab-title");
    const url = node.querySelector(".tab-url");
    const select = node.querySelector(".tab-category-select");
    const assignedCategoryId = state.assignments[String(tab.id)] || "";

    icon.src = tab.favIconUrl || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 18 18'%3E%3Crect width='18' height='18' rx='4' fill='%23dbeafe'/%3E%3Cpath d='M5 5h8v8H5z' fill='%232563eb'/%3E%3C/svg%3E";
    title.textContent = tab.title;
    url.textContent = simplifyUrl(tab.url);
    node.draggable = true;
    node.dataset.tabId = String(tab.id);
    node.addEventListener("dragstart", (event) => onTabDragStart(event, tab.id));
    node.addEventListener("dragend", onTabDragEnd);
    checkbox.checked = selectedTabIds.has(String(tab.id));
    checkbox.addEventListener("change", (event) => onToggleTabSelection(tab.id, event.target.checked));

    select.appendChild(new Option("未分类", ""));
    for (const category of state.categories) {
      select.appendChild(new Option(category.name, category.id));
    }

    select.value = assignedCategoryId;
    select.addEventListener("change", (event) => onAssignTab(tab.id, event.target.value));
    if (assignedCategoryId) {
      node.classList.add("tab-row--assigned");
    }
    if (selectedTabIds.has(String(tab.id))) {
      node.classList.add("tab-row--selected");
    }

    tabList.appendChild(node);
  }
}

function renderBoard() {
  if (!state.categories.length && !state.tabs.length) {
    boardView.className = "board-view empty-state";
    boardView.textContent = "当前没有可展示的标签页。";
    return;
  }

  boardView.className = "board-view";
  boardView.replaceChildren();

  boardView.appendChild(createBoardColumn({
    title: "未分类",
    color: null,
    categoryId: null,
    tabs: state.tabs.filter((tab) => !state.assignments[String(tab.id)])
  }));

  for (const category of state.categories) {
    boardView.appendChild(createBoardColumn({
      title: category.name,
      color: category.color,
      categoryId: category.id,
      tabs: state.tabs.filter((tab) => state.assignments[String(tab.id)] === category.id)
    }));
  }
}

function createBoardColumn({ title, color, categoryId, tabs }) {
  const node = boardColumnTemplate.content.firstElementChild.cloneNode(true);
  const colorNode = node.querySelector(".board-column__color");
  const countNode = node.querySelector(".board-column__count");
  const listNode = node.querySelector(".board-column__list");

  node.dataset.categoryId = categoryId || "";
  node.querySelector(".board-column__title").textContent = title;
  colorNode.style.background = color ? COLOR_MAP[color] || "#2563eb" : "#94a3b8";
  countNode.textContent = String(tabs.length);

  if (categoryId) {
    node.addEventListener("dragover", (event) => onCategoryDragOver(event, categoryId));
    node.addEventListener("dragleave", onBoardColumnDragLeave);
    node.addEventListener("drop", (event) => onCategoryDrop(event, categoryId));
  } else {
    node.addEventListener("dragover", onUncategorizedDragOver);
    node.addEventListener("dragleave", onBoardColumnDragLeave);
    node.addEventListener("drop", onUncategorizedDrop);
  }

  if (!tabs.length) {
    const emptyNode = document.createElement("p");
    emptyNode.className = "empty-state";
    emptyNode.textContent = categoryId ? "拖到这里归入该分类" : "拖到这里取消分类";
    listNode.appendChild(emptyNode);
    return node;
  }

  for (const tab of tabs) {
    listNode.appendChild(createBoardTabCard(tab));
  }

  return node;
}

function createBoardTabCard(tab) {
  const node = boardTabTemplate.content.firstElementChild.cloneNode(true);
  const icon = node.querySelector(".board-tab-card__icon");
  const title = node.querySelector(".board-tab-card__title");
  const url = node.querySelector(".board-tab-card__url");

  icon.src = tab.favIconUrl || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 18 18'%3E%3Crect width='18' height='18' rx='4' fill='%23dbeafe'/%3E%3Cpath d='M5 5h8v8H5z' fill='%232563eb'/%3E%3C/svg%3E";
  title.textContent = tab.title;
  url.textContent = simplifyUrl(tab.url);
  node.draggable = true;
  node.dataset.tabId = String(tab.id);
  node.addEventListener("dragstart", (event) => onTabDragStart(event, tab.id));
  node.addEventListener("dragend", onTabDragEnd);

  return node;
}

function countAssignedTabs(categoryId) {
  return state.tabs.filter((tab) => state.assignments[String(tab.id)] === categoryId).length;
}

function countGroupedTabs(categoryId) {
  return state.tabs.filter(
    (tab) => state.assignments[String(tab.id)] === categoryId && typeof tab.groupId === "number" && tab.groupId >= 0
  ).length;
}

function updateState(nextState) {
  state.categories = nextState.categories || [];
  state.assignments = nextState.assignments || {};
  state.tabs = nextState.tabs || [];
  state.autoSyncGroups = nextState.autoSyncGroups !== false;
  const liveTabIds = new Set(state.tabs.map((tab) => String(tab.id)));
  for (const tabId of [...selectedTabIds]) {
    if (!liveTabIds.has(tabId)) {
      selectedTabIds.delete(tabId);
    }
  }
  clearDropHighlights();
  clearDraggingStyles();
  dragState.kind = null;
  dragState.tabIds = [];
  dragState.categoryId = null;
  categoryColorInput.value = getNextSuggestedColor();
}

function showMessage(text, isError = false) {
  message.textContent = text;
  message.style.color = isError ? "#b91c1c" : "#2563eb";
}

function simplifyUrl(rawUrl) {
  if (!rawUrl) {
    return "无网址信息";
  }

  try {
    const url = new URL(rawUrl);
    return `${url.hostname}${url.pathname === "/" ? "" : url.pathname}`;
  } catch (_error) {
    return rawUrl;
  }
}

function populateColorOptions(select, selectedColor) {
  select.replaceChildren();

  for (const color of Object.keys(COLOR_LABELS)) {
    select.appendChild(new Option(COLOR_LABELS[color], color));
  }

  select.value = selectedColor && COLOR_LABELS[selectedColor] ? selectedColor : "blue";
}

function getNextSuggestedColor() {
  const usedColors = new Set(state.categories.map((category) => category.color));
  const availableColor = Object.keys(COLOR_LABELS).find((color) => !usedColors.has(color));
  return availableColor || "blue";
}

function onToggleTabSelection(tabId, checked) {
  const key = String(tabId);
  if (checked) {
    selectedTabIds.add(key);
  } else {
    selectedTabIds.delete(key);
  }

  renderToolbar();
  syncTabSelectionStyles();
}

function clearSelectedTabs() {
  selectedTabIds.clear();
  renderToolbar();
  syncTabSelectionStyles();
  showMessage("已清空已选标签页");
}

function onToggleSelectAll() {
  if (!state.tabs.length) {
    return;
  }

  const allSelected = selectedTabIds.size === state.tabs.length;
  if (allSelected) {
    selectedTabIds.clear();
    showMessage("已取消全选");
  } else {
    for (const tab of state.tabs) {
      selectedTabIds.add(String(tab.id));
    }
    showMessage(`已全选 ${state.tabs.length} 个标签页`);
  }

  renderToolbar();
  syncTabSelectionStyles();
}

function onInvertSelection() {
  if (!state.tabs.length) {
    return;
  }

  const nextSelectedIds = new Set();
  for (const tab of state.tabs) {
    const tabId = String(tab.id);
    if (!selectedTabIds.has(tabId)) {
      nextSelectedIds.add(tabId);
    }
  }

  selectedTabIds.clear();
  for (const tabId of nextSelectedIds) {
    selectedTabIds.add(tabId);
  }

  renderToolbar();
  syncTabSelectionStyles();
  showMessage(`已反选，当前选中 ${selectedTabIds.size} 个标签页`);
}

function onTabDragStart(event, tabId) {
  const draggedTabIds = getDraggedTabIds(tabId);
  dragState.kind = "tabs";
  dragState.tabIds = draggedTabIds;
  dragState.categoryId = null;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData(
    "text/plain",
    JSON.stringify({
      kind: "tabs",
      tabIds: draggedTabIds
    })
  );
  markDraggingTabs(draggedTabIds);
  showMessage(
    draggedTabIds.length > 1
      ? `正在拖拽 ${draggedTabIds.length} 个标签页，可放到分类卡片或未分类区域`
      : "将标签页拖到上方分类卡片或未分类区域即可完成分配"
  );
}

function onTabDragEnd() {
  clearDropHighlights();
  clearDraggingStyles();
  dragState.kind = null;
  dragState.tabIds = [];
}

function onCategoryDragOver(event, categoryId) {
  if (!categoryId || !dragState.kind) {
    return;
  }

  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  clearDropHighlights();
  const isBoardColumn = event.currentTarget.classList.contains("board-column");

  if (dragState.kind === "tabs") {
    event.currentTarget.classList.add(isBoardColumn ? "board-column--drop-target" : "category-card--drop-target");
    return;
  }

  if (!isBoardColumn && dragState.kind === "category" && dragState.categoryId !== categoryId) {
    event.currentTarget.classList.add("category-card--sorting");
  }
}

function onCategoryDragLeave(event) {
  event.currentTarget.classList.remove("category-card--drop-target");
  event.currentTarget.classList.remove("category-card--sorting");
  event.currentTarget.classList.remove("board-column--drop-target");
}

async function onCategoryDrop(event, categoryId) {
  event.preventDefault();
  event.currentTarget.classList.remove("category-card--drop-target");
  event.currentTarget.classList.remove("category-card--sorting");
  event.currentTarget.classList.remove("board-column--drop-target");

  if (dragState.kind === "tabs") {
    const droppedTabIds = readDraggedTabIds(event);
    if (!droppedTabIds.length) {
      showMessage("未识别到拖拽的标签页", true);
      return;
    }

    await onAssignTabs(droppedTabIds, categoryId, { clearSelection: true });
    return;
  }

  if (dragState.kind === "category") {
    if (!dragState.categoryId || dragState.categoryId === categoryId) {
      return;
    }

    const orderedIds = reorderIdsBeforeTarget(
      state.categories.map((category) => category.id),
      dragState.categoryId,
      categoryId
    );
    await onReorderCategories(orderedIds);
  }
}

function clearDropHighlights() {
  for (const node of document.querySelectorAll(".category-card--drop-target, .category-card--sorting, .board-column--drop-target")) {
    node.classList.remove("category-card--drop-target", "category-card--sorting", "board-column--drop-target");
  }

  uncategorizedDropZone.classList.remove("uncategorized-dropzone--active");
}

function onUncategorizedDragOver(event) {
  if (dragState.kind !== "tabs") {
    return;
  }

  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  clearDropHighlights();
  uncategorizedDropZone.classList.add("uncategorized-dropzone--active");
  const boardColumn = event.currentTarget.closest(".board-column");
  if (boardColumn) {
    boardColumn.classList.add("board-column--drop-target");
  }
}

function onUncategorizedDragLeave(event) {
  uncategorizedDropZone.classList.remove("uncategorized-dropzone--active");
  const boardColumn = event?.currentTarget?.closest(".board-column");
  if (boardColumn) {
    boardColumn.classList.remove("board-column--drop-target");
  }
}

async function onUncategorizedDrop(event) {
  if (dragState.kind !== "tabs") {
    return;
  }

  event.preventDefault();
  uncategorizedDropZone.classList.remove("uncategorized-dropzone--active");
  const boardColumn = event.currentTarget.closest(".board-column");
  if (boardColumn) {
    boardColumn.classList.remove("board-column--drop-target");
  }
  const droppedTabIds = readDraggedTabIds(event);
  await onAssignTabs(droppedTabIds, null, { clearSelection: true });
}

function onBoardColumnDragLeave(event) {
  event.currentTarget.classList.remove("board-column--drop-target");
  onUncategorizedDragLeave(event);
}

function onCategoryDragStart(event, categoryId) {
  dragState.kind = "category";
  dragState.categoryId = categoryId;
  dragState.tabIds = [];
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData(
    "text/plain",
    JSON.stringify({
      kind: "category",
      categoryId
    })
  );
  event.currentTarget.classList.add("category-card--sorting");
  showMessage("将分类卡片拖到另一个分类上方即可调整顺序");
}

function onCategoryDragEnd(event) {
  event.currentTarget.classList.remove("category-card--sorting");
  clearDropHighlights();
  dragState.kind = null;
  dragState.categoryId = null;
}

function getDraggedTabIds(tabId) {
  const key = String(tabId);
  if (selectedTabIds.has(key)) {
    return state.tabs
      .map((tab) => String(tab.id))
      .filter((id) => selectedTabIds.has(id))
      .map((id) => Number(id));
  }

  return [tabId];
}

function readDraggedTabIds(event) {
  const payload = event.dataTransfer.getData("text/plain");
  if (payload) {
    try {
      const parsed = JSON.parse(payload);
      if (parsed.kind === "tabs" && Array.isArray(parsed.tabIds)) {
        return parsed.tabIds.filter((tabId) => Number.isInteger(tabId));
      }
    } catch (_error) {
      const singleTabId = Number(payload);
      if (Number.isInteger(singleTabId)) {
        return [singleTabId];
      }
    }
  }

  return dragState.tabIds;
}

function reorderIdsBeforeTarget(ids, sourceId, targetId) {
  const nextIds = [...ids];
  const sourceIndex = nextIds.indexOf(sourceId);
  const targetIndex = nextIds.indexOf(targetId);

  if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) {
    return nextIds;
  }

  const [movedId] = nextIds.splice(sourceIndex, 1);
  const insertIndex = nextIds.indexOf(targetId);
  nextIds.splice(insertIndex, 0, movedId);
  return nextIds;
}

function markDraggingTabs(tabIds) {
  clearDraggingStyles();
  const draggingIds = new Set(tabIds.map((tabId) => String(tabId)));
  for (const node of document.querySelectorAll(".tab-row")) {
    if (draggingIds.has(node.dataset.tabId)) {
      node.classList.add("tab-row--dragging");
    }
  }
}

function clearDraggingStyles() {
  for (const node of document.querySelectorAll(".tab-row--dragging")) {
    node.classList.remove("tab-row--dragging");
  }
}

function syncTabSelectionStyles() {
  for (const node of document.querySelectorAll(".tab-row")) {
    const isSelected = selectedTabIds.has(node.dataset.tabId);
    node.classList.toggle("tab-row--selected", isSelected);
    const checkbox = node.querySelector(".tab-checkbox");
    if (checkbox) {
      checkbox.checked = isSelected;
    }
  }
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
