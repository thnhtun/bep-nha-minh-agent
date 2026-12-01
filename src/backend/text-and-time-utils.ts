/** Lowercase, strip Vietnamese diacritics and collapse whitespace. */
export function normalizeText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Canonical district key: "Quận 3", "quan 3", "Q3", "q.3", "District 3" -> "3";
 * "Bình Thạnh", "binh thanh", "Q. Bình Thạnh" -> "binh thanh".
 */
export function districtKey(input: string): string {
  let s = normalizeText(input).replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^(quan|district|q)\s*/, "");
  return s.trim();
}

/** "HH:MM" local time of an ISO timestamp in the given IANA timezone. */
export function localTimeHHMM(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(iso));
  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

/** Compare "HH:MM" strings: returns true when start <= value < end. */
export function isTimeInRange(value: string, start: string, end: string): boolean {
  return value >= start && value < end;
}

export const VIETNAM_MOBILE_PHONE = /^0\d{9}$/;

/** Removes spaces, dots and dashes; maps +84 prefix to 0. */
export function normalizePhone(input: string): string {
  const compact = input.replace(/[\s.\-()]/g, "");
  return compact.startsWith("+84") ? `0${compact.slice(3)}` : compact;
}
