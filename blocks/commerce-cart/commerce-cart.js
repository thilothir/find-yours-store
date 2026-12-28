import { events } from '@dropins/tools/event-bus.js';
import { render as provider } from '@dropins/storefront-cart/render.js';
import * as Cart from '@dropins/storefront-cart/api.js';
import { h } from '@dropins/tools/preact.js';
import {
  InLineAlert,
  Icon,
  Button,
  provider as UI,
} from '@dropins/tools/components.js';

// Dropin Containers
import CartSummaryList from '@dropins/storefront-cart/containers/CartSummaryList.js';
import OrderSummary from '@dropins/storefront-cart/containers/OrderSummary.js';
import EstimateShipping from '@dropins/storefront-cart/containers/EstimateShipping.js';
import Coupons from '@dropins/storefront-cart/containers/Coupons.js';
import GiftCards from '@dropins/storefront-cart/containers/GiftCards.js';
import GiftOptions from '@dropins/storefront-cart/containers/GiftOptions.js';
import { render as wishlistRender } from '@dropins/storefront-wishlist/render.js';
import { WishlistToggle } from '@dropins/storefront-wishlist/containers/WishlistToggle.js';
import { WishlistAlert } from '@dropins/storefront-wishlist/containers/WishlistAlert.js';
import { tryRenderAemAssetsImage } from '@dropins/tools/lib/aem/assets.js';

// API
import { publishShoppingCartViewEvent } from '@dropins/storefront-cart/api.js';

// Modal and Mini PDP
import createMiniPDP from '../../scripts/components/commerce-mini-pdp/commerce-mini-pdp.js';
import createModal from '../modal/modal.js';

// Initializers
import '../../scripts/initializers/cart.js';
import '../../scripts/initializers/wishlist.js';

import { readBlockConfig } from '../../scripts/aem.js';
import {
  fetchPlaceholders,
  rootLink,
  getProductLink,
  renderCartItemPromotions,
} from '../../scripts/commerce.js';

const FREE_SHIPPING_THRESHOLD = 50;

const parseCurrency = (text) => {
  const value = text?.match(/-?\d[\d,.]*(?:\.\d+)?/)?.[0];
  return value ? Number(value.replace(/,/g, '')) : null;
};

const findSummaryRow = (container, label) => {
  const labelElements = [...container.querySelectorAll('*')]
    .filter((element) => (
      element.children.length === 0
      && (
        element.textContent?.trim() === label
        || (label === 'Estimated Shipping'
          && element.textContent?.trim().startsWith(label))
      )
    ));

  return labelElements.map((labelElement) => {
    let candidate = labelElement;
    while (candidate?.parentElement && container.contains(candidate)) {
      const amounts = [...candidate.querySelectorAll('*')].filter((element) => (
        element.children.length === 0
        && parseCurrency(element.textContent) !== null
        && /^[€$£]\s*-?[\d,.]+(?:\.\d+)?$/.test(element.textContent?.trim() || '')
      ));
      if (candidate.textContent?.includes(label) && amounts.length > 0) {
        return candidate;
      }
      candidate = candidate.parentElement;
    }
    return null;
  }).find(Boolean) || null;
};

const findAmountElement = (row) => [...row.querySelectorAll('*')]
  .filter((element) => {
    if (element.children.length !== 0) return false;
    const text = element.textContent?.trim() || '';
    return /^[€$£]\s*-?[\d,.]+(?:\.\d+)?$/.test(text)
      || /^-?[\d,.]+(?:\.\d+)?\s*[€$£]$/.test(text);
  })
  .at(-1);

const findShippingDisplayElement = (row) => {
  if (!row) return null;
  const amountElement = findAmountElement(row);
  if (amountElement) return amountElement;

  return [...row.querySelectorAll('*')]
    .find((element) => (
      element.children.length === 0
      && element.textContent?.trim() === 'Free'
    )) || null;
};

