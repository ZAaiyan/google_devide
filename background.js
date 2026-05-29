const STORAGE_KEY = "tab_classifier_state";
const GROUP_COLORS = ["blue", "green", "yellow", "pink", "purple", "cyan", "orange", "red", "grey"];
const NEW_TAB_URL_PREFIXES = ["chrome://newtab", "edge://newtab", "about:newtab"];
const WEB_URL_PREFIXES = ["http://", "https://"];
const pickerPromptedTabIds = new Set();

chrome.runtime.onInstalled.addListener(async () => {
  const state = await getState();
  await saveState({
    categories: state.categories || [],
    assignments: state.assignments || {},
    colorIndex: state.colorIndex || 0,
    autoSyncGroups: state.autoSyncGroups !== false
  });
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  pickerPromptedTabIds.delete(tabId);
  const state = await getState();
  if (!state.assignments[String(tabId)]) {
    return;
  }

  delete state.assignments[String(tabId)];
  await saveState(state);
});

chrome.tabs.onCreated.addListener((tab) => {
  maybeOpenCategoryPickerForTab(tab).catch((error) => {
    console.error("打开新标签分类选择窗失败", error);
  });
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (!changeInfo.url && !changeInfo.status) {
    return;
  }

  maybeOpenCategoryPickerForTab(tab).catch((error) => {
    console.error("更新标签页后打开分类选择窗失败", error);
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));

  return true;
});

async function handleMessage(message) {
  switch (message.type) {
    case "get-state":
      return getPopupState();
    case "get-new-tab-picker-state":
      return getNewTabPickerState(message.payload?.tabId);
    case "create-category":
      return createCategory(message.payload?.name, message.payload?.color);
    case "delete-category":
      return deleteCategory(message.payload?.categoryId);
    case "rename-category":
      return renameCategory(message.payload?.categoryId, message.payload?.name);
    case "update-category-color":
      return updateCategoryColor(message.payload?.categoryId, message.payload?.color);
    case "assign-tab":
      return assignTab(message.payload?.tabId, message.payload?.categoryId);
    case "assign-tabs":
      return assignTabs(message.payload?.tabIds, message.payload?.categoryId);
    case "reorder-categories":
      return reorderCategories(message.payload?.categoryIds);
    case "set-auto-sync-groups":
      return setAutoSyncGroups(message.payload?.enabled);
    case "group-tabs":
      return groupTabsByCategory();
    case "collapse-other-groups":
      return collapseOtherGroups();
    default:
      throw new Error("不支持的操作");
  }
}

async function getPopupState() {
  const [state, tabs] = await Promise.all([
    getState(),
    chrome.tabs.query({ currentWindow: true })
  ]);

  const liveTabIds = new Set(tabs.map((tab) => String(tab.id)));
  const assignments = {};

  for (const [tabId, categoryId] of Object.entries(state.assignments || {})) {
    if (liveTabIds.has(tabId)) {
      assignments[tabId] = categoryId;
    }
  }

  if (Object.keys(assignments).length !== Object.keys(state.assignments || {}).length) {
    await saveState({
      ...state,
      assignments
    });
  }

  return {
    categories: state.categories || [],
    assignments,
    autoSyncGroups: state.autoSyncGroups !== false,
    tabs: tabs.map((tab) => ({
      id: tab.id,
      title: tab.title || "未命名标签页",
      url: tab.url || "",
      favIconUrl: tab.favIconUrl || "",
      groupId: typeof tab.groupId === "number" ? tab.groupId : -1,
      active: Boolean(tab.active)
    }))
  };
}

async function getNewTabPickerState(tabId) {
  if (!Number.isInteger(tabId)) {
    throw new Error("缺少目标标签页");
  }

  const [state, tab] = await Promise.all([getState(), chrome.tabs.get(tabId)]);
  return {
    categories: state.categories || [],
    assignment: state.assignments?.[String(tabId)] || null,
    tab: {
      id: tab.id,
      title: tab.title || "新标签页",
      url: tab.url || tab.pendingUrl || "chrome://newtab/",
      windowId: tab.windowId
    }
  };
}

