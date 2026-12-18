// Yan panel açıkken tablo daralır: iz sütunları görünür kalsın diye yalnız kimlik/başlık/seviye/
// durum/eylem sütunları gösterilir (kayıtlı görünüm DEĞİŞMEZ; panel kapanınca eski sütunlar döner).
const PANEL_COLUMNS = new Set(['code', 'title', 'type', 'status', 'actions'])

export const panelColumnKeys = (keys) => (keys || []).filter((k) => PANEL_COLUMNS.has(k))
