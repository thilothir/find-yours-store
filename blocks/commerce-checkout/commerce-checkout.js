/* eslint-disable import/no-unresolved */
/* eslint-disable no-unused-vars */

// Dropin Tools
import { events } from '@dropins/tools/event-bus.js';
import { initReCaptcha } from '@dropins/tools/recaptcha.js';

// Order Dropin Modules
import * as orderApi from '@dropins/storefront-order/api.js';

// Checkout Dropin Libraries
import {
  createScopedSelector,
  isVirtualCart,
  setMetaTags,
  validateForms,
} from '@dropins/storefront-checkout/lib/utils.js';

// Payment Services Dropin
import * as paymentsApi from '@dropins/storefront-payment-services/api.js';

// Block Utilities
import {
  buildOrderDetailsUrl,
  displayOverlaySpinner,
  removeOverlaySpinner,
} from './utils.js';

// Fragment functions
import {
  createCheckoutFragment,
  selectors,
} from './fragments.js';

// Container functions
import {
  renderAddressForm,
  renderBillingAddressFormSkeleton,
  renderBillToShippingAddress,
  renderCartSummaryList,
  renderCheckoutHeader,
  renderCustomerBillingAddresses,
  renderCustomerShippingAddresses,
  renderGiftOptions,
  renderLoginForm,
  renderMergedCartBanner,
  renderOrderSummary,
  renderOutOfStock,
  renderPaymentMethods,
  renderPlaceOrder,
  renderServerError,
  renderShippingAddressFormSkeleton,
  renderShippingMethods,
  renderTermsAndConditions,
} from './containers.js';

// Constants
import {
  BILLING_ADDRESS_DATA_KEY,
  BILLING_FORM_NAME,
  LOGIN_FORM_NAME,
  PURCHASE_ORDER_FORM_NAME,
  SHIPPING_ADDRESS_DATA_KEY,
  SHIPPING_FORM_NAME,
  TERMS_AND_CONDITIONS_FORM_NAME,
} from './constants.js';

import { rootLink } from '../../scripts/commerce.js';

// Initializers
import '../../scripts/initializers/account.js';
import '../../scripts/initializers/checkout.js';
import '../../scripts/initializers/order.js';
import '../../scripts/initializers/payment-services.js';

// Checkout success block import and CSS preload
import { renderCheckoutSuccess, preloadCheckoutSuccess } from '../commerce-checkout-success/commerce-checkout-success.js';

preloadCheckoutSuccess();

const FREE_SHIPPING_THRESHOLD = 50;

const getCartSubtotal = (cartData) => (
  cartData?.subtotal?.excludingTax?.value
  ?? cartData?.subtotal?.includingTax?.value
  ?? 0
);

const parseCurrency = (text) => {
  const value = text?.match(/-?\d[\d,.]*(?:\.\d+)?/)?.[0];
  return value ? Number(value.replace(/,/g, '')) : null;
};

const findSummaryRow = (container, label) => {
  const labels = [...container.querySelectorAll('*')].filter(
    (element) => element.children.length === 0 && element.textContent?.trim() === label,
  );

  return labels.map((labelElement) => {
    let candidate = labelElement;
    let found = null;
    [0, 1, 2, 3, 4].some(() => {
      if (!candidate?.parentElement) return true;
      candidate = candidate.parentElement;
      if (/[€$£]\s*-?\d|-\d/.test(candidate.textContent || '')) {
        found = candidate;
        return true;
      }
      return false;
    });
    return found;
  }).find(Boolean) || null;
};

const findAmountElement = (row) => [...row.querySelectorAll('*')]
  .filter((element) => (
    element.children.length === 0
    && /[€$£]\s*-?\d|-\d/.test(element.textContent || '')
  ))
  .at(-1);

const applyFreeShippingToCheckout = ($orderSummary, $shippingMethods, cartData) => {
  if (getCartSubtotal(cartData) < FREE_SHIPPING_THRESHOLD) return;

  const shippingRow = findSummaryRow($orderSummary, 'Shipping');
  const totalRow = findSummaryRow($orderSummary, 'Total');
  const shippingAmountElement = shippingRow ? findAmountElement(shippingRow) : null;
  const totalAmountElement = totalRow ? findAmountElement(totalRow) : null;

  if (shippingAmountElement && !shippingAmountElement.dataset.freeShippingApplied) {
    const shippingText = shippingAmountElement.textContent;
    const shippingAmount = parseCurrency(shippingText);
    const currencySymbol = shippingText.match(/[€$£]/)?.[0] || '$';

    if (shippingAmount !== null) {
      shippingAmountElement.dataset.freeShippingAmount = String(shippingAmount);
      shippingAmountElement.dataset.freeShippingApplied = 'true';
      shippingAmountElement.textContent = 'Free';

      if (totalAmountElement && !totalAmountElement.dataset.freeShippingApplied) {
        const totalAmount = parseCurrency(totalAmountElement.textContent);
        if (totalAmount !== null) {
          const adjustedTotal = Math.max(0, totalAmount - shippingAmount);
          totalAmountElement.dataset.freeShippingApplied = 'true';
          totalAmountElement.textContent = `${currencySymbol}${adjustedTotal.toFixed(2)}`;
        }
      }
    }
  }

  $shippingMethods.querySelectorAll('*').forEach((element) => {
    if (
      element.children.length === 0
      && /[€$£]\s*\d[\d,.]*|\d[\d,.]*\s*[€$£]/.test(element.textContent || '')
      && !element.dataset.freeShippingApplied
    ) {
      element.dataset.freeShippingApplied = 'true';
      element.textContent = 'Free';
    }
  });
};