async function createCategory(name, color) {
  const categoryName = String(name || "").trim();
  if (!categoryName) {
    throw new Error("分类名称不能为空");
  }

  const state = await getState();
  const exists = (state.categories || []).some(
    (category) => category.name.toLowerCase() === categoryName.toLowerCase()
  );

  if (exists) {
    throw new Error("分类名称已存在");
  }

  const colorIndex = Number.isInteger(state.colorIndex) ? state.colorIndex : 0;
  const categoryColor = normalizeGroupColor(color) || GROUP_COLORS[colorIndex % GROUP_COLORS.length];
  const category = {
    id: crypto.randomUUID(),
    name: categoryName,
    color: categoryColor
  };

  await saveState({
    categories: [...(state.categories || []), category],
    assignments: state.assignments || {},
    colorIndex: colorIndex + 1,
    autoSyncGroups: state.autoSyncGroups !== false
  });

  if (state.autoSyncGroups !== false) {
    await syncGroupsForCurrentWindow();
  }

  return getPopupState();
}

async function deleteCategory(categoryId) {
  if (!categoryId) {
    throw new Error("缺少分类 ID");
  }

  const state = await getState();
  const categories = (state.categories || []).filter((category) => category.id !== categoryId);
  const assignments = {};
  const removedTabIds = [];

  for (const [tabId, assignedCategoryId] of Object.entries(state.assignments || {})) {
    if (assignedCategoryId !== categoryId) {
      assignments[tabId] = assignedCategoryId;
    } else {
      removedTabIds.push(Number(tabId));
    }
  }

  await saveState({
    ...state,
    categories,
    assignments
  });

  await ungroupTabs(removedTabIds);
  if (state.autoSyncGroups !== false) {
    await syncGroupsForCurrentWindow();
  }

  return getPopupState();
}

async function renameCategory(categoryId, name) {
  const categoryName = String(name || "").trim();
  if (!categoryId || !categoryName) {
    throw new Error("分类信息不完整");
  }

  const state = await getState();
  const duplicate = (state.categories || []).some(
    (category) =>
      category.id !== categoryId && category.name.toLowerCase() === categoryName.toLowerCase()
  );

  if (duplicate) {
    throw new Error("分类名称已存在");
  }

  const categories = (state.categories || []).map((category) =>
    category.id === categoryId ? { ...category, name: categoryName } : category
  );

  await saveState({
    ...state,
    categories
  });

  if (state.autoSyncGroups !== false) {
    await syncGroupsForCurrentWindow();
  }

  return getPopupState();
}

async function updateCategoryColor(categoryId, color) {
  const categoryColor = normalizeGroupColor(color);
  if (!categoryId || !categoryColor) {
    throw new Error("分类颜色信息不完整");
  }

  const state = await getState();
  const categories = (state.categories || []).map((category) =>
    category.id === categoryId ? { ...category, color: categoryColor } : category
  );

  await saveState({
    ...state,
    categories
  });

  if (state.autoSyncGroups !== false) {
    await syncGroupsForCurrentWindow();
  }

  return getPopupState();
}

async function assignTab(tabId, categoryId) {
  if (typeof tabId !== "number") {
    throw new Error("缺少标签页 ID");
  }

  return assignTabs([tabId], categoryId);
}

async function assignTabs(tabIds, categoryId) {
  if (!Array.isArray(tabIds) || !tabIds.length) {
    throw new Error("缺少标签页 ID");
  }

  const state = await getState();
  const assignments = { ...(state.assignments || {}) };
  const validTabIds = [...new Set(tabIds.filter((tabId) => typeof tabId === "number"))];

  if (!validTabIds.length) {
    throw new Error("缺少有效的标签页 ID");
  }

  if (!categoryId) {
    for (const tabId of validTabIds) {
      delete assignments[String(tabId)];
    }
    await ungroupTabs(validTabIds);
  } else {
    const categoryExists = (state.categories || []).some((category) => category.id === categoryId);
    if (!categoryExists) {
      throw new Error("分类不存在");
    }
    for (const tabId of validTabIds) {
      assignments[String(tabId)] = categoryId;
    }
  }

  await saveState({
    ...state,
    assignments
  });

  if (state.autoSyncGroups !== false) {
    await syncGroupsForCurrentWindow();
  }

  return getPopupState();
}

async function reorderCategories(categoryIds) {
  if (!Array.isArray(categoryIds) || !categoryIds.length) {
    throw new Error("缺少分类排序信息");
  }

  const state = await getState();
  const categories = state.categories || [];
  const categoryMap = new Map(categories.map((category) => [category.id, category]));
  const ordered = [];

  for (const categoryId of categoryIds) {
    if (categoryMap.has(categoryId)) {
      ordered.push(categoryMap.get(categoryId));
      categoryMap.delete(categoryId);
    }
  }

  const remaining = categories.filter((category) => categoryMap.has(category.id));
  await saveState({
    ...state,
    categories: [...ordered, ...remaining]
  });

  if (state.autoSyncGroups !== false) {
    await syncGroupsForCurrentWindow();
  }

  return getPopupState();
}

