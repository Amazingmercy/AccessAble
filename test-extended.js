// Extended Automated Test Suite for AccessAble Banking (New Enterprise Capabilities)
import assert from "node:assert";

const API = "http://localhost:4000";

async function runExtendedTests() {
  console.log("=== STARTING EXTENDED TEST SUITE FOR NEW ENTERPRISE CAPABILITIES ===\n");

  // 1. Audit Logs Endpoint
  console.log("Test E1: Audit Logs Querying");
  const auditRes = await fetch(`${API}/api/dashboard/audit-logs`);
  assert.strictEqual(auditRes.status, 200, "Audit logs should return 200");
  const logs = await auditRes.json();
  assert(Array.isArray(logs), "Audit logs should be an array");
  assert(logs.length > 0, "There should be recorded audit logs");
  console.log(`✔ Audit logs verified. Found ${logs.length} logged actions. Latest: [${logs[0].action}] by ${logs[0].actorId}`);

  // 2. Register customer for extended testing
  console.log("\nTest E2: Register test customer with Pidgin beneficiaries");
  const testAccount = "AB-EXT-" + Math.floor(Math.random() * 9000 + 1000);
  const regRes = await fetch(`${API}/api/customers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Chukwudi Eze",
      accountNumber: testAccount,
      balance: 100000, // ₦100,000
      beneficiaries: [
        { nickname: "Mama", accountHolderName: "Nkechi Eze", accountNumber: "1234567890", bankName: "Zenith Bank" },
        { nickname: "Brother", accountHolderName: "Emeka Eze", accountNumber: "0987654321", bankName: "GTBank" }
      ]
    })
  });
  assert.strictEqual(regRes.status, 201);
  const regData = await regRes.json();
  const customerId = regData.customer.id;
  const token = regData.activationUrl.split("/activate/")[1];
  console.log("✔ Customer registered:", regData.customer.name, "ID:", customerId);

  // 3. Authenticate customer
  console.log("\nTest E3: Customer authentication session");
  const authRes = await fetch(`${API}/api/auth/fallback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token })
  });
  assert.strictEqual(authRes.status, 200);
  const sessionToken = (await authRes.json()).token;
  console.log("✔ Customer authenticated.");

  // 4. Test AI Conversational Engine (English & Nigerian Pidgin)
  console.log("\nTest E4: AI Conversational Engine — Check Balance (English)");
  const aiBalRes = await fetch(`${API}/api/me/ai/dialog`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ text: "Check my account balance" })
  });
  assert.strictEqual(aiBalRes.status, 200);
  const aiBal = await aiBalRes.json();
  assert(aiBal.reply.includes("₦100,000.00"), "Balance should be announced in reply");
  console.log("✔ Balance announced:", aiBal.reply);

  console.log("\nTest E5: AI Conversational Engine — Check Balance (Nigerian Pidgin)");
  const aiPidginRes = await fetch(`${API}/api/me/ai/dialog`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ text: "how much dey inside my account" })
  });
  assert.strictEqual(aiPidginRes.status, 200);
  const aiPidgin = await aiPidginRes.json();
  assert(aiPidgin.reply.includes("₦100,000.00"), "Pidgin balance should include formatted naira");
  console.log("✔ Pidgin reply verified:", aiPidgin.reply);

  console.log("\nTest E6: AI Conversational Engine — List Beneficiaries (Nigerian Pidgin: 'who dey my list')");
  const aiBenRes = await fetch(`${API}/api/me/ai/dialog`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ text: "who dey my list" })
  });
  assert.strictEqual(aiBenRes.status, 200);
  const aiBen = await aiBenRes.json();
  assert(aiBen.reply.includes("Mama"), "Beneficiaries list should contain Mama");
  console.log("✔ Pidgin beneficiaries list verified:", aiBen.reply);

  console.log("\nTest E7: AI Conversational Engine — Initiate Transfer & Mandatory Verbal Readback");
  const aiTxRes = await fetch(`${API}/api/me/ai/dialog`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ text: "I wan send 5k give Mama" })
  });
  assert.strictEqual(aiTxRes.status, 200);
  const aiTx = await aiTxRes.json();
  assert.strictEqual(aiTx.nextState.step, "confirm", "Should require confirmation step");
  assert(aiTx.reply.includes("Mama") && aiTx.reply.includes("₦5,000.00"), "Must read back recipient and amount");
  console.log("✔ Verbal readback before confirmation verified:", aiTx.reply);

  console.log("\nTest E8: AI Conversational Engine — Confirm Transfer with Pidgin 'oya send am'");
  const aiConfirmRes = await fetch(`${API}/api/me/ai/dialog`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ text: "oya send am", dialogState: aiTx.nextState })
  });
  assert.strictEqual(aiConfirmRes.status, 200);
  const aiConfirm = await aiConfirmRes.json();
  assert(aiConfirm.executionResult && aiConfirm.executionResult.success, "Transfer should have executed successfully");
  assert(aiConfirm.reply.includes("successful"), "Spoken response must confirm success");
  console.log("✔ Pidgin transfer confirmed & executed. Reference:", aiConfirm.executionResult.reference);

  // 5. Transfer Idempotency & Duplicate Prevention
  console.log("\nTest E9: Idempotency Key Duplicate Prevention");
  const mamaBen = (await (await fetch(`${API}/api/me/beneficiaries`, { headers: { Authorization: `Bearer ${sessionToken}` } })).json())
    .find(b => b.nickname === "Mama");

  const idempotencyKey = "IDEMP-" + Math.random().toString(36).substring(2, 12);
  const tx1 = await fetch(`${API}/api/me/transfer`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}`, "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ beneficiaryId: mamaBen.id, amount: 2000 })
  });
  assert.strictEqual(tx1.status, 200);
  const tx1Data = await tx1.json();
  const originalRef = tx1Data.reference;
  const originalBal = tx1Data.balance;

  // Replay request with exact same Idempotency-Key
  const tx2 = await fetch(`${API}/api/me/transfer`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}`, "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ beneficiaryId: mamaBen.id, amount: 2000 })
  });
  assert.strictEqual(tx2.status, 200);
  const tx2Data = await tx2.json();
  assert.strictEqual(tx2Data.reference, originalRef, "Replayed transfer must return exact original reference");
  assert.strictEqual(tx2Data.balance, originalBal, "Replayed transfer must NOT debit the account a second time!");
  console.log("✔ Idempotency confirmed: Zero duplicate debit occurred on replayed request.");

  // 6. Token Revocation & Replacement Lifecycle
  console.log("\nTest E10: NFC Token Revocation & Replacement");
  const regenRes = await fetch(`${API}/api/customers/${customerId}/regenerate-token`, { method: "POST" });
  assert.strictEqual(regenRes.status, 200);
  const regenData = await regenRes.json();
  const newToken = regenData.token;
  assert(newToken !== token, "New token must be distinct from old token");

  // Old token resolution should now be rejected or return 404/403
  const oldTokenRes = await fetch(`${API}/api/activate/${token}`);
  assert(oldTokenRes.status === 403 || oldTokenRes.status === 404, "Revoked token must be rejected");

  // New token resolution should succeed
  const newTokenRes = await fetch(`${API}/api/activate/${newToken}`);
  assert.strictEqual(newTokenRes.status, 200, "New token must resolve cleanly");
  console.log("✔ NFC tag replacement lifecycle verified. Old tag safely revoked.");

  // 7. Soft Deletion of Customer
  console.log("\nTest E11: Soft Deletion of Customer");
  const delCustRes = await fetch(`${API}/api/customers/${customerId}`, { method: "DELETE" });
  assert.strictEqual(delCustRes.status, 200);

  // Soft-deleted customer should not appear in default list
  const activeCusts = await (await fetch(`${API}/api/customers`)).json();
  assert(!activeCusts.some(c => c.id === customerId), "Soft-deleted customer must be excluded from default active list");

  // But historical transactions must remain preserved for audit compliance
  const dashTxs = await (await fetch(`${API}/api/dashboard/transactions`)).json();
  const foundTx = dashTxs.find(t => t.reference === originalRef);
  assert(foundTx, "Transactions of soft-deleted customer must remain in audit history!");
  console.log("✔ Customer soft-deleted cleanly while preserving full transaction and audit ledger.");

  console.log("\n=======================================================");
  console.log("ALL EXTENDED TESTS COMPLETED WITH 100% PASS RATE!");
  console.log("=======================================================");
}

runExtendedTests().catch(err => {
  console.error("\n❌ EXTENDED TEST SUITE FAILED:", err);
  process.exit(1);
});
