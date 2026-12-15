// SPDX-License-Identifier: MPL-2.0
// Shared build/runtime parser. Only complete, typed, allowlisted public fields survive.
import {createBase58check} from "@scure/base";
import {sha256} from "@noble/hashes/sha2.js";
import {address} from "../wallet/codec.mjs";

const sites = new Map([
  ["githubSponsorsUrl", /^https:\/\/github\.com\/sponsors\/[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/?$/i],
  ["paypalUrl", /^https:\/\/www\.paypal\.com\/donate\/?\?hosted_button_id=[A-Z0-9]{13}$/],
  ["kofiUrl", /^https:\/\/ko-fi\.com\/[a-z0-9][a-z0-9_-]{0,63}\/?$/i],
  ["buyMeACoffeeUrl", /^https:\/\/(?:www\.)?buymeacoffee\.com\/[a-z0-9][a-z0-9_-]{0,63}\/?$/i]
]);
export const networks = Object.freeze(["USDT_TRC20","USDT_ERC20","USDT_BEP20","USDC_ERC20"]);
const tron = createBase58check(sha256);
const record = x => x !== null && typeof x === "object" && !Array.isArray(x);
export function safeURL(key, raw) {
  // Check the raw spelling too. URL() alone normalizes whitespace, ports and dot segments.
  if (typeof raw !== "string" || raw.length > 160 || /[^\x21-\x7e]/.test(raw) ||
      !sites.get(key)?.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port || (key!=="paypalUrl" && url.search) || url.hash) return null;
    return url.href;
  } catch { return null; }
}
export function validAccount(key, value) {
  if (typeof value !== "string" || !networks.includes(key)) return false;
  try {
    if (key === "USDT_TRC20") {
      if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(value)) return false;
      const bytes = tron.decode(value);
      return bytes.length === 21 && bytes[0] === 0x41 && bytes.slice(1).some(b => b !== 0)
        && tron.encode(bytes) === value;
    }
    // Retain the exact configured spelling for display, clipboard and QR.
    return value.length === 42 && address(value).toLowerCase() === value.toLowerCase();
  } catch { return false; }
}
export function publicConfig(raw) {
  const result = {}, cryptoWallets = {};
  if (record(raw)) {
    for (const key of sites.keys()) {
      const url = Object.hasOwn(raw,key) && safeURL(key,raw[key]);
      if (url) result[key] = url;
    }
    const wallets = Object.hasOwn(raw,"cryptoWallets") && raw.cryptoWallets;
    if (record(wallets)) for (const key of networks) {
      if (Object.hasOwn(wallets,key) && validAccount(key,wallets[key])) cryptoWallets[key] = wallets[key];
    }
  }
  if (Object.keys(cryptoWallets).length) result.cryptoWallets = Object.freeze(cryptoWallets);
  return Object.freeze(result);
}
export async function loadConfig() {
  try {
    const response = await fetch("resource:///modules/sponsorship.json", {
      credentials:"omit", redirect:"error", referrerPolicy:"no-referrer"
    });
    return publicConfig(await response.json());
  } catch { return publicConfig(null); }
}