async function groupTabsByCategory() {
  await syncGroupsForCurrentWindow();
  return getPopupState();
}

async function setAutoSyncGroups(enabled) {
  const state = await getState();
  const nextState = {
    ...state,
    autoSyncGroups: Boolean(enabled)
  };

  await saveState(nextState);

  if (nextState.autoSyncGroups) {
    await syncGroupsForCurrentWindow();
  }

  return getPopupState();
}

async function collapseOtherGroups() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const activeTab = tabs.find((tab) => tab.active);
  const activeGroupId = typeof activeTab?.groupId === "number" ? activeTab.groupId : -1;
  const groupIds = [...new Set(tabs.map((tab) => tab.groupId).filter((groupId) => groupId >= 0))];

  await Promise.all(
    groupIds.map((groupId) =>
      chrome.tabGroups.update(groupId, {
        collapsed: groupId !== activeGroupId
      })
    )
  );

  return getPopupState();
}

async function maybeOpenCategoryPickerForTab(tab) {
  if (!tab || typeof tab.id !== "number" || pickerPromptedTabIds.has(tab.id)) {
    return;
  }

  if (!shouldPromptForTab(tab)) {
    return;
  }

  const state = await getState();
  if (!(state.categories || []).length) {
    return;
  }

  pickerPromptedTabIds.add(tab.id);
  const pickerUrl = chrome.runtime.getURL(`new-tab-picker.html?tabId=${tab.id}`);
  await chrome.windows.create({
    url: pickerUrl,
    type: "popup",
    width: 420,
    height: 520,
    focused: true
  });
}

async function syncGroupsForCurrentWindow() {
  const [state, tabs] = await Promise.all([getState(), chrome.tabs.query({ currentWindow: true })]);
  const categories = state.categories || [];
  const assignments = state.assignments || {};

  for (const category of categories) {
    const tabIds = tabs
      .filter((tab) => assignments[String(tab.id)] === category.id)
      .map((tab) => tab.id);

    if (!tabIds.length) {
      continue;
    }

    const groupId = await chrome.tabs.group({ tabIds });
    await chrome.tabGroups.update(groupId, {
      title: category.name,
      color: category.color,
      collapsed: false
    });
  }
}

async function ungroupTabs(tabIds) {
  const validTabIds = [...new Set((tabIds || []).filter((tabId) => Number.isInteger(tabId)))];
  if (!validTabIds.length) {
    return;
  }

  const tabs = await chrome.tabs.query({ currentWindow: true });
  const groupedTabIds = tabs
    .filter((tab) => validTabIds.includes(tab.id) && typeof tab.groupId === "number" && tab.groupId >= 0)
    .map((tab) => tab.id);

  if (groupedTabIds.length) {
    await chrome.tabs.ungroup(groupedTabIds);
  }
}

function normalizeGroupColor(color) {
  const nextColor = String(color || "").trim();
  return GROUP_COLORS.includes(nextColor) ? nextColor : null;
}

function shouldPromptForTab(tab) {
  return isBlankNewTab(tab) || isLinkOpenedTab(tab);
}

function isBlankNewTab(tab) {
  const rawUrl = String(tab.pendingUrl || tab.url || "").toLowerCase();
  return NEW_TAB_URL_PREFIXES.some((prefix) => rawUrl.startsWith(prefix));
}

function isLinkOpenedTab(tab) {
  if (typeof tab.openerTabId !== "number") {
    return false;
  }

  const rawUrl = String(tab.pendingUrl || tab.url || "").toLowerCase();
  return WEB_URL_PREFIXES.some((prefix) => rawUrl.startsWith(prefix));
}

async function getState() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return result[STORAGE_KEY] || {
    categories: [],
    assignments: {},
    colorIndex: 0,
    autoSyncGroups: true
  };
}

async function saveState(state) {
  await chrome.storage.local.set({
    [STORAGE_KEY]: {
      categories: state.categories || [],
      assignments: state.assignments || {},
      colorIndex: state.colorIndex || 0,
      autoSyncGroups: state.autoSyncGroups !== false
    }
  });
}
