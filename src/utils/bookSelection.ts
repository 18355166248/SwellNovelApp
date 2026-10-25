export function areVisibleBooksSelected(
  selectedIds: readonly string[],
  visibleIds: readonly string[],
): boolean {
  const selected = new Set(selectedIds);
  return visibleIds.length > 0 && visibleIds.every(id => selected.has(id));
}

export function toggleVisibleBookSelection(
  selectedIds: readonly string[],
  visibleIds: readonly string[],
): string[] {
  // 分类或搜索只改变当前可见范围；全选和取消全选都保留其他范围已选的书。
  if (areVisibleBooksSelected(selectedIds, visibleIds)) {
    const visible = new Set(visibleIds);
    return selectedIds.filter(id => !visible.has(id));
  }
  return [...new Set([...selectedIds, ...visibleIds])];
}
