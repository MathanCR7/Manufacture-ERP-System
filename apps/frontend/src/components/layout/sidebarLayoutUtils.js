export const MAX_SAVED_LAYOUTS = 3;
export const MAX_LAYOUT_NAME_LENGTH = 10;
export const MAX_LABEL_LENGTH = 60;

export const EMPTY_LAYOUT = {
  version: 1,
  sectionOrder: [],
  sectionItemOrders: {},
  groupChildOrders: {},
  nestedChildOrders: {},
  labels: {},
  archived: {
    sections: [],
    entries: [],
    items: [],
  },
};

export function cloneLayout(layout) {
  const src = layout && typeof layout === 'object' ? layout : EMPTY_LAYOUT;
  return {
    version: 1,
    sectionOrder: Array.isArray(src.sectionOrder) ? [...src.sectionOrder] : [],
    sectionItemOrders: src.sectionItemOrders && typeof src.sectionItemOrders === 'object'
      ? Object.fromEntries(
          Object.entries(src.sectionItemOrders).map(([k, v]) => [k, Array.isArray(v) ? [...v] : []])
        )
      : {},
    groupChildOrders: src.groupChildOrders && typeof src.groupChildOrders === 'object'
      ? Object.fromEntries(
          Object.entries(src.groupChildOrders).map(([k, v]) => [k, Array.isArray(v) ? [...v] : []])
        )
      : {},
    nestedChildOrders: src.nestedChildOrders && typeof src.nestedChildOrders === 'object'
      ? Object.fromEntries(
          Object.entries(src.nestedChildOrders).map(([k, v]) => [k, Array.isArray(v) ? [...v] : []])
        )
      : {},
    labels: src.labels && typeof src.labels === 'object' ? { ...src.labels } : {},
    archived: {
      sections: Array.isArray(src.archived?.sections) ? [...src.archived.sections] : [],
      entries: Array.isArray(src.archived?.entries) ? [...src.archived.entries] : [],
      items: Array.isArray(src.archived?.items) ? [...src.archived.items] : [],
    },
  };
}

export function getItemKey(item) {
  if (!item) return '';
  return item.isNested ? `nested:${item.id}` : item.path;
}

export function getNextDefaultLayoutName(existingLayouts = []) {
  const taken = new Set(
    existingLayouts.map((l) => String(l?.name || '').trim().toLowerCase())
  );
  for (let i = 1; i <= 99; i += 1) {
    const candidate = `Layout ${i}`;
    if (candidate.length <= MAX_LAYOUT_NAME_LENGTH && !taken.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return 'Layout';
}

export function reorderArray(list, fromId, toId) {
  if (!Array.isArray(list) || !fromId || !toId || fromId === toId) return list;
  const fromIdx = list.indexOf(fromId);
  const toIdx = list.indexOf(toId);
  if (fromIdx === -1 || toIdx === -1) return list;
  const next = [...list];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function getOrderMerged(savedIds, liveIds) {
  const liveSet = new Set(liveIds);
  const result = [];
  const seen = new Set();

  if (Array.isArray(savedIds)) {
    for (const id of savedIds) {
      if (liveSet.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }
  // Automatically append newly released sections/items/submenus at the end
  for (const id of liveIds) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

/**
 * Produces a clean, role-scoped label lookup helper.
 */
export function getCustomLabel(layout, key, fallback) {
  const custom = layout?.labels?.[key];
  return typeof custom === 'string' && custom.trim() ? custom.trim() : fallback;
}

/**
 * Checks whether a section/entry/item is archived in the layout.
 */
export function isArchivedSection(layout, sectionId) {
  return Array.isArray(layout?.archived?.sections) && layout.archived.sections.includes(sectionId);
}

export function isArchivedEntry(layout, entryId) {
  return Array.isArray(layout?.archived?.entries) && layout.archived.entries.includes(entryId);
}

export function isArchivedItem(layout, itemKey) {
  return Array.isArray(layout?.archived?.items) && layout.archived.items.includes(itemKey);
}

/**
 * Builds a clean serializable layout payload trimmed strictly to known live IDs
 * so removed legacy menus are dropped cleanly on save.
 */
export function sanitizeLayoutForSave(draftLayout, baseSections, groupMap) {
  const clean = cloneLayout(draftLayout);
  const liveSectionIds = baseSections.map((s) => s.id);
  const liveSectionSet = new Set(liveSectionIds);
  const liveEntrySet = new Set();
  const liveItemSet = new Set();

  clean.sectionOrder = getOrderMerged(clean.sectionOrder, liveSectionIds);

  const nextSectionItemOrders = {};
  for (const sec of baseSections) {
    const ids = sec.items.map((it) => (it.kind === 'link' ? it.def.id : it.group.id));
    ids.forEach((id) => liveEntrySet.add(id));
    nextSectionItemOrders[sec.id] = getOrderMerged(clean.sectionItemOrders[sec.id], ids);
  }
  clean.sectionItemOrders = nextSectionItemOrders;

  const nextGroupChildOrders = {};
  const nextNestedChildOrders = {};
  for (const [groupId, group] of groupMap.entries()) {
    const childKeys = (group.filteredItems || []).map((it) => getItemKey(it)).filter(Boolean);
    childKeys.forEach((k) => liveItemSet.add(k));
    nextGroupChildOrders[groupId] = getOrderMerged(clean.groupChildOrders[groupId], childKeys);

    for (const item of group.filteredItems || []) {
      if (item.isNested && Array.isArray(item.children)) {
        const subKeys = item.children.map((c) => c.path).filter(Boolean);
        subKeys.forEach((k) => liveItemSet.add(k));
        nextNestedChildOrders[item.id] = getOrderMerged(clean.nestedChildOrders[item.id], subKeys);
      }
    }
  }
  clean.groupChildOrders = nextGroupChildOrders;
  clean.nestedChildOrders = nextNestedChildOrders;

  // Keep archived arrays & labels strictly for valid live keys
  // (preserve keys belonging to items hidden only by role permissions so admins/shared views stay safe)
  const validLabelKey = (k) => {
    if (k.startsWith('section:')) return liveSectionSet.has(k.slice(8)) || clean.sectionOrder.includes(k.slice(8));
    if (k.startsWith('entry:')) return true;
    if (k.startsWith('item:')) return true;
    return false;
  };
  clean.labels = Object.fromEntries(
    Object.entries(clean.labels).filter(([k, v]) => validLabelKey(k) && typeof v === 'string' && v.trim())
  );
  clean.archived = {
    sections: [...new Set(clean.archived.sections)].filter((id) => liveSectionSet.has(id)),
    entries: [...new Set(clean.archived.entries)],
    items: [...new Set(clean.archived.items)],
  };

  return clean;
}
