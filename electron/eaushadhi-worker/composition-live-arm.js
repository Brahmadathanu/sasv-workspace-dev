/* eslint-env node */

// The canonical default is owned by composition-contract. This module only
// applies the trusted build gate; an environment variable can never arm it on its own.
const {
  COMPOSITION_LINE_ENTRY_RELEASE,
  COMPOSITION_LIVE_ARM_DEFAULT,
  compositionLineEntryEnabled,
} = require("./composition-contract");

function isCompositionLiveArmedFor(productId, environment = process.env) {
  return compositionLineEntryEnabled(productId, environment) === true;
}

module.exports = {
  COMPOSITION_LINE_ENTRY_RELEASE,
  COMPOSITION_LIVE_ARM_DEFAULT,
  isCompositionLiveArmedFor,
};
