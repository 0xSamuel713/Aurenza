// SPDX-License-Identifier: MPL-2.0
// Applies to both versions of the search configuration after region selection.
// Leave engine removal, policy overrides and subsequent user changes to Gecko.
const duck = refinedSearchConfig.engines.find(e => e.identifier === "ddg");
if (duck) {
  refinedSearchConfig.appDefaultEngineId = duck.identifier;
  refinedSearchConfig.appPrivateDefaultEngineId = duck.identifier;
  // Omit the upstream distribution's partner code. The query uses "q".
  if (duck.urls?.search?.params) {
    duck.urls.search.params = duck.urls.search.params.filter(p => p.name !== "t");
  }
}
