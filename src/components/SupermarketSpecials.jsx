import { component, cx, each, onMounted, onUnmounted } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import { Button, Icon, Loading, Search, showToast } from '../ui/index.js'
import { localizeMessage } from '../i18n/messages.js'
import { formatAud } from '../domain/money.js'
import { selectionSummary } from '../domain/shoppingLists.js'
import {
  describeSyncStatus,
  discountPercent,
  isHalfPrice,
  PROMOTION_TYPE_LABELS,
  promotionEndLabel,
  savingsCents,
  SPECIAL_SORTS,
  specialSubtitle,
  specialToShoppingItem,
} from '../domain/supermarketSpecials.js'
import {
  shoppingRepository,
  subscribeToShoppingChanges,
} from '../repositories/shoppingRepository.js'
import { supermarketRepository } from '../repositories/supermarketRepository.js'
import { t } from '../i18n/index.js'
import './SupermarketSpecials.scoped.css'

export const SupermarketSpecials = component(
  (props, { emit }) => {
    const PAGE_SIZE = 20
    const keyword = ref('')
    const category = ref('')
    const halfPriceOnly = ref(false)
    const sort = ref('discount')
    const categories = ref([])
    const items = ref([])
    const total = ref(0)
    const page = ref(0)
    const today = ref('')
    const syncStatus = ref(null)
    const listItems = ref([])
    const loading = ref(false)
    const loadingMore = ref(false)
    const error = ref('')
    const addingIds = ref(new Set())
    const loaded = ref(false)

    const syncInfo = computed(() => describeSyncStatus(syncStatus.value))
    /** 已在清單裡的特價：promotionId → 清單品項，用來把「加入」換成數量控制 */
    const inList = computed(
      () =>
        new Map(
          listItems.value
            .filter((item) => item.promotionId)
            .map((item) => [item.promotionId, item]),
        ),
    )
    const summary = computed(() => selectionSummary(listItems.value))
    const hasMore = computed(() => items.value.length < total.value)
    const filtered = computed(() =>
      Boolean(keyword.value.trim() || category.value || halfPriceOnly.value),
    )

    let requestSeq = 0
    let searchTimer

    async function load({ append = false } = {}) {
      const seq = ++requestSeq
      const nextPage = append ? page.value + 1 : 0
      if (append) loadingMore.value = true
      else loading.value = true
      error.value = ''
      try {
        const result = await supermarketRepository.specials({
          keyword: keyword.value.trim(),
          category: category.value,
          halfPriceOnly: halfPriceOnly.value,
          sort: sort.value,
          page: nextPage,
          size: PAGE_SIZE,
        })
        if (seq !== requestSeq) return
        items.value = append ? [...items.value, ...result.items] : result.items
        total.value = result.total
        page.value = nextPage
        today.value = result.today
        loaded.value = true
      } catch (failure) {
        if (seq === requestSeq)
          error.value = localizeMessage(failure.message) || t('specials.loadFailed')
      } finally {
        if (seq === requestSeq) {
          loading.value = false
          loadingMore.value = false
        }
      }
    }

    async function loadCategories() {
      try {
        categories.value = await supermarketRepository.categories()
      } catch {
        categories.value = []
      }
    }

    async function loadStatus() {
      try {
        syncStatus.value = await supermarketRepository.status()
      } catch {
        syncStatus.value = null
      }
    }

    async function loadList() {
      try {
        listItems.value = (await shoppingRepository.active()).items
      } catch {
        // 清單讀不到時仍可瀏覽特價，只是不會顯示已加入的數量
      }
    }

    function refresh() {
      load()
      loadCategories()
      loadStatus()
      loadList()
    }

    let unsubscribe
    onMounted(() => {
      unsubscribe = subscribeToShoppingChanges(() => {
        if (props.active) loadList()
      })
      if (props.active) refresh()
    })
    onUnmounted(() => {
      clearTimeout(searchTimer)
      unsubscribe?.()
    })
    watch(
      () => props.active,
      (active) => {
        if (!active) return
        if (!loaded.value) refresh()
        else loadList()
      },
    )
    watch(keyword, () => {
      clearTimeout(searchTimer)
      searchTimer = setTimeout(() => load(), 300)
    })
    watch([category, halfPriceOnly, sort], () => load())

    function clearFilters() {
      keyword.value = ''
      category.value = ''
      halfPriceOnly.value = false
    }

    function markBusy(id, busy) {
      const next = new Set(addingIds.value)
      if (busy) next.add(id)
      else next.delete(id)
      addingIds.value = next
    }

    async function addToList(special) {
      if (addingIds.value.has(special.id)) return
      markBusy(special.id, true)
      try {
        await shoppingRepository.add(specialToShoppingItem(special, crypto.randomUUID()))
      } catch (failure) {
        showToast(localizeMessage(failure.message) || t('specials.addFailed'))
      } finally {
        markBusy(special.id, false)
      }
    }

    /** 數量 −／＋；減到 0 時從清單移除（已買過部分的不能減到已買數量以下） */
    async function changeQuantity(special, delta) {
      const item = inList.value.get(special.id)
      if (!item || addingIds.value.has(special.id)) return
      const next = item.quantity + delta
      if (next > 999) return
      if (next < Math.max(1, item.purchasedQuantity)) {
        if (item.purchasedQuantity > 0) {
          showToast(t('specials.cannotReduce'))
          return
        }
      }
      markBusy(special.id, true)
      try {
        if (next < 1) await shoppingRepository.remove(item.id)
        else await shoppingRepository.save({ ...item, quantity: next })
      } catch (failure) {
        showToast(localizeMessage(failure.message) || t('shopping.updateFailed'))
      } finally {
        markBusy(special.id, false)
      }
    }

    return () => (
      <section aria-label={t('specials.sectionAria')} className="specials">
        <header className="specials-head">
          <span className="specials-brand">Woolworths</span>
          <div className="specials-head__text">
            <strong>
              {t('shopping.weeklySpecials')}
              {Boolean(syncInfo.value.period) && <>· {syncInfo.value.period}</>}
            </strong>
            <small>
              {t('specials.regionPrices', { region: syncInfo.value.region || 'NSW' })}
              {Boolean(syncInfo.value.updated) && <>· {syncInfo.value.updated}</>}
            </small>
          </div>
        </header>
        {Boolean(syncInfo.value.warning) && (
          <p role="status" className="specials-notice is-warning">
            <Icon name="warning-o" /> {syncInfo.value.warning}
          </p>
        )}
        <div className="specials-filters app-page__card">
          <Search
            modelValue={keyword.value}
            onUpdateModelValue={(value) => {
              keyword.value = value
            }}
            placeholder={t('specials.searchPlaceholder')}
            maxlength="60"
            shape="round"
            aria-label={t('specials.searchAria')}
            className="specials-search"
          />
          <div role="group" aria-label={t('specials.filterAria')} className="specials-chips">
            <button
              type="button"
              aria-pressed={halfPriceOnly.value}
              onClick={() => {
                halfPriceOnly.value = !halfPriceOnly.value
              }}
              className={cx('specials-chip', { 'is-on': halfPriceOnly.value })}
            >
              {t('specials.halfPriceOnly')}
            </button>
            <label className="specials-select">
              <span className="sr-only">{t('specials.category')}</span>
              <select
                value={category.value ?? ''}
                onChange={(event) => {
                  category.value = event.target.value
                }}
                aria-label={t('specials.category')}
              >
                <option value="">{t('specials.allCategories')}</option>
                {each(categories.value, (name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="specials-select">
              <span className="sr-only">{t('specials.sort')}</span>
              <select
                value={sort.value ?? ''}
                onChange={(event) => {
                  sort.value = event.target.value
                }}
                aria-label={t('specials.sort')}
              >
                {each(SPECIAL_SORTS, (option) => (
                  <option key={option.id} value={option.id}>
                    {t(`specials.sorts.${option.id}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {loading.value && !items.value.length ? (
          <div aria-live="polite" className="specials-state">
            <Loading size="20" /> {t('specials.loading')}
          </div>
        ) : error.value ? (
          <div role="alert" className="specials-state specials-state--error">
            <p>{error.value}</p>
            <Button size="small" plain type="primary" onClick={refresh}>
              {t('common.refresh')}
            </Button>
          </div>
        ) : !items.value.length ? (
          <div className="specials-state">
            {filtered.value ? <p>{t('specials.noMatches')}</p> : <p>{t('specials.noData')}</p>}
            {Boolean(filtered.value) && (
              <Button size="small" plain type="primary" onClick={clearFilters}>
                {t('specials.clearFilters')}
              </Button>
            )}
          </div>
        ) : (
          <>
            <p className="specials-count">{t('specials.count', { count: total.value })}</p>
            <ul aria-busy={loading.value} className="specials-list">
              {each(items.value, (special) => (
                <li key={special.id} className="special-card app-page__card">
                  <div className="special-card__body">
                    <div className="special-card__tags">
                      {isHalfPrice(special) ? (
                        <span className="special-tag special-tag--half">
                          {t('specials.promo.HALF_PRICE')}
                        </span>
                      ) : (
                        <span className="special-tag">
                          {PROMOTION_TYPE_LABELS[special.promotionType]
                            ? t(`specials.promo.${special.promotionType}`)
                            : t('specials.promo.OTHER')}
                        </span>
                      )}
                      {Boolean(special.category) && (
                        <span className="special-card__category">{special.category}</span>
                      )}
                    </div>
                    <strong className="special-card__name">{special.name}</strong>
                    {Boolean(specialSubtitle(special)) && (
                      <span className="special-card__sub">{specialSubtitle(special)}</span>
                    )}
                    <div className="special-card__price">
                      <b>{formatAud(special.salePriceCents)}</b>
                      {Boolean(special.regularPriceCents) && (
                        <s>{formatAud(special.regularPriceCents)}</s>
                      )}
                      {savingsCents(special) ? (
                        <span className="special-card__save">
                          {t('specials.save', {
                            amount: formatAud(savingsCents(special)),
                            percent: discountPercent(special),
                          })}
                        </span>
                      ) : !special.regularPriceCents ? (
                        <span className="special-card__missing">
                          {t('specials.noRegularPrice')}
                        </span>
                      ) : null}
                    </div>
                    {Boolean(special.unitPriceText) && (
                      <span className="special-card__unit">{special.unitPriceText}</span>
                    )}
                    <span className="special-card__end">
                      {promotionEndLabel(special, today.value)}
                    </span>
                  </div>
                  {inList.value.has(special.id) ? (
                    <div
                      role="group"
                      aria-label={t('specials.quantityAria', { name: special.name })}
                      className="special-qty"
                    >
                      <button
                        type="button"
                        disabled={addingIds.value.has(special.id)}
                        aria-label={
                          inList.value.get(special.id).quantity > 1
                            ? t('specials.decrease')
                            : t('specials.removeFromList')
                        }
                        onClick={() => changeQuantity(special, -1)}
                      >
                        <Icon
                          name={inList.value.get(special.id).quantity > 1 ? 'minus' : 'delete-o'}
                        />
                      </button>
                      <span aria-live="polite">{inList.value.get(special.id).quantity}</span>
                      <button
                        type="button"
                        disabled={addingIds.value.has(special.id)}
                        aria-label={t('specials.increase')}
                        onClick={() => changeQuantity(special, 1)}
                      >
                        <Icon name="plus" />
                      </button>
                    </div>
                  ) : (
                    <Button
                      type="primary"
                      size="small"
                      icon="plus"
                      loading={addingIds.value.has(special.id)}
                      disabled={addingIds.value.has(special.id)}
                      aria-label={t('specials.addAria', { name: special.name })}
                      onClick={() => addToList(special)}
                      className="special-card__add"
                    >
                      {t('specials.add')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {Boolean(hasMore.value) && (
              <Button
                block
                plain
                type="primary"
                loading={loadingMore.value}
                onClick={() => load({ append: true })}
                className="specials-more"
              >
                {t('specials.loadMore')}
              </Button>
            )}
            <p className="specials-disclaimer">
              {t('specials.disclaimer', { region: syncInfo.value.region || 'NSW' })}
            </p>
          </>
        )}
        {Boolean(summary.value.count) && (
          <div role="region" aria-label={t('specials.selectedAria')} className="specials-cart">
            <div>
              <span>{t('specials.selectedCount', { count: summary.value.count })}</span>
              <strong>
                {t('shopping.estimateLine', { amount: formatAud(summary.value.estimatedCents) })}
              </strong>
            </div>
            <Button type="primary" size="small" onClick={() => emit('open-list')}>
              {t('specials.viewList')}
            </Button>
          </div>
        )}
      </section>
    )
  },
  { name: 'SupermarketSpecials', props: { active: false } },
)