const applyFreeShippingToCartSummary = ($summary, cartData) => {
  const subtotalFromData = cartData?.subtotal?.excludingTax?.value
    ?? cartData?.subtotal?.includingTax?.value;
  const subtotalRow = findSummaryRow($summary, 'Subtotal');
  const subtotalAmountElement = subtotalRow ? findAmountElement(subtotalRow) : null;
  const subtotalText = subtotalAmountElement?.textContent;
  const domSubtotal = parseCurrency(subtotalText);
  let subtotal = domSubtotal;
  if (subtotal === null
    && subtotalFromData !== undefined
    && subtotalFromData !== null
    && Number.isFinite(Number(subtotalFromData))) {
    subtotal = Number(subtotalFromData);
  }
  const qualifies = subtotal !== null && subtotal >= FREE_SHIPPING_THRESHOLD;

  const shippingRow = $summary.querySelector('.cart-order-summary__shipping');
  const totalRow = $summary.querySelector('.cart-order-summary__total');
  const shippingAmountElement = findShippingDisplayElement(shippingRow);
  const totalAmountElement = totalRow ? findAmountElement(totalRow) : null;

  if (!qualifies) {
    if (
      $summary.dataset.freeShippingOriginal
      && shippingAmountElement?.textContent === 'Free'
    ) {
      shippingAmountElement.textContent = $summary.dataset.freeShippingOriginal;
      delete $summary.dataset.freeShippingOriginal;
    }
    if (
      $summary.dataset.freeShippingTotalOriginal
      && totalAmountElement
      && $summary.dataset.freeShippingAdjustedTotal
      && parseCurrency(totalAmountElement.textContent)
        === parseCurrency($summary.dataset.freeShippingAdjustedTotal)
    ) {
      totalAmountElement.textContent = $summary.dataset.freeShippingTotalOriginal;
      delete $summary.dataset.freeShippingTotalOriginal;
      delete $summary.dataset.freeShippingAdjustedTotal;
    }
    if (shippingAmountElement?.textContent !== 'Free') {
      delete $summary.dataset.freeShippingOriginal;
    }
    if (
      totalAmountElement
      && parseCurrency(totalAmountElement.textContent)
        !== parseCurrency($summary.dataset.freeShippingAdjustedTotal)
    ) {
      delete $summary.dataset.freeShippingTotalOriginal;
      delete $summary.dataset.freeShippingAdjustedTotal;
    }
    return;
  }

  if (shippingAmountElement) {
    const shippingAmount = parseCurrency(shippingAmountElement.textContent);
    if (shippingAmountElement.textContent !== 'Free' && shippingAmount !== null) {
      $summary.dataset.freeShippingOriginal = shippingAmountElement.textContent;
      shippingAmountElement.textContent = 'Free';

      if (totalAmountElement) {
        const totalAmount = parseCurrency(totalAmountElement.textContent);
        if (totalAmount !== null) {
          const currencySymbol = totalAmountElement.textContent.match(/[€$£]/)?.[0] || '$';
          $summary.dataset.freeShippingTotalOriginal = totalAmountElement.textContent;
          const adjustedTotal = Math.max(0, totalAmount - shippingAmount).toFixed(2);
          $summary.dataset.freeShippingAdjustedTotal = `${currencySymbol}${adjustedTotal}`;
          totalAmountElement.textContent = `${currencySymbol}${adjustedTotal}`;
        }
      }
    }
  }
};

