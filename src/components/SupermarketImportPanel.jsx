import { component, cx, each, onMounted } from '../lib/component.js'
import { ref } from '../lib/state.js'
import { Button, Field, showConfirmDialog, showToast } from '../ui/index.js'
import { formatAud } from '../domain/money.js'
import { supermarketRepository } from '../repositories/supermarketRepository.js'
import { mapErrorLines, splitSpecialsCsv } from '../domain/specialsCsv.js'
import './SupermarketImportPanel.scoped.css'

export const SupermarketImportPanel = component(
  () => {
    /**
     * 管理員匯入 Woolworths 本週特價 CSV。先預覽（dryRun，不寫資料庫），確認後才正式匯入。
     * Woolworths 網站條款禁止以 robot／spider 擷取，所以資料由管理員手動整理成 CSV。
     */
    const TEMPLATE =
      'external_product_id,name,brand,package_size,category,regular_price,sale_price,unit_price,promotion_type,promotion_start,promotion_end,product_url'
    const STATUS_LABELS = {
      SUCCESS: '成功',
      PARTIAL: '部分成功',
      FAILED: '失敗',
      RUNNING: '進行中',
      SKIPPED: '未設定資料源',
    }
    const TRIGGER_LABELS = { MANUAL: '手動', SCHEDULED: '排程', EXTERNAL: '外部排程' }
    const SOURCE_LABELS = { CSV: 'CSV 上傳', FEED: '資料源' }
    /** 大檔會在上傳前自動切成多批，這個上限只用來避免誤選到非 CSV 的巨大檔案 */
    const MAX_BYTES = 50 * 1024 * 1024
    const MAX_ERRORS_SHOWN = 100

    const csv = ref('')
    const fileName = ref('')
    const regionCode = ref('NSW')
    const sourceReference = ref('')
    const preview = ref(null)
    const busy = ref(false)
    const runs = ref([])

    async function loadRuns() {
      try {
        runs.value = await supermarketRepository.importRuns()
      } catch (error) {
        showToast(error.message || '無法讀取匯入紀錄')
      }
    }
    onMounted(loadRuns)

    async function onFile(event) {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      if (file.size > MAX_BYTES) {
        showToast('檔案超過 50 MB，請確認選的是 CSV')
        return
      }
      csv.value = await file.text()
      fileName.value = file.name
      if (!sourceReference.value) sourceReference.value = file.name.slice(0, 200)
      preview.value = null
    }

    const progress = ref('')

    function body(batchCsv, dryRun, label = '') {
      const reference = sourceReference.value.trim()
      return {
        csv: batchCsv,
        regionCode: regionCode.value.trim() || 'NSW',
        sourceReference: label && reference ? `${reference} ${label}`.slice(0, 200) : reference,
        dryRun,
      }
    }

    /** 逐批送出（大檔切成多批，每批都在單次請求上限內） */
    async function eachBatch(dryRun, onResult) {
      const { batches } = splitSpecialsCsv(csv.value)
      for (let index = 0; index < batches.length; index++) {
        const label = batches.length > 1 ? `(${index + 1}/${batches.length})` : ''
        progress.value = batches.length > 1 ? `第 ${index + 1}／${batches.length} 批` : ''
        const result = await supermarketRepository.importCsv(
          body(batches[index].csv, dryRun, label),
        )
        onResult(result, batches[index])
      }
      return batches.length
    }

    async function runPreview() {
      if (busy.value || !csv.value.trim()) return
      busy.value = true
      try {
        const { droppedColumns } = splitSpecialsCsv(csv.value)
        const total = {
          regionCode: regionCode.value.trim() || 'NSW',
          rowCount: 0,
          validCount: 0,
          errorCount: 0,
          batchCount: 0,
          droppedColumns,
          errors: /** @type {string[]} */ ([]),
          preview: /** @type {any[]} */ ([]),
        }
        total.batchCount = await eachBatch(true, (result, batch) => {
          total.regionCode = result.regionCode || total.regionCode
          total.rowCount += result.rowCount || 0
          total.validCount += result.validCount || 0
          total.errorCount += result.errorCount || 0
          total.errors.push(...mapErrorLines(result.errors || [], batch))
          if (total.preview.length < 20) total.preview.push(...(result.preview || []))
        })
        total.errors = total.errors.slice(0, MAX_ERRORS_SHOWN)
        total.preview = total.preview.slice(0, 20)
        preview.value = total
      } catch (error) {
        showToast(error.message || '預覽失敗')
      } finally {
        busy.value = false
        progress.value = ''
      }
    }

    async function runImport() {
      if (busy.value || !preview.value?.validCount) return
      try {
        await showConfirmDialog({
          title: '正式匯入？',
          message: `會寫入 ${preview.value.validCount} 筆特價（${preview.value.regionCode}）。同一商品同一期會更新價格，舊的各期保留為價格歷史。`,
          confirmButtonText: '匯入',
        })
      } catch {
        return
      }
      busy.value = true
      try {
        let imported = 0
        let failedBatches = 0
        const batchCount = await eachBatch(false, (result) => {
          imported += result.importedCount || 0
          if (result.status === 'FAILED') failedBatches++
        })
        showToast(
          failedBatches
            ? `已匯入 ${imported} 筆，${failedBatches}／${batchCount} 批失敗，請看下方紀錄`
            : `匯入完成：${imported} 筆`,
        )
        preview.value = null
        csv.value = ''
        fileName.value = ''
        sourceReference.value = ''
        await loadRuns()
      } catch (error) {
        showToast(`${error.message || '匯入失敗'}；已完成的批次會保留，重新匯入同一檔不會重複`)
        await loadRuns()
      } finally {
        busy.value = false
        progress.value = ''
      }
    }

    async function syncFeed() {
      if (busy.value) return
      busy.value = true
      try {
        const result = await supermarketRepository.syncFeed()
        if (result.status === 'SKIPPED') showToast(result.message)
        else
          showToast(
            `同步${STATUS_LABELS[result.status] || result.status}：新增 ${result.insertedCount ?? 0}、更新 ${result.updatedCount ?? 0}`,
          )
        await loadRuns()
      } catch (error) {
        showToast(error.message || '同步失敗')
      } finally {
        busy.value = false
      }
    }

    /** 下載只有欄位名稱的範例檔（UTF-8 BOM，Excel 開啟中文不會亂碼） */
    function downloadTemplate() {
      const blob = new Blob([`\uFEFF${TEMPLATE}\r\n`], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'woolworths-specials-template.csv'
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }

    function formatTime(iso) {
      return iso ? new Date(iso).toLocaleString('zh-TW', { hour12: false }) : '—'
    }

    return () => (
      <div className="specials-import">
        <p className="specials-import__intro">
          每週三 07:00（雪梨時間）會自動從環境變數 SPECIALS_FEED_URL 設定的 CSV
          資料源同步；沒設定時請在這裡上傳 CSV。 不直接擷取 Woolworths
          網站（網站條款禁止）。價格用「元」填（例如 4.50）， 日期用
          YYYY-MM-DD；沒有的欄位留空。第一列必須是欄位名稱：
        </p>
        <code className="specials-import__template">{TEMPLATE}</code>
        <Button block plain type="primary" icon="down" onClick={downloadTemplate}>
          下載範例檔（Excel 可開）
        </Button>
        <p className="specials-import__intro">
          用 Excel 填寫時，請先把 promotion_start、promotion_end 兩欄設成「文字」格式， 避免被改成
          26/11/2026；存檔選「CSV UTF-8（逗號分隔）」。必填：external_product_id、name、
          sale_price、promotion_start、promotion_end。promotion_type 可填 HALF_PRICE、PRICE_DROP、
          MULTI_BUY、OTHER。
        </p>
        <label className="specials-import__file">
          <input type="file" accept=".csv,text/csv" onChange={onFile} />
          <span>{fileName.value || '選擇 CSV 檔案'}</span>
        </label>
        <Field
          modelValue={regionCode.value}
          onUpdateModelValue={(value) => {
            regionCode.value = value
          }}
          label="地區代碼"
          placeholder="NSW 或 NSW-2000"
          maxlength="8"
        />
        <Field
          modelValue={sourceReference.value}
          onUpdateModelValue={(value) => {
            sourceReference.value = value
          }}
          label="來源備註"
          placeholder="例如 2026-11-26 型錄"
          maxlength="200"
        />
        <Button
          block
          plain
          type="primary"
          loading={busy.value && !preview.value}
          disabled={busy.value || !csv.value.trim()}
          onClick={runPreview}
        >
          預覽（不寫入）
        </Button>
        {Boolean(progress.value) && (
          <p role="status" className="specials-import__intro">
            處理中：{progress.value}
          </p>
        )}
        {Boolean(preview.value) && (
          <div role="status" className="specials-import__preview">
            {preview.value.batchCount > 1 && (
              <p>檔案較大，會分 {preview.value.batchCount} 批上傳。</p>
            )}
            {Boolean(preview.value.droppedColumns.length) && (
              <p>略過匯入用不到的欄位：{preview.value.droppedColumns.join('、')}</p>
            )}
            <p>
              共 {preview.value.rowCount} 列：可匯入 <strong>{preview.value.validCount}</strong>{' '}
              筆，錯誤{' '}
              <strong className={cx({ 'is-alert': preview.value.errorCount })}>
                {preview.value.errorCount}
              </strong>{' '}
              筆
            </p>
            {Boolean(preview.value.errors.length) && (
              <ul className="specials-import__errors">
                {each(preview.value.errors, (message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            )}
            {Boolean(preview.value.preview?.length) && (
              <ul className="specials-import__rows">
                {each(preview.value.preview, (row) => (
                  <li key={row.productId}>
                    <span>{row.name}</span>
                    <span>
                      {formatAud(row.salePriceCents)} · 至 {row.promotionEnd}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Button
              block
              type="primary"
              loading={busy.value}
              disabled={busy.value || !preview.value.validCount}
              onClick={runImport}
            >
              正式匯入 {preview.value.validCount} 筆
            </Button>
          </div>
        )}
        <Button block plain type="primary" disabled={busy.value} onClick={syncFeed}>
          立即從資料源同步
        </Button>
        <h3>最近同步</h3>
        {!runs.value.length && <p className="specials-import__empty">還沒有匯入紀錄。</p>}
        {each(runs.value, (run) => (
          <article key={run.id} className="specials-import__run">
            <div>
              <strong>{STATUS_LABELS[run.status] || run.status}</strong>
              <span>
                {TRIGGER_LABELS[run.trigger] || run.trigger} ·{' '}
                {SOURCE_LABELS[run.sourceType] || run.sourceType} · {run.regionCode} · 新增{' '}
                {run.insertedCount}／更新 {run.updatedCount}／共 {run.rowCount} 列
              </span>
            </div>
            <small>
              {formatTime(run.finishedAt || run.startedAt)}
              {run.sourceReference ? ` · ${run.sourceReference}` : ''}
            </small>
            {Boolean(run.errorSummary) && <pre>{run.errorSummary}</pre>}
          </article>
        ))}
      </div>
    )
  },
  { name: 'SupermarketImportPanel' },
)
