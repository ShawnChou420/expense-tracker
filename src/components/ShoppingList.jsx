import {
  bind,
  component,
  cx,
  each,
  onMounted,
  onUnmounted,
  prevent,
  shown,
  stop,
} from '../lib/component.js'
import { computed, nextTick, ref, watch } from '../lib/state.js'
import {
  ActionSheet,
  Button,
  Collapse,
  CollapseItem,
  Field,
  Icon,
  Popup,
  Radio,
  RadioGroup,
  Stepper,
  showConfirmDialog,
  showToast,
} from '../ui/index.js'
import { localizeMessage } from '../i18n/messages.js'
import {
  addPurchasedUnits,
  completeShoppingItem,
  createShoppingItem,
  getShoppingSections,
  reopenShoppingItem,
  SHOPPING_PRIORITIES,
  SHOPPING_STORES,
} from '../domain/shopping.js'
import {
  defaultPurchasedQuantities,
  estimateShoppingTotals,
  purchasedEstimate,
} from '../domain/shoppingLists.js'
import { dollarsToCents, formatCentsInput } from '../domain/money.js'
import { displayAud } from '../services/amountPrivacy.js'
import { formatLocalDate, parseLocalDate } from '../domain/date.js'
import {
  shoppingRepository,
  subscribeToShoppingChanges,
} from '../repositories/shoppingRepository.js'
import { authToken } from '../services/authSession.js'
import { SupermarketSpecials } from './SupermarketSpecials.jsx'
import { t } from '../i18n/index.js'
import './ShoppingList.scoped.css'

