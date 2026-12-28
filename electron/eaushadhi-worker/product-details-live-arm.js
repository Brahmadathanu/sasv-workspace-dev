/* eslint-env node */

/**
 * Trusted Product Details live-execution arm. Any product may be entered; whether it is ready is
 * decided by the server's preflight and run_begin checks. Renderer cannot supply or override this module.
 */

const PRODUCT_DETAILS_LIVE_ARM = Object.freeze({
  enabled: true,
});

function isProductDetailsLiveArmedFor(productId) {
  return PRODUCT_DETAILS_LIVE_ARM.enabled === true && Number.isInteger(productId) && productId > 0;
}

module.exports = {
  PRODUCT_DETAILS_LIVE_ARM,
  isProductDetailsLiveArmedFor,
};
