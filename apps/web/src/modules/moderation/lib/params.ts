/** Search params of an admin list page, parsed defensively (anything unknown is dropped). */
export type SearchParams = Record<string, string | string[] | undefined>;

export const str = (params: SearchParams, key: string) => {
  const value = params[key];
  const first = Array.isArray(value) ? value[0] : value;

  return first?.trim() ? first.trim().slice(0, 120) : undefined;
};

export const oneOf = <T extends string>(
  params: SearchParams,
  key: string,
  allowed: readonly T[],
) => {
  const value = str(params, key);

  return allowed.find((item) => item === value);
};

export const pageOf = (params: SearchParams) => {
  const value = Number(str(params, "page"));

  return Number.isInteger(value) && value >= 1 ? value : 1;
};

/** `/admin/x?a=1&b=2` from the defined values only. */
export const hrefWith = (
  base: string,
  params: Record<string, string | number | undefined>,
) => {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }

  const query = search.toString();

  return query ? `${base}?${query}` : base;
};