export const ShoppingList = component(
  (props, { emit }) => {
    const items = ref([])
    const listId = ref('')
    const pageTab = ref('LIST')
    const showComplete = ref(false)
    const completing = ref(false)
    const completeForm = ref({ amount: '', date: '' })
    /** 完成採買時確認的實際購買數量：品項 ID → 數量 */
    const completeQuantities = ref({})
    const amountEdited = ref(false)
    const loading = ref(false)
    const saving = ref(false)
    const busyId = ref('')
    const quickName = ref('')
    const quickField = ref(null)
    const isComposing = ref(false)
    const selectedBucket = ref('NOW')
    const showForm = ref(false)
    const showActions = ref(false)
    const showPartial = ref(false)
    const selectedId = ref('')
    const partialQuantity = ref(1)
    const completedOpenNow = ref([])
    const completedOpenLater = ref([])
    const completedOpen = computed({
      get: () =>
        selectedBucket.value === 'NOW' ? completedOpenNow.value : completedOpenLater.value,
      set: (value) => {
        if (selectedBucket.value === 'NOW') completedOpenNow.value = value
        else completedOpenLater.value = value
      },
    })
    const advancedOpen = ref([])
    const keyboardInset = ref(0)
    const visibleHeight = ref(0)
    const form = ref(emptyForm())
    const initialFormSnapshot = ref('')
    const hasUnsavedChanges = computed(
      () => JSON.stringify(form.value) !== initialFormSnapshot.value,
    )
    const undoCandidate = ref(null)
    const sections = computed(() => getShoppingSections(items.value))
    const totals = computed(() => estimateShoppingTotals(items.value))
    const nowItems = computed(() => items.value.filter((item) => item.bucket === 'NOW'))
    const confirmEstimate = computed(() =>
      purchasedEstimate(nowItems.value, completeQuantities.value),
    )
    const carryOverCount = computed(
      () =>
        items.value.filter((item) =>
          item.bucket === 'NOW'
            ? (completeQuantities.value[item.id] ?? 0) < item.quantity
            : item.purchasedQuantity < item.quantity,
        ).length,
    )
    watch(confirmEstimate, (estimate) => {
      if (showComplete.value && !amountEdited.value)
        completeForm.value.amount = estimate.cents ? formatCentsInput(estimate.cents) : ''
    })
    const pendingItems = computed(() =>
      selectedBucket.value === 'NOW' ? sections.value.now : sections.value.later,
    )
    const completedItems = computed(() =>
      selectedBucket.value === 'NOW' ? sections.value.completedNow : sections.value.completedLater,
    )
    const selectedItem = computed(() => items.value.find((item) => item.id === selectedId.value))
    const actionChoices = computed(() => {
      const item = selectedItem.value
      if (!item) return []
      return [
        ...(item.purchasedQuantity < item.quantity
          ? [{ name: t('shopping.partial'), id: 'partial' }]
          : []),
        {
          name: item.bucket === 'NOW' ? t('shopping.moveToLater') : t('shopping.moveToNow'),
          id: 'move',
        },
        { name: t('shopping.edit'), id: 'edit' },
        { name: t('common.delete'), id: 'delete', color: 'var(--color-expense)' },
      ]
    })
    const advancedSummary = computed(() => {
      const details = []
      if (form.value.priority !== 'NORMAL') details.push(priorityLabel(form.value.priority))
      if (form.value.bucket === 'LATER') details.push(t('shopping.buyLater'))
      if (form.value.store !== 'ANY') details.push(storeLabel(form.value.store))
      if (form.value.note) details.push(t('shopping.hasNote'))
      return details.join(' · ') || t('common.optional')
    })

    function emptyForm(bucket = 'NOW') {
      return {
        id: '',
        name: '',
        quantity: 1,
        purchasedQuantity: 0,
        unit: t('shopping.defaultUnit'),
        priority: 'NORMAL',
        bucket,
        store: 'ANY',
        note: '',
        promotionId: null,
        packageSize: null,
        estimatedUnitPriceCents: null,
        actualUnitPriceCents: null,
        priceInput: '',
      }
    }

    function toFormValue(item) {
      return {
        ...item,
        priceInput:
          item.estimatedUnitPriceCents === null
            ? ''
            : formatCentsInput(item.estimatedUnitPriceCents),
      }
    }

    function fromFormValue(value) {
      const { priceInput, ...item } = value
      const text = String(priceInput ?? '').trim()
      const cents = text === '' ? null : dollarsToCents(text)
      if (text !== '' && cents === null) throw new Error(t('shopping.invalidPrice'))
      return { ...item, estimatedUnitPriceCents: cents }
    }

    function priceLine(item) {
      if (item.estimatedUnitPriceCents === null) return ''
      const quantity = item.quantity - item.purchasedQuantity
      return quantity > 1
        ? `${displayAud(item.estimatedUnitPriceCents)} × ${quantity}`
        : displayAud(item.estimatedUnitPriceCents)
    }

    function priorityLabel(priority) {
      return SHOPPING_PRIORITIES.some((option) => option.id === priority)
        ? t(`shopping.priorities.${priority}`)
        : t('shopping.priorities.NORMAL')
    }

    function storeLabel(store) {
      if (store === 'ANY' || store === 'OTHER') return t(`shopping.stores.${store}`)
      return (
        SHOPPING_STORES.find((option) => option.id === store)?.label || t('shopping.stores.ANY')
      )
    }

    function updateViewport() {
      const viewport = window.visualViewport
      if (!viewport) return
      keyboardInset.value = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      visibleHeight.value = viewport.height
    }

    async function refresh() {
      const identity = authToken.value
      loading.value = true
      try {
        const list = await shoppingRepository.active()
        if (identity === authToken.value) {
          items.value = list.items
          listId.value = list.id
        }
      } catch (error) {
        showToast(localizeMessage(error.message) || t('shopping.loadFailed'))
      } finally {
        loading.value = false
      }
    }

    let unsubscribe
    let suppressSubmit = false
    let compositionTimer
    let undoTimer
    onMounted(() => {
      unsubscribe = subscribeToShoppingChanges(() => {
        if (props.active) refresh()
      })
      window.visualViewport?.addEventListener('resize', updateViewport)
      window.visualViewport?.addEventListener('scroll', updateViewport)
      updateViewport()
      if (props.active) refresh()
    })
    onUnmounted(() => {
      unsubscribe?.()
      window.visualViewport?.removeEventListener('resize', updateViewport)
      window.visualViewport?.removeEventListener('scroll', updateViewport)
      clearTimeout(compositionTimer)
      clearTimeout(undoTimer)
    })
    watch(
      () => props.active,
      (active) => {
        if (active) refresh()
      },
    )
    watch(authToken, () => {
      items.value = []
      if (props.active) refresh()
    })

    function onQuickKeydown(event) {
      if (
        event.key === 'Enter' &&
        (event.isComposing || isComposing.value || event.keyCode === 229)
      ) {
        suppressSubmit = true
        clearTimeout(compositionTimer)
        compositionTimer = setTimeout(() => {
          suppressSubmit = false
        }, 0)
      }
    }

    async function quickAdd() {
      if (suppressSubmit || isComposing.value || saving.value || !quickName.value.trim()) return
      saving.value = true
      try {
        await shoppingRepository.add(
          createShoppingItem({
            ...fromFormValue(emptyForm(selectedBucket.value)),
            id: crypto.randomUUID(),
            name: quickName.value,
          }),
        )
        quickName.value = ''
        await nextTick()
        if (props.active) quickField.value?.focus?.()
      } catch (error) {
        showToast(localizeMessage(error.message) || t('shopping.addFailed'))
      } finally {
        saving.value = false
      }
    }

    function openEditor(item = null) {
      form.value = item ? toFormValue(item) : emptyForm(selectedBucket.value)
      initialFormSnapshot.value = JSON.stringify(form.value)
      advancedOpen.value = []
      showActions.value = false
      showForm.value = true
    }

    async function requestCloseEditor() {
      if (saving.value || busyId.value) return
      if (hasUnsavedChanges.value) {
        try {
          await showConfirmDialog({
            title: t('common.unsavedChangesTitle'),
            message: t('common.unsavedChangesBody'),
            confirmButtonText: t('common.discard'),
          })
        } catch {
          return
        }
      }
      showForm.value = false
    }

    function onFormVisibilityChange(visible) {
      if (!visible) requestCloseEditor()
    }

    function clearUndo() {
      clearTimeout(undoTimer)
      undoCandidate.value = null
    }

    async function saveItem() {
      if (saving.value) return
      saving.value = true
      try {
        const record = createShoppingItem({
          ...fromFormValue(form.value),
          id: form.value.id || crypto.randomUUID(),
        })
        if (form.value.id) await shoppingRepository.save(record)
        else await shoppingRepository.add(record)
        if (undoCandidate.value?.id === record.id) clearUndo()
        showForm.value = false
        showToast(form.value.id ? t('shopping.updated') : t('shopping.addedToList'))
      } catch (error) {
        showToast(localizeMessage(error.message) || t('errors.saveFailed'))
      } finally {
        saving.value = false
      }
    }

    async function updatePurchased(item, nextItem) {
      if (busyId.value) return false
      busyId.value = item.id
      try {
        await shoppingRepository.save(nextItem)
        return true
      } catch (error) {
        showToast(localizeMessage(error.message) || t('shopping.updateFailed'))
        return false
      } finally {
        busyId.value = ''
      }
    }

    async function toggleComplete(item) {
      const completed = item.purchasedQuantity === item.quantity
      if (completed) {
        if (
          (await updatePurchased(item, reopenShoppingItem(item))) &&
          undoCandidate.value?.id === item.id
        )
          clearUndo()
        return
      }
      const next = completeShoppingItem(item)
      if (await updatePurchased(item, next)) {
        clearUndo()
        undoCandidate.value = {
          id: item.id,
          name: item.name,
          previous: item,
          completed: next,
        }
        undoTimer = setTimeout(clearUndo, 6000)
      }
    }

    async function undoComplete() {
      const candidate = undoCandidate.value
      if (candidate && (await updatePurchased(candidate.completed, candidate.previous))) clearUndo()
    }

    async function buyPartial() {
      const item = selectedItem.value
      if (!item || busyId.value) return
      try {
        if (await updatePurchased(item, addPurchasedUnits(item, partialQuantity.value)))
          showPartial.value = false
      } catch (error) {
        showToast(localizeMessage(error.message) || t('shopping.invalidQuantity'))
      }
    }

    async function moveToBucket(item) {
      if (busyId.value) return
      busyId.value = item.id
      try {
        await shoppingRepository.save(
          createShoppingItem({
            ...item,
            bucket: item.bucket === 'NOW' ? 'LATER' : 'NOW',
          }),
        )
        if (undoCandidate.value?.id === item.id) clearUndo()
      } catch (error) {
        showToast(localizeMessage(error.message) || t('shopping.updateFailed'))
      } finally {
        busyId.value = ''
      }
    }

    async function removeItem(item) {
      if (!item || saving.value || busyId.value) return
      try {
        await showConfirmDialog({
          title: t('shopping.deleteTitle'),
          message: t('shopping.deleteMessage', { name: item.name }),
        })
        busyId.value = item.id
        await shoppingRepository.remove(item.id)
        if (undoCandidate.value?.id === item.id) clearUndo()
        if (form.value.id === item.id) showForm.value = false
        showToast(t('shopping.deleted'))
      } catch (error) {
        if (error !== 'cancel')
          showToast(localizeMessage(error.message) || t('shopping.deleteFailed'))
      } finally {
        busyId.value = ''
      }
    }

    function openActions(item) {
      selectedId.value = item.id
      showActions.value = true
    }

    function onActionSelect(action) {
      const item = selectedItem.value
      showActions.value = false
      if (!item) return
      if (action.id === 'partial') {
        partialQuantity.value = 1
        showPartial.value = true
      } else if (action.id === 'move') moveToBucket(item)
      else if (action.id === 'edit') openEditor(item)
      else if (action.id === 'delete') removeItem(item)
    }

    function openComplete() {
      if (!nowItems.value.length) {
        showToast(t('shopping.emptyNow'))
        return
      }
      completeQuantities.value = defaultPurchasedQuantities(items.value)
      amountEdited.value = false
      const estimate = purchasedEstimate(nowItems.value, completeQuantities.value)
      completeForm.value = {
        amount: estimate.cents ? formatCentsInput(estimate.cents) : '',
        date: formatLocalDate(new Date()),
      }
      showComplete.value = true
    }

    async function confirmComplete() {
      if (completing.value) return
      const amountCents = dollarsToCents(completeForm.value.amount)
      if (!amountCents) {
        showToast(t('shopping.enterSpent'))
        return
      }
      if (!parseLocalDate(completeForm.value.date)) {
        showToast(t('errors.invalidDate'))
        return
      }
      const itemCount = confirmEstimate.value.count
      if (!itemCount) {
        showToast(t('shopping.atLeastOne'))
        return
      }
      completing.value = true
      try {
        // 先把確認後的實際購買數量存回清單，再完成（完成時以清單上的已買數量為準）
        for (const item of nowItems.value) {
          const quantity = completeQuantities.value[item.id] ?? 0
          if (quantity !== item.purchasedQuantity)
            await shoppingRepository.save({ ...item, purchasedQuantity: quantity })
        }
        const result = await shoppingRepository.complete({
          listId: listId.value,
          date: completeForm.value.date,
          amountCents,
          itemCount,
        })
        showComplete.value = false
        clearUndo()
        showToast(
          result.alreadyCompleted ? t('shopping.alreadyCompleted') : t('shopping.loggedExpense'),
        )
      } catch (error) {
        showToast(localizeMessage(error.message) || t('shopping.completeFailed'))
      } finally {
        completing.value = false
      }
    }

    return () => (
      <main className="shopping-page app-page">
        <header className="app-page__header shopping-header">
          <h1>{t('shopping.pageTitle')}</h1>
          {pageTab.value === 'LIST' && (
            <span className="shopping-count">
              {t('shopping.toBuyCount', { count: sections.value.remainingCount })}
            </span>
          )}
        </header>
        <div role="tablist" aria-label={t('shopping.pageTabsAria')} className="shopping-page-tabs">
          <button
            type="button"
            role="tab"
            aria-selected={pageTab.value === 'LIST'}
            onClick={() => {
              pageTab.value = 'LIST'
            }}
            className={cx({ 'is-selected': pageTab.value === 'LIST' })}
          >
            {t('shopping.myList')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={pageTab.value === 'SPECIALS'}
            onClick={() => {
              pageTab.value = 'SPECIALS'
            }}
            className={cx({ 'is-selected': pageTab.value === 'SPECIALS' })}
          >
            {t('shopping.weeklySpecials')}
          </button>
        </div>
        <SupermarketSpecials
          active={props.active && pageTab.value === 'SPECIALS'}
          onOpenList={() => {
            pageTab.value = 'LIST'
          }}
          style={shown(pageTab.value === 'SPECIALS')}
        />
        <div style={shown(pageTab.value === 'LIST')}>
          <section aria-label={t('shopping.quickAddAria')} className="shopping-add app-page__card">
            <form
              onSubmit={prevent(quickAdd)}
              onCompositionStartCapture={() => {
                isComposing.value = true
              }}
              onCompositionEndCapture={() => {
                isComposing.value = false
              }}
              onKeyDownCapture={onQuickKeydown}
              className="shopping-add__form"
            >
              <Field
                ref={bind(quickField)}
                modelValue={quickName.value}
                onUpdateModelValue={(value) => {
                  quickName.value = value
                }}
                placeholder={t('shopping.addPlaceholder')}
                maxlength="120"
                clearable
                className="shopping-add__input"
              />
              <Button
                nativeType="submit"
                type="primary"
                loading={saving.value}
                disabled={saving.value || !quickName.value.trim()}
              >
                {t('shopping.add')}
              </Button>
            </form>
            <button type="button" onClick={() => openEditor()} className="shopping-add__details">
              {t('shopping.moreSettings')} <Icon name="arrow" />
            </button>
          </section>
          <div role="tablist" aria-label={t('shopping.bucketsAria')} className="shopping-tabs">
            <button
              type="button"
              id="shopping-tab-now"
              role="tab"
              aria-controls="shopping-list-panel"
              aria-selected={selectedBucket.value === 'NOW'}
              onClick={() => {
                selectedBucket.value = 'NOW'
              }}
              className={cx({ 'is-selected': selectedBucket.value === 'NOW' })}
            >
              {t('shopping.buyNow')} <span>{sections.value.now.length}</span>
            </button>
            <button
              type="button"
              id="shopping-tab-later"
              role="tab"
              aria-controls="shopping-list-panel"
              aria-selected={selectedBucket.value === 'LATER'}
              onClick={() => {
                selectedBucket.value = 'LATER'
              }}
              className={cx({ 'is-selected': selectedBucket.value === 'LATER' })}
            >
              {t('shopping.buyLater')} <span>{sections.value.later.length}</span>
            </button>
          </div>
          <section
            id="shopping-list-panel"
            role="tabpanel"
            aria-labelledby={
              selectedBucket.value === 'NOW' ? 'shopping-tab-now' : 'shopping-tab-later'
            }
            aria-live="polite"
            className="shopping-list"
          >
            {loading.value ? (
              <p className="shopping-empty">{t('shopping.loadingList')}</p>
            ) : !pendingItems.value.length ? (
              <p className="shopping-empty">
                {selectedBucket.value === 'NOW' ? t('shopping.nowEmpty') : t('shopping.laterEmpty')}
              </p>
            ) : (
              <div className="shopping-list__rows app-page__card">
                {each(pendingItems.value, (item) => (
                  <article key={item.id} className="shopping-row">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked="false"
                      aria-label={t('shopping.completeRemainingAria', {
                        name: item.name,
                        count: item.quantity - item.purchasedQuantity,
                        unit: item.unit,
                      })}
                      disabled={Boolean(busyId.value)}
                      onClick={stop(() => toggleComplete(item))}
                      className="shopping-check"
                    >
                      <Icon name="success" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(item)}
                      className="shopping-row__body"
                    >
                      <strong>{item.name}</strong>
                      {Boolean(
                        item.purchasedQuantity ||
                        item.priority === 'HIGH' ||
                        item.store !== 'ANY' ||
                        item.promotionId ||
                        item.packageSize ||
                        item.estimatedUnitPriceCents !== null,
                      ) && (
                        <span className="shopping-row__meta">
                          {Boolean(item.promotionId) && (
                            <span className="shopping-tag shopping-tag--special">
                              {t('shopping.special')}
                            </span>
                          )}
                          {item.priority === 'HIGH' && (
                            <span className="shopping-tag shopping-tag--urgent">
                              {t('shopping.urgent')}
                            </span>
                          )}
                          {Boolean(item.packageSize) && <span>{item.packageSize}</span>}
                          {Boolean(priceLine(item)) && (
                            <span className="shopping-row__price">{priceLine(item)}</span>
                          )}
                          {item.store !== 'ANY' && (
                            <span className="shopping-tag">{storeLabel(item.store)}</span>
                          )}
                          {Boolean(item.purchasedQuantity) && (
                            <span>
                              {t('shopping.boughtProgress', {
                                bought: item.purchasedQuantity,
                                total: item.quantity,
                                left: item.quantity - item.purchasedQuantity,
                              })}
                            </span>
                          )}
                        </span>
                      )}
                    </button>
                    <span className="shopping-row__remaining">
                      {item.quantity - item.purchasedQuantity} {item.unit}
                    </span>
                    <button
                      type="button"
                      aria-label={t('shopping.moreActionsAria', { name: item.name })}
                      disabled={Boolean(busyId.value)}
                      onClick={stop(() => openActions(item))}
                      className="shopping-more"
                    >
                      <Icon name="ellipsis" />
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>
          {Boolean(undoCandidate.value) && (
            <div role="status" className="shopping-undo">
              <span>{t('shopping.itemCompleted', { name: undoCandidate.value.name })}</span>
              <button type="button" disabled={Boolean(busyId.value)} onClick={undoComplete}>
                {t('shopping.undo')}
              </button>
            </div>
          )}
          {Boolean(completedItems.value.length) && (
            <Collapse
              modelValue={completedOpen.value}
              onUpdateModelValue={(value) => {
                completedOpen.value = value
              }}
              className="shopping-completed"
            >
              {(group) => (
                <>
                  <CollapseItem
                    group={group}
                    name="completed"
                    title={t('shopping.completedCount', { count: completedItems.value.length })}
                  >
                    {each(completedItems.value, (item) => (
                      <div key={item.id} className="shopping-row shopping-row--done">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked="true"
                          aria-label={t('shopping.uncompleteAria', { name: item.name })}
                          disabled={Boolean(busyId.value)}
                          onClick={stop(() => toggleComplete(item))}
                          className="shopping-check is-checked"
                        >
                          <Icon name="success" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditor(item)}
                          className="shopping-row__body"
                        >
                          <strong>{item.name}</strong>
                        </button>
                        <span className="shopping-row__remaining">
                          {item.quantity} {item.unit}
                        </span>
                        <button
                          type="button"
                          aria-label={t('shopping.moreActionsAria', { name: item.name })}
                          disabled={Boolean(busyId.value)}
                          onClick={stop(() => openActions(item))}
                          className="shopping-more"
                        >
                          <Icon name="ellipsis" />
                        </button>
                      </div>
                    ))}
                  </CollapseItem>
                </>
              )}
            </Collapse>
          )}
          <div className="shopping-expense">
            <span>{t('shopping.noAutoExpense')}</span>
            <button type="button" onClick={() => emit('navigate', 'expenses')}>
              {t('shopping.viewExpenses')} <Icon name="arrow" />
            </button>
          </div>
          <div role="region" aria-label={t('shopping.estimateAria')} className="shopping-total">
            <div className="shopping-total__numbers">
              <span>{t('shopping.thisEstimate')}</span>
              <strong>{displayAud(totals.value.estimatedCents)}</strong>
              {totals.value.unpricedCount ? (
                <small>{t('shopping.unpricedCount', { count: totals.value.unpricedCount })}</small>
              ) : totals.value.purchasedCount ? (
                <small>
                  {t('shopping.boughtSummary', {
                    count: totals.value.purchasedCount,
                    amount: displayAud(totals.value.purchasedCents),
                  })}
                </small>
              ) : null}
            </div>
            <Button
              type="primary"
              disabled={!nowItems.value.length || completing.value}
              onClick={openComplete}
              className="shopping-total__done"
            >
              {t('shopping.finish')}
            </Button>
          </div>
        </div>
        <ActionSheet
          show={showActions.value}
          onUpdateShow={(value) => {
            showActions.value = value
          }}
          actions={actionChoices.value}
          cancelText={t('common.cancel')}
          closeOnClickAction
          safeAreaInsetBottom
          onSelect={onActionSelect}
        />
        <Popup
          show={showPartial.value}
          onUpdateShow={(value) => {
            showPartial.value = value
          }}
          position="bottom"
          round
          className="shopping-popup"
          style={{ bottom: `${keyboardInset.value}px` }}
        >
          {Boolean(selectedItem.value) && (
            <div className="shopping-short-sheet">
              <h2>{t('shopping.partial')}</h2>
              <p>
                {t('shopping.partialRemaining', {
                  name: selectedItem.value.name,
                  left: selectedItem.value.quantity - selectedItem.value.purchasedQuantity,
                  unit: selectedItem.value.unit,
                })}
              </p>
              <Stepper
                modelValue={partialQuantity.value}
                onUpdateModelValue={(value) => {
                  partialQuantity.value = value
                }}
                min="1"
                max={selectedItem.value.quantity - selectedItem.value.purchasedQuantity}
              />
              <Button
                block
                type="primary"
                loading={busyId.value === selectedItem.value.id}
                onClick={buyPartial}
              >
                {t('shopping.recordPartial')}
              </Button>
            </div>
          )}
        </Popup>
        <Popup
          show={showForm.value}
          position="bottom"
          round
          closeOnClickOverlay={false}
          onUpdateShow={onFormVisibilityChange}
          className="shopping-popup"
          style={{ bottom: `${keyboardInset.value}px` }}
        >
          <form
            onSubmit={prevent(saveItem)}
            className="shopping-sheet"
            style={
              visibleHeight.value
                ? { maxHeight: `${Math.max(120, visibleHeight.value - 12)}px` }
                : null
            }
          >
            <div className="shopping-sheet__header">
              <h2>{form.value.id ? t('shopping.editItem') : t('shopping.newItem')}</h2>
              <button
                type="button"
                aria-label={t('shopping.closeEditorAria')}
                onClick={requestCloseEditor}
              >
                <Icon name="cross" />
              </button>
            </div>
            <Field
              modelValue={form.value.name}
              onUpdateModelValue={(value) => {
                form.value.name = value
              }}
              label={t('shopping.itemName')}
              placeholder={t('shopping.itemPlaceholder')}
              maxlength={form.value.promotionId ? 200 : 120}
              required
            />
            <div className="shopping-sheet__quantity">
              <label>{t('shopping.quantity')}</label>
              <Stepper
                modelValue={form.value.quantity}
                onUpdateModelValue={(value) => {
                  form.value.quantity = value
                }}
                min="1"
                max="999"
              />
              <Field
                modelValue={form.value.unit}
                onUpdateModelValue={(value) => {
                  form.value.unit = value
                }}
                aria-label={t('shopping.unit')}
                maxlength="20"
                placeholder={t('shopping.unit')}
                className="shopping-sheet__unit"
              />
            </div>
            <Field
              modelValue={form.value.priceInput}
              onUpdateModelValue={(value) => {
                form.value.priceInput = value
              }}
              label={t('shopping.estimatedPrice')}
              type="number"
              inputmode="decimal"
              placeholder={t('shopping.pricePlaceholder')}
              disabled={Boolean(form.value.promotionId)}
              slots={{ 'left-icon': () => <>$</> }}
            />
            {Boolean(form.value.promotionId) && (
              <p className="shopping-sheet__hint">
                {t('shopping.specialPriceNote', {
                  size: form.value.packageSize ? `（${form.value.packageSize}）` : '',
                })}
              </p>
            )}
            {Boolean(form.value.purchasedQuantity) && (
              <p className="shopping-sheet__hint">
                {t('shopping.boughtMinimum', {
                  count: form.value.purchasedQuantity,
                  unit: form.value.unit,
                })}
              </p>
            )}
            <Collapse
              modelValue={advancedOpen.value}
              onUpdateModelValue={(value) => {
                advancedOpen.value = value
              }}
              className="shopping-sheet__advanced"
            >
              {(group) => (
                <>
                  <CollapseItem
                    group={group}
                    name="settings"
                    title={t('shopping.advanced')}
                    value={advancedSummary.value}
                  >
                    <div className="shopping-sheet__group">
                      <strong>{t('shopping.priority')}</strong>
                      <RadioGroup
                        modelValue={form.value.priority}
                        onUpdateModelValue={(value) => {
                          form.value.priority = value
                        }}
                        direction="horizontal"
                      >
                        {(group) => (
                          <>
                            {each(SHOPPING_PRIORITIES, (option) => (
                              <Radio group={group} key={option.id} name={option.id}>
                                {t(`shopping.priorities.${option.id}`)}
                              </Radio>
                            ))}
                          </>
                        )}
                      </RadioGroup>
                    </div>
                    <div className="shopping-sheet__group">
                      <strong>{t('shopping.bucketsAria')}</strong>
                      <RadioGroup
                        modelValue={form.value.bucket}
                        onUpdateModelValue={(value) => {
                          form.value.bucket = value
                        }}
                        direction="horizontal"
                      >
                        {(group) => (
                          <>
                            <Radio group={group} name="NOW">
                              {t('shopping.buyNow')}
                            </Radio>
                            <Radio group={group} name="LATER">
                              {t('shopping.buyLater')}
                            </Radio>
                          </>
                        )}
                      </RadioGroup>
                    </div>
                    <div className="shopping-sheet__group">
                      <strong>{t('shopping.preferredStore')}</strong>
                      <RadioGroup
                        modelValue={form.value.store}
                        onUpdateModelValue={(value) => {
                          form.value.store = value
                        }}
                        direction="horizontal"
                        className="shopping-sheet__stores"
                      >
                        {(group) => (
                          <>
                            {each(SHOPPING_STORES, (option) => (
                              <Radio group={group} key={option.id} name={option.id}>
                                {storeLabel(option.id)}
                              </Radio>
                            ))}
                          </>
                        )}
                      </RadioGroup>
                    </div>
                    <Field
                      modelValue={form.value.note}
                      onUpdateModelValue={(value) => {
                        form.value.note = value
                      }}
                      label={t('common.note')}
                      type="textarea"
                      rows={2}
                      autosize
                      maxlength="240"
                      placeholder={t('shopping.notePlaceholder')}
                    />
                  </CollapseItem>
                </>
              )}
            </Collapse>
            <div className="shopping-sheet__actions">
              <Button block type="primary" nativeType="submit" loading={saving.value}>
                {t('shopping.saveItem')}
              </Button>
              {Boolean(form.value.id) && (
                <button
                  type="button"
                  disabled={saving.value || Boolean(busyId.value)}
                  onClick={() => removeItem(form.value)}
                  className="shopping-sheet__delete"
                >
                  {t('shopping.deleteItem')}
                </button>
              )}
            </div>
          </form>
        </Popup>
        <Popup
          show={showComplete.value}
          onUpdateShow={(value) => {
            showComplete.value = value
          }}
          position="bottom"
          round
          closeOnClickOverlay={!completing.value}
          className="shopping-popup"
          style={{ bottom: `${keyboardInset.value}px` }}
        >
          <form onSubmit={prevent(confirmComplete)} className="shopping-sheet">
            <div className="shopping-sheet__header">
              <h2>{t('shopping.finish')}</h2>
              <button
                type="button"
                aria-label={t('shopping.closeFinishAria')}
                disabled={completing.value}
                onClick={() => {
                  showComplete.value = false
                }}
              >
                <Icon name="cross" />
              </button>
            </div>
            <p className="shopping-sheet__hint">{t('shopping.confirmQuantities')}</p>
            <ul className="shopping-receipt">
              {each(nowItems.value, (item) => (
                <li key={item.id}>
                  <span>
                    {item.name}{' '}
                    {item.estimatedUnitPriceCents !== null && (
                      <small>{displayAud(item.estimatedUnitPriceCents)}</small>
                    )}
                  </span>
                  <Stepper
                    modelValue={completeQuantities.value[item.id]}
                    onUpdateModelValue={(value) => {
                      completeQuantities.value[item.id] = value
                    }}
                    min={0}
                    max={item.quantity}
                    integer
                    buttonSize="28"
                    aria-label={t('shopping.boughtQuantityAria', { name: item.name })}
                  />
                </li>
              ))}
            </ul>
            <p className="shopping-sheet__hint">
              {t('shopping.estimateLine', { amount: displayAud(confirmEstimate.value.cents) })}{' '}
              {Boolean(confirmEstimate.value.unpriced) && (
                <>{t('shopping.unpricedNote', { count: confirmEstimate.value.unpriced })}</>
              )}
              {t('shopping.fillFromReceipt')}
            </p>
            <Field
              modelValue={completeForm.value.amount}
              onUpdateModelValue={(value) => {
                completeForm.value.amount = value
                amountEdited.value = true
              }}
              label={t('shopping.actualSpent')}
              type="number"
              inputmode="decimal"
              placeholder={t('shopping.spentPlaceholder')}
              required
              slots={{ 'left-icon': () => <>$</> }}
            />
            <Field
              modelValue={completeForm.value.date}
              onUpdateModelValue={(value) => {
                completeForm.value.date = value
              }}
              label={t('common.date')}
              type="date"
              required
            />
            {Boolean(carryOverCount.value) && (
              <p className="shopping-sheet__hint">
                {t('shopping.carryOver', { count: carryOverCount.value })}
              </p>
            )}
            <div className="shopping-sheet__actions">
              <Button block type="primary" nativeType="submit" loading={completing.value}>
                {t('shopping.logExpense')}
              </Button>
            </div>
          </form>
        </Popup>
      </main>
    )
  },
  { name: 'ShoppingList', props: { active: false } },
)
