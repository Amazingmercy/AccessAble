/**
 * Controlled Banking Operation Schemas
 *
 * Defines the strict, permitted operations an AI conversational model or dialogue engine
 * is allowed to interpret. The system disallows arbitrary backend calls or unstructured execution.
 */

export const OPERATIONS = {
  CHECK_BALANCE: "CHECK_BALANCE",
  LIST_BENEFICIARIES: "LIST_BENEFICIARIES",
  INITIATE_TRANSFER: "INITIATE_TRANSFER",
  CONFIRM_TRANSFER: "CONFIRM_TRANSFER",
  CANCEL_OPERATION: "CANCEL_OPERATION",
  TRANSACTION_HISTORY: "TRANSACTION_HISTORY",
  HELP: "HELP"
};

export const OPERATION_SCHEMAS = {
  [OPERATIONS.CHECK_BALANCE]: {
    name: "Check Account Balance",
    description: "Enquire about current available balance.",
    parameters: {},
    requiresConfirmation: false
  },
  [OPERATIONS.LIST_BENEFICIARIES]: {
    name: "List Saved Beneficiaries",
    description: "Retrieve and read aloud the customer's registered recipients.",
    parameters: {},
    requiresConfirmation: false
  },
  [OPERATIONS.INITIATE_TRANSFER]: {
    name: "Initiate Transfer",
    description: "Begin a transfer workflow to a saved beneficiary.",
    parameters: {
      beneficiaryNickname: { type: "string", required: false },
      amountNaira: { type: "number", required: false }
    },
    requiresConfirmation: true // MANDATORY explicit verbal confirmation before execution
  },
  [OPERATIONS.CONFIRM_TRANSFER]: {
    name: "Confirm Transfer",
    description: "Explicitly authorize the pending transfer after verbal readback.",
    parameters: {},
    requiresConfirmation: false
  },
  [OPERATIONS.CANCEL_OPERATION]: {
    name: "Cancel Operation",
    description: "Abort any active transfer or dialog.",
    parameters: {},
    requiresConfirmation: false
  },
  [OPERATIONS.TRANSACTION_HISTORY]: {
    name: "Transaction History",
    description: "Hear summary of recent debits and credits.",
    parameters: {
      limit: { type: "number", default: 3 }
    },
    requiresConfirmation: false
  },
  [OPERATIONS.HELP]: {
    name: "Help and Guidance",
    description: "Spoken guide on how to interact with AccessAble.",
    parameters: {},
    requiresConfirmation: false
  }
};
