// ============================================================================
//  batchContext.js — 2b-2: toplu islemin TEK batch kimligi.
//  bulkEdit.js bir toplu guncellemeyi bu baglam icinde calistirir; server.js
//  audit() yardimcisi baglamdaki kimligi her denetim satirinin mesajina
//  "[toplu:<kimlik>]" olarak ekler (AuditLog semasi degismez; satirlar bu
//  etiketle ya da BULK_UPDATE ozet satirinin entityId'siyle bulunur).
// ============================================================================
import { AsyncLocalStorage } from 'node:async_hooks';

export const bulkBatchStore = new AsyncLocalStorage();
export const batchTag = (batchId) => `[toplu:${batchId}]`;
