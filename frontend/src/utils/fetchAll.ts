interface Page<T> {
  items?: T[];
  total?: number;
}

// 列表接口默认只返回一页，这里一直取到最后一页。
// 取到的内容有重复或数量不够时直接报错，不能把不完整的数据当成完整的。
export async function fetchAll<T extends { id: string }>(
  load: (params: { skip: number; limit: number }) => Promise<Page<T>>,
  limit = 500,
  // 有些接口的 total 只是当前页条数，不能用来核对
  checkTotal = false,
): Promise<T[]> {
  const all = new Map<string, T>();
  for (let skip = 0; ; skip += limit) {
    const { items = [], total } = await load({ skip, limit });
    items.forEach((item) => all.set(item.id, item));
    if (all.size !== skip + items.length) throw new Error('翻页时数据有变化，请重新加载');
    if (items.length < limit) {
      if (checkTotal && total !== all.size) throw new Error('数据没有取完整，请重新加载');
      return [...all.values()];
    }
  }
}