function redirectToCartIfEmpty(cartData) {
  const isOrderPlaced = events.lastPayload('order/placed') !== undefined;

  if (!isOrderPlaced && (cartData === null || cartData?.items?.length === 0)) {
    window.location.href = rootLink('/cart');
  }
}

export default async function decorate(block) {
  setMetaTags('Checkout');
  document.title = 'Checkout';

  const cartData = events.lastPayload('cart/initialized');
  redirectToCartIfEmpty(cartData);

  // Container and component references
  let shippingForm;
  let billingForm;
  let shippingAddresses;
  let billingAddresses;

  const shippingFormRef = { current: null };
  const billingFormRef = { current: null };
  const loaderRef = { current: null };

  events.on('order/placed', () => {
    setMetaTags('Order Confirmation');
    document.title = 'Order Confirmation';
  });

  // Create the checkout layout using fragments
  const checkoutFragment = createCheckoutFragment();

  // Create scoped selector for the checkout fragment
  const getElement = createScopedSelector(checkoutFragment);

  // Get all checkout elements using centralized selectors
  const $content = getElement(selectors.checkout.content);
  const $loader = getElement(selectors.checkout.loader);
  const $loaderStatus = getElement(selectors.checkout.loaderStatus);
  const $mergedCartBanner = getElement(selectors.checkout.mergedCartBanner);
  const $heading = getElement(selectors.checkout.heading);
  const $serverError = getElement(selectors.checkout.serverError);
  const $outOfStock = getElement(selectors.checkout.outOfStock);
  const $login = getElement(selectors.checkout.login);
  const $shippingForm = getElement(selectors.checkout.shippingForm);
  const $billToShipping = getElement(selectors.checkout.billToShipping);
  const $delivery = getElement(selectors.checkout.delivery);
  const $paymentMethods = getElement(selectors.checkout.paymentMethods);
  const $billingForm = getElement(selectors.checkout.billingForm);
  const $orderSummary = getElement(selectors.checkout.orderSummary);
  const $cartSummary = getElement(selectors.checkout.cartSummary);
  const $placeOrder = getElement(selectors.checkout.placeOrder);
  const $giftOptions = getElement(selectors.checkout.giftOptions);
  const $termsAndConditions = getElement(selectors.checkout.termsAndConditions);

  block.appendChild(checkoutFragment);

  const handleValidation = () => validateForms([
    { name: LOGIN_FORM_NAME },
    { name: SHIPPING_FORM_NAME, ref: shippingFormRef },
    { name: BILLING_FORM_NAME, ref: billingFormRef },
    { name: PURCHASE_ORDER_FORM_NAME },
    { name: TERMS_AND_CONDITIONS_FORM_NAME },
  ]);

  const trySubmitPaymentServicesCreditCard = async () => {
    try {
      await paymentsApi.submitCreditCard();
      return true;
    } catch (error) {
      switch (error.code) {
        case 'payment-services/credit-card-form-not-rendered':
          console.error('Credit card form not rendered.');
          return false;
        case 'payment-services/credit-card-form-invalid':
          // Credit card form invalid; abort order placement
          return false;
        default:
          throw error;
      }
    }
  };

  const handlePlaceOrder = async ({ cartId, code }) => {
    await displayOverlaySpinner(loaderRef, $loader, $loaderStatus);
    try {
      // Payment Services credit card
      if (code === paymentsApi.PaymentMethodCode.CREDIT_CARD) {
        const success = await trySubmitPaymentServicesCreditCard();
        if (!success) {
          return;
        }
      }
      await orderApi.placeOrder(cartId);
    } catch (error) {
      console.error(error);
      throw error;
    } finally {
      removeOverlaySpinner(loaderRef, $loader, $loaderStatus);
    }
  };

  // First, render the place order component
  await renderPlaceOrder($placeOrder, { handleValidation, handlePlaceOrder });

  // Render the remaining containers
  const [
    _mergedCartBanner,
    _header,
    _serverError,
    _outOfStock,
    _loginForm,
    shippingFormSkeleton,
    _billToShipping,
    _shippingMethods,
    _paymentMethods,
    billingFormSkeleton,
    _orderSummary,
    _cartSummary,
    _termsAndConditions,
    _giftOptions,
  ] = await Promise.all([
    renderMergedCartBanner($mergedCartBanner),

    renderCheckoutHeader($heading, 'Checkout'),

    renderServerError($serverError, $content),

    renderOutOfStock($outOfStock),

    renderLoginForm($login),

    renderShippingAddressFormSkeleton($shippingForm),

    renderBillToShippingAddress($billToShipping),

    renderShippingMethods($delivery),

    renderPaymentMethods($paymentMethods),

    renderBillingAddressFormSkeleton($billingForm),

    renderOrderSummary($orderSummary),

    renderCartSummaryList($cartSummary),

    renderTermsAndConditions($termsAndConditions),

    renderGiftOptions($giftOptions),
  ]);

  let freeShippingRenderPending = false;
  const updateFreeShipping = (checkoutCartData = events.lastPayload('cart/data')) => {
    if (freeShippingRenderPending) return;
    freeShippingRenderPending = true;
    requestAnimationFrame(() => {
      freeShippingRenderPending = false;
      applyFreeShippingToCheckout($orderSummary, $delivery, checkoutCartData);
    });
  };

  events.on('cart/data', updateFreeShipping, { eager: true });

  const freeShippingObserver = new MutationObserver(() => updateFreeShipping());
  freeShippingObserver.observe(
    $orderSummary,
    { childList: true, subtree: true, characterData: true },
  );
  freeShippingObserver.observe(
    $delivery,
    { childList: true, subtree: true, characterData: true },
  );

  async function initializeCheckout(data) {
    await initReCaptcha(0);
    if (data.isGuest) await displayGuestAddressForms(data);
    else {
      removeOverlaySpinner(loaderRef, $loader, $loaderStatus);
      await displayCustomerAddressForms(data);
    }
  }

  async function displayGuestAddressForms(data) {
    if (isVirtualCart(data)) {
      shippingForm?.remove();
      shippingForm = null;
      $shippingForm.innerHTML = '';
    } else if (!shippingForm) {
      shippingFormSkeleton.remove();

      shippingForm = await renderAddressForm($shippingForm, shippingFormRef, data, 'shipping');
    }

    if (!billingForm) {
      billingFormSkeleton.remove();

      billingForm = await renderAddressForm($billingForm, billingFormRef, data, 'billing');
    }
  }

  async function displayCustomerAddressForms(data) {
    if (isVirtualCart(data)) {
      shippingAddresses?.remove();
      shippingAddresses = null;
      $shippingForm.innerHTML = '';
    } else if (!shippingAddresses) {
      shippingForm?.remove();
      shippingForm = null;
      shippingFormRef.current = null;

      shippingAddresses = await renderCustomerShippingAddresses(
        $shippingForm,
        shippingFormRef,
        data,
      );
    }

    if (!billingAddresses) {
      billingForm?.remove();
      billingForm = null;
      billingFormRef.current = null;

      billingAddresses = await renderCustomerBillingAddresses(
        $billingForm,
        billingFormRef,
        data,
      );
    }
  }

  async function handleCheckoutUpdated(data) {
    if (!data) return;
    await initializeCheckout(data);
  }

  function handleAuthenticated(authenticated) {
    if (!authenticated) return;

    // When a customer creates an account on the checkout success page and then
    // signs in, they will be redirected to the order details page with the order
    // number as orderRef, allowing the order details to be displayed
    const orderData = events.lastPayload('order/placed');
    if (orderData) {
      const url = buildOrderDetailsUrl(orderData);
      window.history.pushState({}, '', url);
    }

    window.location.reload();
  }

  function handleCheckoutValues(payload) {
    const { isBillToShipping } = payload;
    $billingForm.style.display = isBillToShipping ? 'none' : 'block';
  }

  async function handleOrderPlaced(orderData) {
    // Clear address form data
    sessionStorage.removeItem(SHIPPING_ADDRESS_DATA_KEY);
    sessionStorage.removeItem(BILLING_ADDRESS_DATA_KEY);

    const url = buildOrderDetailsUrl(orderData);

    window.history.pushState({}, '', url);

    await renderCheckoutSuccess(block, { orderData });
  }

  events.on('authenticated', handleAuthenticated);
  events.on('checkout/initialized', handleCheckoutUpdated, { eager: true });
  events.on('checkout/updated', handleCheckoutUpdated);
  events.on('checkout/values', handleCheckoutValues);
  events.on('order/placed', handleOrderPlaced);
  events.on('cart/initialized', redirectToCartIfEmpty, { eager: true });
  events.on('cart/data', redirectToCartIfEmpty);
}
