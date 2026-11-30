export function geoField(value: string | null | undefined, empty = "kayıt yok") {
  const text = value?.trim();
  return text || empty;
}
