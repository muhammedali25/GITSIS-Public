// Yalnız doğrudan doğrulama bağı bulunan, yazılabilir belgeler arasından seçilir.
export function pickTestDocument(targets, blocked = null) {
  return targets?.find((d) => !blocked?.has(d.id))?.id || ''
}
