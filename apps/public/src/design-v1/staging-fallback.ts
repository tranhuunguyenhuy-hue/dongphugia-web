// The Public Staging build selects Design System v1 before these fallbacks.
function stagingFallback(): never {
  throw new Error('PUBLIC_STAGING_LEGACY_FALLBACK')
}
export {
  stagingFallback as AboutClient,
  stagingFallback as CategoryRootView,
  stagingFallback as CommerceCartPage,
  stagingFallback as CommerceReceipt,
  stagingFallback as KitchenListing,
  stagingFallback as KitchenProduct,
  stagingFallback as LegacyBlogCard,
  stagingFallback as ProductCard,
  stagingFallback as SanitaryListing,
  stagingFallback as SanitaryProduct,
  stagingFallback as TileListing,
  stagingFallback as TileProduct,
  stagingFallback as WaterListing,
  stagingFallback as WaterProduct,
}
