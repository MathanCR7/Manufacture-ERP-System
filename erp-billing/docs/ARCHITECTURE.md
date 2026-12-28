# Architecture

```mermaid
flowchart LR
    Admin["Admin Browser<br/>(Desktop / Tablet / Mobile)"]
    Nginx["Nginx Reverse Proxy<br/>(HTTPS / TLS)"]
    Web["React + Vite Frontend<br/>(Static dist or dev server)"]
    API["Node.js + Express API<br/>(:4000)"]
    DB[("Central PostgreSQL<br/>(11 tables only)")]
    SMTP["Gmail SMTP<br/>(OTP & Invoices)"]

    ERP1["ERP 1: Manufacturing<br/>(Isolated DB 1)"]
    ERP2["ERP 2: Food<br/>(Isolated DB 2)"]
    ERP3["ERP 3: Retail<br/>(Isolated DB 3)"]
    ERPN["ERP N: Future<br/>(Isolated DB N)"]

    Admin --> Nginx
    Nginx --> Web
    Nginx --> API
    API --> DB
    API --> SMTP

    ERP1 -- "POST /api/license/check<br/>(x-api-key)" --> API
    ERP2 -- "POST /api/license/check<br/>(x-api-key)" --> API
    ERP3 -- "POST /api/license/check<br/>(x-api-key)" --> API
    ERPN -- "POST /api/license/check<br/>(x-api-key)" --> API
```

## Database Tables (11)
| Table | Purpose |
| --- | --- |
| `admins` | Two (or more) admin logins with bcrypt password hashes only |
| `otps` | Hashed 6-digit single-use OTPs, 5-min expiry, max 5 attempts, 30s resend cooldown |
| `industries` | Industry catalog (Manufacturing, Food, Retail, plus future industries) |
| `erp_instances` | Hosted ERP registry, URL, non-secret DB note, status, SHA-256 API key hash + prefix |
| `roles` | Editable monthly pricing in integer paise (`0` = free), standard + custom roles |
| `customers` | Subscribed companies, GSTIN, billing cycle/method, base fee, discount, limits, grace days |
| `users` | One central account per person belonging to a company |
| `user_access` | Mapping `(userId, erpInstanceId)` -> `roleId` and `externalUserId` |
| `invoices` | Advance-billed invoices in integer paise, unique `activePeriodKey`, immutable `priceSnapshot` JSON |
| `payments` | Full/partial payment ledger (UPI, BANK, CASH, CARD, CHEQUE) |
| `audit_logs` | Admin sign-ins, pricing changes, invoice/payment/key events |

## Billing Rules
- **Integer paise**: Every currency value is stored as integer paise (`₹1 = 100 paise`).
- **Global (default)**: Each active user with at least one active ERP assignment is charged once at their highest-priced active role.
- **Per ERP**: Each active `user_access` assignment is charged separately at its role price.
- **Cycles**: Monthly = `1x`; Yearly = `12x` minus `yearlyDiscountPercent` applied to `(baseFee + userCharges) * 12`.
- **GST**: Calculated on `subtotal = baseFee + userCharges - discount` using `GST_PERCENT` (default `18%`).
- **Snapshots**: Each invoice persists its full `priceSnapshot` JSON (rates, role summary, user breakdown, terms, issuer details). Later role price changes never alter issued invoices.
- **Duplicate prevention**: `active_period_key` (`@unique`, cleared on `VOID`) prevents duplicate active invoices even under concurrent calls.
- **Advance billing & mid-period changes**: No proration — users added mid-period are billed from the next period's invoice.
- **User limits**: Active user count per company is enforced on user creation and reactivation inside a DB transaction.
- **Access blocking**: Checked in order: valid API key → ERP `ACTIVE` → assignment exists → access active → user active → company `ACTIVE` → no unpaid/partial invoice past `dueDate + graceDays` → subscription not expired past `graceDays`.
