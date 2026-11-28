import { OPERATIONS, OPERATION_SCHEMAS } from "./BankingOperationSchemas.js";
import { parseBankingIntent, matchBeneficiary, parseSpokenAmount } from "./IntentParser.js";
import { money } from "../services/CustomerService.js";

/**
 * Dialogue Manager
 * Manages conversational state, safety invariants, and verbal readbacks.
 */
export class DialogueManager {
  /**
   * Processes a conversational turn.
   *
   * @param {Object} context
   * @param {string} context.speechText - The spoken or typed customer input.
   * @param {Object} context.customer - The authenticated customer record.
   * @param {Array} context.beneficiaries - Saved beneficiaries.
   * @param {Object} context.dialogState - Current session dialog state { step, pendingTransfer }.
   * @returns {{ reply: string, nextState: Object, operationToExecute: Object|null, requiresListen: boolean }}
   */
  static processTurn({ speechText, customer, beneficiaries = [], dialogState = { step: "idle" } }) {
    const text = (speechText || "").trim();
    const intent = parseBankingIntent(text, beneficiaries);
    const isPidgin = intent.language === "pcm";

    // 1. Cancellation check at any point
    if (intent.operation === OPERATIONS.CANCEL_OPERATION) {
      return {
        reply: isPidgin
          ? "No wahala, I don cancel am. Wetin you wan do next?"
          : "Okay, I have cancelled that. What would you like to do next?",
        nextState: { step: "idle", pendingTransfer: null },
        operationToExecute: null,
        requiresListen: true
      };
    }

    // 2. Handle state-dependent flows
    // State: Awaiting Confirmation
    if (dialogState.step === "confirm" && dialogState.pendingTransfer) {
      if (intent.operation === OPERATIONS.CONFIRM_TRANSFER) {
        // Customer verbally confirmed
        const op = {
          type: "EXECUTE_TRANSFER",
          beneficiaryId: dialogState.pendingTransfer.beneficiary.id,
          amount: dialogState.pendingTransfer.amountNaira
        };
        return {
          reply: isPidgin ? "Oya! Processing transfer now..." : "Processing your transfer now...",
          nextState: { step: "idle", pendingTransfer: null },
          operationToExecute: op,
          requiresListen: false
        };
      }

      // Negative confirmation:
      if (/\b(no|don't|do not|cancel|stop|leave am|no send am|abeg stop|forget am|no do am)\b/i.test(text)) {
        return {
          reply: isPidgin
            ? "Transfer don cancel. Wetin else you wan do?"
            : "Transfer cancelled. What else would you like to do?",
          nextState: { step: "idle", pendingTransfer: null },
          operationToExecute: null,
          requiresListen: true
        };
      }

      // Re-prompt with strict verbal readback
      const pt = dialogState.pendingTransfer;
      const amtText = money(pt.amountNaira * 100);
      const recipient = pt.beneficiary.nickname || pt.beneficiary.name;
      return {
        reply: isPidgin
          ? `You wan send ${amtText} give ${recipient}. Abeg talk yes or oya make I send am, or no to cancel.`
          : `You are sending ${amtText} to ${recipient}. Please say yes to proceed, or no to cancel.`,
        nextState: dialogState,
        operationToExecute: null,
        requiresListen: true
      };
    }

    // State: Specifying Beneficiary
    if (dialogState.step === "beneficiary") {
      const match = matchBeneficiary(text, beneficiaries);
      if (match.status === "matched") {
        const b = match.beneficiary;
        return {
          reply: isPidgin
            ? `I don see ${b.nickname || b.name}. How much you wan send?`
            : `Found ${b.nickname || b.name}. How much would you like to send?`,
          nextState: { step: "amount", pendingTransfer: { beneficiary: b } },
          operationToExecute: null,
          requiresListen: true
        };
      }
      if (match.status === "ambiguous") {
        const names = match.matches.map(m => m.nickname || m.name).join(" or ");
        return {
          reply: `I found multiple beneficiaries: ${names}. Which one did you mean?`,
          nextState: dialogState,
          operationToExecute: null,
          requiresListen: true
        };
      }
      return {
        reply: isPidgin
          ? `I no see person named "${match.query || text}". You wan hear your saved beneficiaries?`
          : `I couldn't find a saved beneficiary for "${match.query || text}". Would you like to hear your saved beneficiaries or try another name?`,
        nextState: dialogState,
        operationToExecute: null,
        requiresListen: true
      };
    }

    // State: Specifying Amount
    if (dialogState.step === "amount" && dialogState.pendingTransfer?.beneficiary) {
      const amount = parseSpokenAmount(text);
      if (!amount || amount <= 0) {
        return {
          reply: isPidgin
            ? "I no hear the amount well. Talk am in naira, like five thousand naira."
            : "Sorry, I did not catch the amount. Please say the amount in naira, for example, five thousand naira.",
          nextState: dialogState,
          operationToExecute: null,
          requiresListen: true
        };
      }

      const kobo = amount * 100;
      if (kobo > customer.balance) {
        return {
          reply: isPidgin
            ? `You ask for ${money(kobo)}, but the money wey dey your account na ${money(customer.balance)}. Talk lower amount or say cancel.`
            : `You requested ${money(kobo)}, but your available balance is ${money(customer.balance)}. Please specify a lower amount or say cancel.`,
          nextState: dialogState,
          operationToExecute: null,
          requiresListen: true
        };
      }

      const b = dialogState.pendingTransfer.beneficiary;
      const recipient = b.nickname || b.name;
      return {
        reply: isPidgin
          ? `You wan send ${money(kobo)} give ${recipient} for ${b.bank_name || 'bank'}. Make I proceed?`
          : `You are sending ${money(kobo)} to ${recipient} at ${b.bank_name || 'bank'}. Should I proceed?`,
        nextState: { step: "confirm", pendingTransfer: { beneficiary: b, amountNaira: amount } },
        operationToExecute: null,
        requiresListen: true
      };
    }

    // 3. New Intent Interpretation
    switch (intent.operation) {
      case OPERATIONS.CHECK_BALANCE: {
        return {
          reply: isPidgin
            ? `The money wey dey your account na ${money(customer.balance)}. Wetin else you wan do?`
            : `Your available account balance is ${money(customer.balance)}. What else would you like to do?`,
          nextState: { step: "idle", pendingTransfer: null },
          operationToExecute: null,
          requiresListen: true
        };
      }

      case OPERATIONS.LIST_BENEFICIARIES: {
        if (!beneficiaries.length) {
          return {
            reply: isPidgin
              ? "You never save any beneficiary for your account."
              : "You have no saved beneficiaries registered on your account yet.",
            nextState: { step: "idle", pendingTransfer: null },
            operationToExecute: null,
            requiresListen: true
          };
        }
        const names = beneficiaries.map(b => b.nickname || b.name).join(", ");
        return {
          reply: isPidgin
            ? `Your saved beneficiaries na: ${names}. Who you wan send money give?`
            : `Your saved beneficiaries are: ${names}. Who would you like to send money to?`,
          nextState: { step: "beneficiary", pendingTransfer: null },
          operationToExecute: null,
          requiresListen: true
        };
      }

      case OPERATIONS.INITIATE_TRANSFER: {
        const { beneficiary, amountNaira } = intent.parameters;

        if (beneficiary && amountNaira) {
          const kobo = amountNaira * 100;
          if (kobo > customer.balance) {
            return {
              reply: `You requested to send ${money(kobo)} to ${beneficiary.nickname || beneficiary.name}, but your balance is ${money(customer.balance)}. Would you like to send a different amount?`,
              nextState: { step: "amount", pendingTransfer: { beneficiary } },
              operationToExecute: null,
              requiresListen: true
            };
          }
          return {
            reply: isPidgin
              ? `You wan send ${money(kobo)} give ${beneficiary.nickname || beneficiary.name}. Make I proceed?`
              : `You are sending ${money(kobo)} to ${beneficiary.nickname || beneficiary.name}. Should I proceed?`,
            nextState: { step: "confirm", pendingTransfer: { beneficiary, amountNaira } },
            operationToExecute: null,
            requiresListen: true
          };
        }

        if (beneficiary) {
          return {
            reply: isPidgin
              ? `I don see ${beneficiary.nickname || beneficiary.name}. How much you wan send?`
              : `Found ${beneficiary.nickname || beneficiary.name}. How much would you like to send?`,
            nextState: { step: "amount", pendingTransfer: { beneficiary } },
            operationToExecute: null,
            requiresListen: true
          };
        }

        return {
          reply: isPidgin ? "Who you wan send money give?" : "Who would you like to transfer to?",
          nextState: { step: "beneficiary", pendingTransfer: null },
          operationToExecute: null,
          requiresListen: true
        };
      }

      case OPERATIONS.TRANSACTION_HISTORY: {
        return {
          reply: "FETCH_TRANSACTION_HISTORY",
          nextState: { step: "idle", pendingTransfer: null },
          operationToExecute: { type: "GET_TRANSACTION_HISTORY", limit: 3 },
          requiresListen: true
        };
      }

      case OPERATIONS.HELP: {
        return {
          reply: isPidgin
            ? "You fit check your account balance, send money give saved beneficiary like Mama, or hear your recent transactions. Wetin you wan do?"
            : "You can ask to check your account balance, send money to a saved beneficiary like Mama, list your beneficiaries, or hear recent transactions. What would you like to do?",
          nextState: { step: "idle", pendingTransfer: null },
          operationToExecute: null,
          requiresListen: true
        };
      }

      default: {
        return {
          reply: isPidgin
            ? "I no really understand that one. You fit say check my balance, transfer to Mama, or show recent transactions."
            : "I did not quite understand that. You can say check my balance, transfer to Mama, or show recent transactions.",
          nextState: { step: "idle", pendingTransfer: null },
          operationToExecute: null,
          requiresListen: true
        };
      }
    }
  }
}
