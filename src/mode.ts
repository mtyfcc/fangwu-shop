export const demoMode = import.meta.env.MODE === "demo";
export const asset = (url: string) =>
  url.startsWith("/goods/") ? import.meta.env.BASE_URL + url.slice(1) : url;
