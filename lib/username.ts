export const INTERNAL_EMAIL_DOMAIN = "signin.woxifly.internal";

export function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

export function displayName(value: string) {
  const raw = value.trim();
  if (!raw) {
    return raw;
  }
  return raw.charAt(0).toLocaleUpperCase("tr") + raw.slice(1);
}

const NAME_COLORS = [
  "text-sky-600 dark:text-sky-300",
  "text-violet-600 dark:text-violet-300",
  "text-fuchsia-600 dark:text-fuchsia-300",
  "text-emerald-600 dark:text-emerald-300",
  "text-amber-600 dark:text-amber-300",
  "text-rose-600 dark:text-rose-300",
  "text-cyan-600 dark:text-cyan-300",
  "text-orange-600 dark:text-orange-300",
  "text-indigo-600 dark:text-indigo-300",
  "text-lime-700 dark:text-lime-300",
];

export function nameColorClass(key: string) {
  const value = key.trim() || "guest";
  if (value === "guest" || value.toLocaleLowerCase("tr") === "misafir") {
    return "text-amber-600 dark:text-amber-300";
  }
  let hash = 0;
  for (const char of value) {
    hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  }
  return NAME_COLORS[hash % NAME_COLORS.length];
}

export function isValidUsername(value: string) {
  return /^[a-z0-9][a-z0-9._-]{1,23}$/i.test(value.trim());
}

export function usernameToEmail(username: string) {
  return `${normalizeUsername(username)}@${INTERNAL_EMAIL_DOMAIN}`;
}

export function loginToEmail(value: string) {
  const next = value.trim();
  if (next.includes("@")) {
    return next.toLowerCase();
  }
  return usernameToEmail(next);
}
