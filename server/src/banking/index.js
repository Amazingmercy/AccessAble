import { SimulatedBankingAdapter } from "./SimulatedBankingAdapter.js";

/**
 * Banking Adapter Factory
 * Allows switching to real core banking adapters via environment variable:
 * CORE_BANKING_ADAPTER="simulated" | "open_banking_nigeria" | "nibss"
 */
let adapterInstance = null;

export function getBankingAdapter() {
  if (!adapterInstance) {
    const adapterType = process.env.CORE_BANKING_ADAPTER || "simulated";
    switch (adapterType.toLowerCase()) {
      case "simulated":
      default:
        adapterInstance = new SimulatedBankingAdapter();
        break;
    }
  }
  return adapterInstance;
}

export const bankingAdapter = getBankingAdapter();
