// ============================================================================
//  DocumentPreviewModal.jsx  —  Belgeyi SAYFA ICINDE goruntuler (indirmeden).
//
//  Iki farkli yol izlenir, cunku iki bicim tarayicida farkli calisir:
//   * PDF   : dosya Blob olarak cekilir (Authorization basligi gerektigi icin
//             dogrudan <iframe src="/api/..."> KULLANILAMAZ), object URL'e
//             cevrilip <iframe>'e verilir; tarayicinin yerlesik PDF
//             goruntuleyicisi devreye girer — ek kutuphane gerekmez.
//   * Excel : backend /preview ucu dosyayi (ExcelJS ile) satir dizisine cevirir
//             ve burada tablo olarak cizilir. Boylece frontend'e xlsx ayristirma
//             kutuphanesi eklenmez; .xls (eski ikili bicim) onizlenemez, o
//             durumda backend 415 doner ve kullaniciya "indirin" denir.
//
//  UCUNCU MOD — "Metin": backend'de yukleme aninda cikarilan duz metni
//  secilebilir olarak gosterir. Kullanici bir pasaji secip gereksinim
//  olusturabilir (bkz. DocumentTextView). PDF'te tarayicinin kendi
//  goruntuleyicisi bir eklentidir; icindeki secime JavaScript ERISEMEZ, bu
//  yuzden secim akisi ayri bir metin modunda calisir.
//
//  Object URL bellek sizintisi yapmasin diye kapanista revoke edilir.
// ============================================================================
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Modal from './Modal.jsx'
import { TabList, tabPanelProps } from './Tabs.jsx'
import { IconLoader, IconAlert } from './Icons.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { inlineImage, scanImage, spreadsheet } from '../../services/fileIntentService.js'
import DocumentItemsPanel from '../documents/DocumentItemsPanel.jsx'
import WorkbookLossNotice from '../importHub/WorkbookLossNotice.jsx'
import DocumentTextView from '../documents/DocumentTextView.jsx'
import { downloadDocument, previewDocument, getDocumentText } from '../../services/dataService.js'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../ui/useOutcomeSignal.js'

