/**
 * Banking Adapter Interface (IBankingAdapter)
 *
 * Core architectural contract defining how AccessAble Banking integrates with
 * any financial institution, whether a live core banking API (e.g. NIBSS, Open Banking, Finacle, Rubikon)
 * or a simulated sandbox adapter for evaluation and demonstrations.
 *
 * Real-money integrations require institution-approved credentials, regulatory adherence,
 * and authenticated TLS mutual certificates.
 */

export class BankingAdapterInterface {
  /**
   * Retrieves account information and available balance.
   * @param {string} accountNumber - The customer account identifier.
   * @returns {Promise<{ accountNumber: string, currency: string, availableBalanceKobo: number, ledgerBalanceKobo: number, status: string }>}
   */
  async getAccountBalance(accountNumber) {
    throw new Error("getAccountBalance() must be implemented by banking adapter.");
  }

  /**
   * Retrieves customer details associated with the core banking account.
   * @param {string} accountNumber - The account identifier.
   * @returns {Promise<{ accountNumber: string, accountName: string, bvn?: string, phone?: string, email?: string, kycLevel?: number }>}
   */
  async getAccountDetails(accountNumber) {
    throw new Error("getAccountDetails() must be implemented by banking adapter.");
  }

  /**
   * Validates an external or internal beneficiary before transfer execution.
   * @param {string} destinationAccountNumber - Recipient account number.
   * @param {string} destinationBankCode - Destination bank code (e.g. CBN bank code / NIBSS institution code).
   * @returns {Promise<{ valid: boolean, accountName: string, kycStatus?: string }>}
   */
  async validateBeneficiary(destinationAccountNumber, destinationBankCode) {
    throw new Error("validateBeneficiary() must be implemented by banking adapter.");
  }

  /**
   * Executes an account-to-account transfer.
   * Enforces idempotency via idempotencyKey to prevent duplicate debiting.
   *
   * @param {Object} params
   * @param {string} params.fromAccountNumber - Debited account.
   * @param {string} params.toAccountNumber - Beneficiary account.
   * @param {string} params.destinationBank - Name or code of destination bank.
   * @param {string} params.recipientName - Beneficiary account holder name.
   * @param {number} params.amountKobo - Amount in kobo (minor currency unit).
   * @param {string} params.narration - Transaction narrative.
   * @param {string} [params.idempotencyKey] - Unique client transaction request key.
   * @param {string} [params.channel] - Channel identifier e.g. 'voice_pwa'.
   * @returns {Promise<{ success: boolean, reference: string, newBalanceKobo: number, status: string, timestamp: string }>}
   */
  async executeTransfer(params) {
    throw new Error("executeTransfer() must be implemented by banking adapter.");
  }

  /**
   * Retrieves transaction statement/history for an account.
   * @param {string} accountNumber
   * @param {Object} [options]
   * @param {number} [options.limit]
   * @param {number} [options.offset]
   * @returns {Promise<Array<{ id: string, reference: string, type: 'credit'|'debit', description: string, amountKobo: number, status: string, date: string }>>}
   */
  async getTransactionHistory(accountNumber, options) {
    throw new Error("getTransactionHistory() must be implemented by banking adapter.");
  }

  /**
   * Verifies the status of a previously initiated transfer.
   * @param {string} reference - Financial transaction reference.
   * @returns {Promise<{ reference: string, status: 'successful'|'pending'|'failed', amountKobo: number, timestamp: string }>}
   */
  async getTransactionStatus(reference) {
    throw new Error("getTransactionStatus() must be implemented by banking adapter.");
  }
}