export default async function decorate(block) {
  // Configuration
  const {
    'hide-heading': hideHeading = 'false',
    'max-items': maxItems,
    'hide-attributes': hideAttributes = '',
    'enable-item-quantity-update': enableUpdateItemQuantity = 'false',
    'enable-item-remove': enableRemoveItem = 'true',
    'enable-estimate-shipping': enableEstimateShipping = 'false',
    'start-shopping-url': startShoppingURL = '',
    'checkout-url': checkoutURL = '',
    'enable-updating-product': enableUpdatingProduct = 'false',
    'undo-remove-item': undo = 'false',
  } = readBlockConfig(block);

  const placeholders = await fetchPlaceholders();

  const _cart = Cart.getCartDataFromCache();

  // Modal state
  let currentModal = null;
  let currentNotification = null;

  // Layout
  const fragment = document.createRange().createContextualFragment(`
    <div class="cart__notification"></div>
    <div class="cart__wrapper">
      <div class="cart__left-column">
        <div class="cart__list"></div>
      </div>
      <div class="cart__right-column">
        <div class="cart__order-summary"></div>
        <div class="cart__gift-options"></div>
      </div>
    </div>

    <div class="cart__empty-cart"></div>
  `);

  const $wrapper = fragment.querySelector('.cart__wrapper');
  const $notification = fragment.querySelector('.cart__notification');
  const $list = fragment.querySelector('.cart__list');
  const $summary = fragment.querySelector('.cart__order-summary');
  const $emptyCart = fragment.querySelector('.cart__empty-cart');
  const $giftOptions = fragment.querySelector('.cart__gift-options');
  const $rightColumn = fragment.querySelector('.cart__right-column');

  block.innerHTML = '';
  block.appendChild(fragment);

  // Wishlist variables
  const routeToWishlist = rootLink('/wishlist');

  // Toggle Empty Cart
  function toggleEmptyCart(_state) {
    $wrapper.removeAttribute('hidden');
    $emptyCart.setAttribute('hidden', '');
  }

  // Handle Edit Button Click
  async function handleEditButtonClick(cartItem) {
    try {
      // Create mini PDP content
      const miniPDPContent = await createMiniPDP(
        cartItem,
        async (_updateData) => {
          // Show success message when mini-PDP updates item
          const productName = cartItem.name
            || cartItem.product?.name
            || placeholders?.Global?.CartUpdatedProductName;
          const message = placeholders?.Global?.CartUpdatedProductMessage?.replace(
            '{product}',
            productName,
          );

          // Clear any existing notifications
          currentNotification?.remove();

          currentNotification = await UI.render(InLineAlert, {
            heading: message,
            type: 'success',
            variant: 'primary',
            icon: h(Icon, { source: 'CheckWithCircle' }),
            'aria-live': 'assertive',
            role: 'alert',
            onDismiss: () => {
              currentNotification?.remove();
            },
          })($notification);

          // Auto-dismiss after 5 seconds
          setTimeout(() => {
            currentNotification?.remove();
          }, 5000);
        },
        () => {
          if (currentModal) {
            currentModal.removeModal();
            currentModal = null;
          }
        },
      );

      // Create and show modal
      currentModal = await createModal([miniPDPContent]);

      if (currentModal.block) {
        currentModal.block.setAttribute('id', 'mini-pdp-modal');
      }

      currentModal.showModal();
    } catch (error) {
      console.error('Error opening mini PDP modal:', error);

      // Clear any existing notifications
      currentNotification?.remove();

      // Show error notification
      currentNotification = await UI.render(InLineAlert, {
        heading: placeholders?.Global?.ProductLoadError,
        type: 'error',
        variant: 'primary',
        icon: h(Icon, { source: 'WarningWithCircle' }),
        'aria-live': 'assertive',
        role: 'alert',
        onDismiss: () => {
          currentNotification?.remove();
        },
      })($notification);
    }
  }

  // Free shipping message (rendered in the cart list Heading slot)
  const shippingMessage = document.createElement('p');
  shippingMessage.className = 'cart__shipping-message';
  shippingMessage.textContent = `Free shipping on orders over $${FREE_SHIPPING_THRESHOLD}`;

  // Render Containers
  const createProductLink = (product) => getProductLink(product.url.urlKey, product.topLevelSku);
  await Promise.all([
    // Cart List
    provider.render(CartSummaryList, {
      hideHeading: hideHeading === 'true',
      routeProduct: createProductLink,
      routeEmptyCartCTA: startShoppingURL ? () => rootLink(startShoppingURL) : undefined,
      maxItems: parseInt(maxItems, 10) || undefined,
      attributesToHide: hideAttributes
        .split(',')
        .map((attr) => attr.trim().toLowerCase()),
      enableUpdateItemQuantity: enableUpdateItemQuantity === 'true',
      enableRemoveItem: enableRemoveItem === 'true',
      undo: undo === 'true',
      slots: {
        Heading: (ctx) => {
          ctx.appendChild(shippingMessage);
        },

        Thumbnail: (ctx) => {
          const { item, defaultImageProps } = ctx;
          const anchorWrapper = document.createElement('a');
          anchorWrapper.href = createProductLink(item);

          tryRenderAemAssetsImage(ctx, {
            alias: item.sku,
            imageProps: defaultImageProps,
            wrapper: anchorWrapper,

            params: {
              width: defaultImageProps.width,
              height: defaultImageProps.height,
            },
          });
        },

        Footer: (ctx) => {
          // Promotion / discount rule labels
          renderCartItemPromotions(ctx);

          // Edit Link
          if (ctx.item?.itemType === 'ConfigurableCartItem' && enableUpdatingProduct === 'true') {
            const editLink = document.createElement('div');
            editLink.className = 'cart-item-edit-link';

            UI.render(Button, {
              children: placeholders?.Global?.CartEditButton,
              // Every cart item renders its own Edit button, so the accessible
              // name must include the product name to distinguish them.
              'aria-label': `${placeholders?.Global?.CartEditButton} ${ctx.item.name}`,
              variant: 'tertiary',
              size: 'medium',
              icon: h(Icon, { source: 'Edit' }),
              onClick: () => handleEditButtonClick(ctx.item),
            })(editLink);

            ctx.appendChild(editLink);
          }

          // Wishlist Button (if product is not configurable)
          const $wishlistToggle = document.createElement('div');
          $wishlistToggle.classList.add('cart__action--wishlist-toggle');

          wishlistRender.render(WishlistToggle, {
            product: ctx.item,
            size: 'medium',
            labelToWishlist: placeholders?.Global?.CartMoveToWishlist,
            labelWishlisted: placeholders?.Global?.CartRemoveFromWishlist,
            removeProdFromCart: Cart.updateProductsFromCart,
          })($wishlistToggle);

          ctx.appendChild($wishlistToggle);

          // Gift Options
          const giftOptions = document.createElement('div');

          provider.render(GiftOptions, {
            item: ctx.item,
            view: 'product',
            dataSource: 'cart',
            handleItemsLoading: ctx.handleItemsLoading,
            handleItemsError: ctx.handleItemsError,
            onItemUpdate: ctx.onItemUpdate,
            slots: {
              SwatchImage: swatchImageSlot,
            },
          })(giftOptions);

          ctx.appendChild(giftOptions);
        },
      },
    })($list),

    // Order Summary
    provider.render(OrderSummary, {
      routeCheckout: checkoutURL ? () => rootLink(checkoutURL) : undefined,
      slots: {
        EstimateShipping: async (ctx) => {
          if (enableEstimateShipping === 'true') {
            const wrapper = document.createElement('div');
            await provider.render(EstimateShipping, {})(wrapper);
            ctx.replaceWith(wrapper);
          }
        },
        Coupons: (ctx) => {
          const coupons = document.createElement('div');

          provider.render(Coupons)(coupons);

          ctx.appendChild(coupons);
        },
        GiftCards: (ctx) => {
          const giftCards = document.createElement('div');

          provider.render(GiftCards)(giftCards);

          ctx.appendChild(giftCards);
        },
      },
    })($summary),

    provider.render(GiftOptions, {
      view: 'order',
      dataSource: 'cart',

      slots: {
        SwatchImage: swatchImageSlot,
      },
    })($giftOptions),
  ]);

  let cartViewEventPublished = false;
  // Events
  events.on(
    'cart/data',
    (cartData) => {
      toggleEmptyCart(isCartEmpty(cartData));

      const subtotal = cartData?.subtotal?.excludingTax?.value ?? 0;
      shippingMessage.classList.toggle('cart__shipping-message--unlocked', subtotal >= FREE_SHIPPING_THRESHOLD);
      applyFreeShippingToCartSummary($summary, cartData);

      const isEmpty = !cartData || cartData.totalQuantity < 1;
      $giftOptions.style.display = isEmpty ? 'none' : '';
      $rightColumn.style.display = isEmpty ? 'none' : '';

      if (!cartViewEventPublished) {
        cartViewEventPublished = true;
        publishShoppingCartViewEvent();
      }
    },
    { eager: true },
  );

  let summaryUpdatePending = false;
  const updateFreeShippingSummary = () => {
    if (summaryUpdatePending) return;
    summaryUpdatePending = true;
    requestAnimationFrame(() => {
      summaryUpdatePending = false;
      applyFreeShippingToCartSummary(
        $summary,
        events.lastPayload('cart/data') || Cart.getCartDataFromCache(),
      );
    });
  };

  const summaryObserver = new MutationObserver(updateFreeShippingSummary);
  summaryObserver.observe(
    $summary,
    { childList: true, subtree: true, characterData: true },
  );

  events.on('wishlist/alert', ({ action, item }) => {
    wishlistRender.render(WishlistAlert, {
      action,
      item,
      routeToWishlist,
    })($notification);

    setTimeout(() => {
      $notification.innerHTML = '';
    }, 5000);
  });

  return Promise.resolve();
}

function isCartEmpty(cart) {
  return cart ? cart.totalQuantity < 1 : true;
}

function swatchImageSlot(ctx) {
  const { imageSwatchContext, defaultImageProps } = ctx;
  tryRenderAemAssetsImage(ctx, {
    alias: imageSwatchContext.label,
    imageProps: defaultImageProps,
    wrapper: document.createElement('span'),

    params: {
      width: defaultImageProps.width,
      height: defaultImageProps.height,
    },
  });
}
