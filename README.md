# AccessAble Banking — Voice-first PWA prototype

A refreshed prototype with a professional bank dashboard, NFC activation links, a voice-first customer PWA, passkey/biometric authentication, and simulated banking operations.

## Apps
- `server/` — Express API + SQLite database powered by `sql.js` (no native C++ build toolchain required).
- `dashboard/` — React + Vite bank staff dashboard.
- `customer-pwa/` — React + Vite installable customer PWA.

## Requirements
- Node.js 20.19+ or 22.12+ (Node 24 is suitable).
- Chrome/Chromium recommended for speech recognition.
- HTTPS for phone-based passkeys, microphone access and PWA installation. `localhost` is treated as a secure context for PC development.

## Install
Open three PowerShell windows.

### 1. API
```powershell
cd server
Copy-Item .env.example .env
npm install
npm run dev
```
API: `http://localhost:4000`

### 2. Dashboard
```powershell
cd dashboard
Copy-Item .env.example .env
npm install
npm run dev
```
Dashboard: `http://localhost:5173`

### 3. Customer PWA
```powershell
cd customer-pwa
Copy-Item .env.example .env
npm install
npm run dev -- --port 5174
```
PWA: `http://localhost:5174`

The API seeds two demo customers:
- Emeka Nwosu — `AB-1002`
- John Okafor — `AB-1001`

No PIN is used. On first activation, the customer registers a passkey on their phone. On later visits, the phone requests passkey authentication. A platform authenticator is preferred and user verification is required.

## Important biometric limitation
WebAuthn/passkeys use the phone's built-in authenticator. Depending on device/browser configuration, Android may verify using fingerprint, face, or device screen lock. A web app cannot reliably demand fingerprint specifically or receive fingerprint data. The server receives and verifies cryptographic proof, never the biometric itself.

## NFC
The dashboard creates a unique activation URL. Write that URL to an NTAG215 as an NDEF URL record using an NFC writing app. Keep tags rewritable during development. The tag stores only an opaque activation token, not account details or credentials.

## Architecture & Modular Design

The backend is organized into clean, enterprise-grade layers:
- `server/src/banking/`: **Core Banking Adapter Layer**. Defines the `BankingAdapterInterface` (`IBankingAdapter`) and provides `SimulatedBankingAdapter` with idempotency, ledger transactions, and reference generation. Ready to plug into live financial APIs (Open Banking Nigeria, NIBSS, Finacle) via approved bank credentials.
- `server/src/ai/`: **Conversational Banking & Dialogue Engine**. Controlled operation schemas (`BankingOperationSchemas.js`), multilingual intent classifier (`IntentParser.js`), and dialogue state manager (`DialogueManager.js`) supporting English and Nigerian Pidgin with mandatory verbal readback before financial execution.
- `server/src/middleware/`: Staff authentication & RBAC (`staffAuth.js`), customer JWT authentication (`auth.js`), in-memory sliding window rate limiting (`rateLimiter.js`), and centralized error handling (`errorHandler.js`).
- `server/src/services/`: Business services for Customer management, Beneficiary CRUD, Core Banking Transfers, and Tamper-Evident Audit Logging (`AuditService.js`).
- `server/src/routes/`: Route modules for health, staff operations, customer management, beneficiaries, NFC activation, WebAuthn, and customer voice commands.

## Voice interaction & Nigerian Pidgin

After successful authentication, the customer PWA starts a spoken welcome and listens for natural speech commands in either **English** or **Nigerian Pidgin**:
- "Check my balance" / "how much dey inside my account" / "wetin be my balance"
- "Who are my beneficiaries" / "who dey my list" / "who I fit send"
- "Send five thousand naira to Mama" / "I wan send 5k give Mama"
- "Confirm transfer" / "oya send am" / "sharp sharp"
- "Cancel" / "leave am" / "no do am"

The dialogue manager strictly validates missing parameters, matches saved beneficiaries (with Nigerian nickname synonyms e.g. Mama, Mummy, Mother), performs mandatory verbal readback, and only triggers transfer execution upon explicit customer confirmation. The AI model never independently authorizes transactions.

## Automated Testing

Two comprehensive automated test suites verify the complete system:
```powershell
# 1. Core integration tests (18 tests covering all baseline workflows)
node test-all.js

# 2. Extended enterprise tests (11 tests covering Banking Adapter, Pidgin NLP, Audit logs, Token revocation, Idempotency & Soft Deletion)
node test-extended.js
```

## LAN / phone testing
For a basic LAN test, use the computer's Wi-Fi IPv4 address instead of `localhost`, bind Vite to `0.0.0.0`, and update the `.env` URLs in all three apps. For passkeys, microphone access and installability on a phone, deploy behind HTTPS (or use a trusted HTTPS development tunnel). Plain LAN HTTP is not sufficient.

## Prototype safety
- All balances and transfers are simulated.
- Do not connect this prototype to a real bank.
- Do not put real customer data or real biometric data in the demo.
- The dashboard has demo-only staff access and must not be exposed publicly.
- WebAuthn challenges are held in memory for this prototype; use a persistent, distributed challenge store and hardened session/device lifecycle before production.