/** Excel onizlemesi: sayfa (sheet) sekmeleri + tablo. */
function SheetView({ data }) {
  const { t, lang } = useLang()
  const [active, setActive] = useState(0)
  const sheetUid = useId()
  const sheets = data?.sheets || []
  const sheet = sheets[active]

  if (sheets.length === 0) {
    return <p className="py-8 text-center text-sm text-slate-500">{t('docs.previewEmpty')}</p>
  }

  return (
    <div className="space-y-3">
      <WorkbookLossNotice structure={data.structure} en={lang === 'en'} preview />
      {sheets.length > 1 && (
        <TabList
          idPrefix={sheetUid}
          ariaLabel={t('ux262.f.sheets')}
          tabs={sheets.map((s, i) => ({ key: i, label: s.name }))}
          value={active}
          onChange={setActive}
          className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-700"
          tabClassName={(selected) =>
            'ui-focus break-all rounded-t-lg border-b-2 px-3 py-2 text-sm font-semibold transition-colors ' +
            (selected
              ? 'border-brand-600 bg-brand-50 text-brand-700 dark:border-brand-500 dark:bg-brand-900/30 dark:text-brand-300'
              : 'border-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800/50')
          }
        />
      )}
      {sheets.map((s, i) => (
        <div
          key={i}
          hidden={active !== i}
          {...(sheets.length > 1 ? tabPanelProps(sheetUid, i) : {})}
          className="ui-focus overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700"
        >
          {active === i &&
            (!s.rows?.length ? (
              <p className="py-8 text-center text-sm text-ui-text-2">
                {t('ux262.f.empty', { name: s.name })}
              </p>
            ) : (
              <table
                className="w-full border-separate border-spacing-0 text-left text-sm"
                aria-label={s.name}
              >
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                  {s.rows.map((row, ri) => (
                    <tr
                      key={ri}
                      className={
                        ri === 0
                          ? 'bg-slate-50 font-semibold dark:bg-slate-800/60'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }
                    >
                      {/* Satir numarasi — Excel'deki gibi sol sutun. */}
                      <th
                        scope="row"
                        className="sticky left-0 z-10 w-10 select-none border-r border-slate-200 bg-slate-50 px-2 py-1.5 text-center text-xs font-mono font-normal text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        {ri + 1}
                      </th>
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className="max-w-xs truncate px-3 py-1.5 text-slate-700 dark:text-slate-200"
                          title={cell}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
        </div>
      ))}

      {(sheet?.truncatedRows || sheet?.truncatedCols || data?.truncatedSheets) && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          {t('docs.previewTruncated', {
            rows: sheet?.rows?.length || 0,
            total: sheet?.totalRows || 0,
          })}
        </p>
      )}
    </div>
  )
}

export default function DocumentPreviewModal({
  open,
  doc,
  projectId,
  onClose,
  onDownload,
  // Belge maddelere bolunup COKLU secimle gereksinim olusturma (Maddeler sekmesi).
  enableBulkItems = false,
  // Metinden gereksinim uretme: secim yapilinca cagirilir.
  //   onCreateRequirement({ text, start, end })
  onCreateRequirement,
  // Bu dokumandan turetilmis gereksinimler — pasajlari vurgulamak icin.
  sourceRanges = [],
  // Disaridan acilis modu ("text" => Metin sekmesi) ve vurgulanacak aralik.
  initialMode = null,
  focusRange = null,
}) {
  const { t } = useLang()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [pdfUrl, setPdfUrl] = useState(null)
  const [sheetData, setSheetData] = useState(null)
  // 'original' (PDF goruntuleyici / Excel tablosu) | 'text' (secilebilir metin)
  const [mode, setMode] = useState('original')
  const previewUid = useId()
  const [textData, setTextData] = useState(null)
  const [textLoading, setTextLoading] = useState(false)
  const [textError, setTextError] = useState(null)

  const isPdf = doc?.ext === '.pdf'
  const image = inlineImage(doc?.ext || doc?.fileName)
  const scan = scanImage(doc?.ext || doc?.fileName)
  const sheet = spreadsheet(doc?.ext || doc?.fileName)
  const downloadOnly = (scan && !image) || ['.xls', '.dotx'].includes(doc?.ext)
  // Word / duz metin: sayfa ici "orijinal" goruntu yok; yalnizca metin (+ maddeler) sekmeleri.
  const textOnly = ['.docx', '.txt', '.md', '.csv'].includes(doc?.ext)
  // 'pending' de dahil: ozellik eklenmeden once yuklenmis belgelerin metni ilk
  // erisimde sunucuda cikarilir (bkz. documents.js /text). Yalnizca kesin
  // olarak metin cikarilamayanlarda ('unsupported' / 'failed') sekme gizlenir.
  const canSelectText = !scan && !downloadOnly && ['ready', 'pending'].includes(doc?.textStatus)

  // Vurgulanacak pasajlar: bu dokumandan turetilmis gereksinimler + gereksinim
  // detayindan "Kaynak" ile gelindiyse o pasaj.
  const highlights = useMemo(() => {
    const list = [...(sourceRanges || [])]
    if (focusRange && Number.isInteger(focusRange.start)) list.push(focusRange)
    return list
  }, [sourceRanges, focusRange])

  // Acilista modu belirle: normalde "Orijinal"; kaynak pasaja gitmek icin
  // acildiysa (gereksinim detayindaki "Kaynak" satiri) dogrudan "Metin".
  useEffect(() => {
    if (!open) return
    setMode(
      (initialMode === 'text' || (enableBulkItems && initialMode === 'items') || textOnly) &&
        canSelectText
        ? enableBulkItems && initialMode === 'items'
          ? 'items'
          : 'text'
        : 'original',
    )
  }, [open, doc?.id, canSelectText, enableBulkItems, initialMode, textOnly])

  // Metin modu ilk kez acildiginda metni cek (liste yaniti metni TASIMAZ).
  //  DIKKAT: "hangi belgenin metni yuklendi" bilgisi STATE degil REF'te tutulur.
  //  State olsaydi effect'in bagimliligi olurdu; veri gelince bagimlilik
  //  degisir, React once TEMIZLIGI calistirir (cancelled = true) ve ayni
  //  zincirdeki setTextLoading(false) atlanirdi — spinner sonsuza kadar donerdi.
  const loadedTextIdRef = useRef(null)
  const [downloaded, fireDownloaded] = useOutcomeSignal()
  useEffect(() => {
    if (!open || !doc || (mode !== 'text' && mode !== 'items')) return
    if (loadedTextIdRef.current === doc.id) return
    let cancelled = false
    setTextLoading(true)
    setTextError(null)
    getDocumentText(projectId, doc.id)
      .then((d) => {
        if (cancelled) return
        loadedTextIdRef.current = doc.id
        setTextData(d)
        setTextLoading(false)
      })
      .catch((e) => {
        if (cancelled) return
        setTextError(e?.message || t('docs.previewError'))
        setTextLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, doc, projectId, mode, t])

  useEffect(() => {
    if (!open || !doc) return
    let cancelled = false
    let objectUrl = null

    setPdfUrl(null)
    setSheetData(null)
    if (textOnly || downloadOnly) {
      setLoading(false)
      setError(null)
      return undefined
    }
    setLoading(true)
    setError(null)
    ;(async () => {
      try {
        if (doc.ext === '.pdf' || image) {
          const blob = await downloadDocument(projectId, doc.id)
          if (cancelled) return
          objectUrl = URL.createObjectURL(blob)
          setPdfUrl(objectUrl)
        } else {
          const data = await previewDocument(projectId, doc.id)
          if (cancelled) return
          setSheetData(data)
        }
      } catch (e) {
        if (!cancelled) setError(e?.message || t('docs.previewError'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
      // Object URL'i serbest birak (bellek sizintisi olmasin).
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [open, doc, projectId, t, textOnly, image, downloadOnly])

  // İndirme yalnız `true` dönerse olmuş sayılır.
  const download = async () => {
    if ((await onDownload?.(doc)) === true) fireDownloaded()
  }

  if (!open || !doc) return null

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={doc.fileName}
      subtitle={t(sheet && !downloadOnly ? 'fileIntent.sheetHint' : 'docs.previewSub')}
      fullScreen
      footer={
        <div className="flex items-center justify-end gap-3">
          <button onClick={download} className="btn-secondary">
            <OutcomeIcon an="indir" signal={downloaded} size={17} className="mr-2" />{' '}
            {t('docs.download')}
          </button>
          <button onClick={onClose} className="btn-primary">
            {t('common.close')}
          </button>
        </div>
      }
    >
      {mode === 'original' && loading && (
        <div className="flex items-center justify-center gap-3 py-16 text-slate-400">
          <IconLoader size={20} className="animate-spin" />
          <span className="text-sm">{t('docs.previewLoading')}</span>
        </div>
      )}

      {!loading && error && (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <IconAlert size={32} className="text-amber-500" />
          <p className="text-sm text-slate-600 dark:text-slate-300">{error}</p>
          <button onClick={download} className="btn-secondary">
            <OutcomeIcon an="indir" signal={downloaded} size={17} className="mr-2" />{' '}
            {t('docs.download')}
          </button>
        </div>
      )}

      {/* Metin cikarilamadiysa nedenini acikla (sekme gizli oldugu icin). */}
      {downloadOnly && <p>{t('fileIntent.downloadOnly')}</p>}
      {!scan &&
        !downloadOnly &&
        !canSelectText &&
        !error &&
        ['failed', 'unsupported'].includes(doc?.textStatus) && (
          <p
            data-testid="preview-extraction-note"
            role="note"
            className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
          >
            {t(`docs.extract.${doc.textStatus}.hint`)}
          </p>
        )}

      {/* Mod secici — yalnizca metni cikarilabilmis belgelerde. */}
      {canSelectText && !error && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <TabList
            idPrefix={`${previewUid}-mode`}
            ariaLabel={t('docs.modeLabel')}
            value={mode}
            onChange={setMode}
            testIdPrefix="preview-mode-"
            className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70"
            tabClassName={(active) =>
              'rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ' +
              (active
                ? 'bg-white text-brand-700 shadow-sm dark:bg-slate-900 dark:text-brand-300'
                : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200')
            }
            tabs={[
              ...(textOnly
                ? []
                : [
                    {
                      key: 'original',
                      label: t(sheet ? 'fileIntent.original' : 'docs.modeOriginal'),
                    },
                  ]),
              { key: 'text', label: t('docs.modeText') },
              ...(enableBulkItems ? [{ key: 'items', label: t('fileIntent.extract') }] : []),
            ]}
          />
          {mode === 'text' && onCreateRequirement && (
            <span className="text-xs text-slate-500 dark:text-slate-400">{t('docsel.hint')}</span>
          )}
          {mode === 'items' && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {t('fileIntent.extractHint')}
            </span>
          )}
        </div>
      )}

      <div
        className="h-full"
        {...(canSelectText && !error ? tabPanelProps(`${previewUid}-mode`, mode) : {})}
      >
        {/* Secilebilir metin — pasaj secip gereksinim uretme akisi. */}
        {(mode === 'text' || mode === 'items') && !error && (
          <>
            {textLoading && (
              <div className="flex items-center justify-center gap-3 py-16 text-slate-400">
                <IconLoader size={20} className="animate-spin" />
                <span className="text-sm">{t('docs.previewLoading')}</span>
              </div>
            )}
            {!textLoading && textError && (
              <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-900/20 dark:text-rose-300">
                {textError}
              </div>
            )}
            {!textLoading &&
              !textError &&
              textData &&
              ['failed', 'unsupported'].includes(textData.textStatus) && (
                <p
                  data-testid="preview-extraction-note"
                  role="note"
                  className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
                >
                  {t(`docs.extract.${textData.textStatus}.hint`)}
                </p>
              )}
            {!textLoading &&
              !textError &&
              textData &&
              !['failed', 'unsupported'].includes(textData.textStatus) &&
              (mode === 'items' ? (
                <DocumentItemsPanel key={doc.id} doc={doc} text={textData.text} />
              ) : (
                <DocumentTextView
                  text={textData.text}
                  sources={highlights}
                  onCreate={onCreateRequirement}
                />
              ))}
          </>
        )}

        {mode === 'original' && !loading && !error && image && pdfUrl && (
          <img
            src={pdfUrl}
            alt={doc.fileName}
            className="mx-auto max-h-[75vh] max-w-full object-contain"
          />
        )}
        {mode === 'original' && !loading && !error && isPdf && pdfUrl && (
          // Sarmalayici h-full: Modal'in flex-1 icerik alanini tam doldursun.
          <div className="h-full min-h-[70vh]">
            <iframe
              src={pdfUrl}
              title={doc.fileName}
              data-testid="pdf-preview-frame"
              className="h-full w-full rounded-lg border border-slate-200 bg-white dark:border-slate-700"
            />
          </div>
        )}

        {mode === 'original' && !loading && !error && !isPdf && sheetData && (
          <SheetView key={doc.id} data={sheetData} />
        )}
      </div>
    </Modal>
  )
}
