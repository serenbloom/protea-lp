// /api/stores-status.js
// Vercel Serverless Function: reads PROTEA's items from the official
// STORES API (private-app credential) and returns a small JSON summary of
// price / stock per item. No external dependencies.
//
// Setup: put the STORES credential in the Vercel environment variable
// STORES_API_TOKEN. Never write the credential in this file or in index.html:
// it can read orders and customer data, not just items.
// API docs: https://heyinc.github.io/retail-api-docs/202211.html
//
// Response shape (only public product info is returned, never stock counts):
// {
//   "updatedAt": "2026-12-07T12:00:00.000Z",
//   "items": [
//     { "id": "...", "name": "...", "price": 7700, "soldOut": false }
//   ]
// }

const STORES_ITEMS_URL =
  "https://api.stores.dev/retail/202211/items?status=shown&limit=100";
// Show "残りわずか" when this many units or fewer are left.
const LOW_STOCK_MAX = 3;

function toSummary(item) {
  const variations = Array.isArray(item.variations) ? item.variations : [];
  // quantity: null means "unlimited stock" in the STORES API.
  const soldOut =
    variations.length > 0 &&
    variations.every((v) => v.quantity !== null && v.quantity <= 0);
  // Low stock: every variation has a known, small quantity left. Only this
  // flag goes to the page, never the count itself.
  const counts = variations.map((v) => v.quantity);
  const lowStock =
    !soldOut &&
    counts.length > 0 &&
    counts.every((q) => q !== null) &&
    counts.reduce((sum, q) => sum + Math.max(q, 0), 0) <= LOW_STOCK_MAX;
  return {
    id: item.id,
    name: String(item.name || "").replace(/\s+/g, " ").trim(),
    price: typeof item.price === "number" ? item.price : null,
    soldOut,
    lowStock,
  };
}

module.exports = async (req, res) => {
  // Cache at Vercel's edge for 30 min, serve stale for up to 2h while revalidating,
  // so we don't hit STORES on every single pageview (limit: ~60 req/min per token).
  res.setHeader(
    "Cache-Control",
    "public, s-maxage=1800, stale-while-revalidate=7200"
  );

  const token = process.env.STORES_API_TOKEN;
  if (!token) {
    // Not configured yet: the page keeps the static prices written in index.html.
    res.status(200).json({
      updatedAt: new Date().toISOString(),
      items: [],
      error: "STORES_API_TOKEN is not set",
    });
    return;
  }

  try {
    const upstream = await fetch(STORES_ITEMS_URL, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
    if (!upstream.ok) {
      throw new Error(`STORES API responded ${upstream.status}`);
    }
    const data = await upstream.json();
    const items = (Array.isArray(data.items) ? data.items : []).map(toSummary);
    res.status(200).json({ updatedAt: new Date().toISOString(), items });
  } catch (err) {
    // Return 200 with an empty list so the page quietly falls back to the
    // static prices already written into index.html.
    res.status(200).json({
      updatedAt: new Date().toISOString(),
      items: [],
      error: String(err && err.message ? err.message : err),
    });
  }
};
