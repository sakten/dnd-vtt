import { useCallback, useEffect, useState } from 'react';

/** Порядок кнопок панели действий — один на игрока (браузер), поэтому без привязки к токену. */
export const PANEL_ORDER_KEY = 'vtt-action-order';

export interface OrderItem {
  id: string;
}

/** Читает сохранённый порядок; битое значение — пустой список. */
export function parsePanelOrder(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** Сортирует элементы по сохранённому порядку; незнакомые остаются в конце в исходном порядке. */
export function orderByCustom<T extends OrderItem>(items: T[], order: string[]): T[] {
  const rank = new Map<string, number>();
  order.forEach((id, i) => {
    if (!rank.has(id)) rank.set(id, i);
  });
  return items
    .map((item, index) => ({ item, index, rank: rank.get(item.id) }))
    .sort((a, b) => {
      if (a.rank !== undefined && b.rank !== undefined) return a.rank - b.rank || a.index - b.index;
      if (a.rank !== undefined) return -1;
      if (b.rank !== undefined) return 1;
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

/** Переставляет `fromId` на место `toId` (до или после) в пределах видимой секции. */
export function moveInSection(visible: string[], fromId: string, toId: string, after: boolean): string[] {
  const from = visible.indexOf(fromId);
  const to = visible.indexOf(toId);
  if (from < 0 || to < 0 || from === to) return visible;
  const next = [...visible];
  next.splice(from, 1);
  next.splice(next.indexOf(toId) + (after ? 1 : 0), 0, fromId);
  return next;
}

/**
 * Переносит новый порядок видимой секции в общий список: меняются только места,
 * которые занимали её элементы, — остальные секции сохраняют свой порядок.
 */
export function mergeSectionOrder(global: string[], visible: string[], nextVisible: string[]): string[] {
  const base = [...global];
  for (const id of visible) if (!base.includes(id)) base.push(id);
  const slots: number[] = [];
  base.forEach((id, i) => {
    if (visible.includes(id)) slots.push(i);
  });
  if (slots.length !== nextVisible.length) return base;
  const next = [...base];
  slots.forEach((slot, i) => {
    const id = nextVisible[i];
    if (id !== undefined) next[slot] = id;
  });
  return next;
}

/** Сохранённый порядок кнопок панели действий. */
export function usePanelOrder() {
  const [order, setOrder] = useState<string[]>(() => {
    try {
      return parsePanelOrder(localStorage.getItem(PANEL_ORDER_KEY));
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_ORDER_KEY, JSON.stringify(order));
    } catch {
      /* приватный режим / квота — порядок просто не переживёт перезагрузку */
    }
  }, [order]);

  const move = useCallback((visible: string[], fromId: string, toId: string, after: boolean) => {
    const nextVisible = moveInSection(visible, fromId, toId, after);
    if (nextVisible === visible) return;
    setOrder((prev) => mergeSectionOrder(prev, visible, nextVisible));
  }, []);

  const reset = useCallback((ids: string[]) => {
    const drop = new Set(ids);
    setOrder((prev) => prev.filter((id) => !drop.has(id)));
  }, []);

  return { order, move, reset };
}
