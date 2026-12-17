# Marketplace system diagrams

Target architecture for the retained enterprise requirements. Existing services remain; new domain modules are marked proposed. Arrows crossing the Provider or Browser boundaries are untrusted until authenticated and validated. Events use durable inbox/outbox and idempotent consumers; failures remain visible and retryable.

## 1 Overall service architecture

```mermaid
flowchart LR
  subgraph Browser[Untrusted browser]
    Buyer[Marketplace and library]
    Seller[Seller Center - proposed]
    AdminUI[Admin console]
  end
  subgraph Platform[QuizFocus service boundary]
    GW[Existing Gateway - authentication and admission]
    Auth[Existing Auth - sessions and proposed email proof]
    MP[Existing Marketplace - new seller and finance modules]
    Q[Existing Quiz and Attempt - licensed content]
    Media[Existing Media and Parser - scan and signed delivery]
    Admin[Existing Admin - delegated permissions and cases]
    Analytics[Existing Analytics - safe projections]
    Notify[Existing Social and Message - notifications]
    DB[(MongoDB - module ownership and transactions)]
  end
  subgraph External[Payment and verification provider boundary]
    Provider[Hosted KYC and checkout - verified webhooks]
  end
  Buyer & Seller & AdminUI --> GW
  GW --> Auth & MP & Q & Media & Admin & Analytics
  MP -->|Permission delegation| Admin
  MP -->|Owned source references| Q & Media
  MP -->|Provider adapter - existing test Stripe| Provider
  Provider -->|Signature and identity verification| MP
  MP -->|Durable outbox with retries| Analytics & Notify
  MP & Auth & Q & Media & Admin --> DB
```

## 2 Buyer-to-seller registration and approval

```mermaid
stateDiagram-v2
  [*] --> Buyer
  Buyer --> DRAFT: Explicit Become a Seller
  DRAFT --> SUBMITTED: Policy complete and email verified
  SUBMITTED --> UNDER_REVIEW: Automated checks and review claim
  UNDER_REVIEW --> ACTION_REQUIRED: Reason and missing fields
  UNDER_REVIEW --> REJECTED: Reason and appeal route
  UNDER_REVIEW --> APPROVED: Authorized human decision - no self-review
  ACTION_REQUIRED --> SUBMITTED: Revised version and validation
  REJECTED --> UNDER_REVIEW: Authorized appeal review
  DRAFT --> WITHDRAWN: Applicant withdrawal
  SUBMITTED --> WITHDRAWN: Applicant withdrawal
  ACTION_REQUIRED --> WITHDRAWN: Applicant withdrawal
  WITHDRAWN --> DRAFT: Explicit restart
  APPROVED --> SellerCenter: ACTIVE seller account - payout separate
```

## 3 Verification and payout onboarding

```mermaid
flowchart TD
  App[Marketplace applicant] --> Policy[Country and seller-type policy]
  Policy --> Email[Auth-owned email verification]
  Email --> Risk[Session freshness and risk checks]
  Risk --> Hosted[Provider-hosted identity and bank onboarding]
  Hosted --> Return[Browser return - no proof]
  Hosted --> Event[Signed provider event or authoritative retrieval]
  Event --> Check{Provider account and environment match?}
  Check -->|No| Reject[Reject and audit - no activation]
  Check -->|Yes| Refs[Store evidence references and requirements only]
  Refs --> Identity[Identity review eligibility]
  Refs --> Payout[Payout status pending or active or restricted]
  Identity --> Human[Independent seller approval]
  Human --> Capability[Approved ACTIVE seller capability]
  Payout --> PaidGate[Paid-sales eligibility gate]
  Capability --> PaidGate
  Return --> Status[Read verified status or retry pending]
```

## 4 Product creation, review and publication

```mermaid
flowchart TD
  Seller[Approved ACTIVE seller] --> Draft[Private listing draft]
  Draft --> Sources[Existing owned Quiz or ready scanned Media]
  Sources --> Validate[Metadata and license and ownership validation]
  Validate --> Submit[Immutable submission revision]
  Submit --> Review[Admin content permission and current version]
  Review -->|Needs changes| Revise[Draft with feedback]
  Revise --> Validate
  Review -->|Reject| Rejected[Reason and appeal]
  Review -->|Approve| Gate[Recheck seller and content approval]
  Gate --> Publish[Published immutable listing version]
  Publish --> Purchase[Purchase locks licensed version]
  Publish --> Archive[Archive stops new sales]
  Archive --> Preserve[Keep past licenses and source content]
  Rejected -->|Appeal upheld| Review
```

## 5 Checkout and payment confirmation

```mermaid
sequenceDiagram
  actor Buyer
  participant API as Marketplace API
  participant DB as Order and inbox database
  participant Pay as External payment provider
  participant Worker as Recovery worker
  Buyer->>API: Owned cart and idempotency key
  API->>DB: Reserve server-priced immutable terms
  alt Free acquisition
    API->>DB: Existing free entitlement path
  else Eligible paid flow
    API->>Pay: Hosted checkout with stable provider key
    Pay-->>Buyer: Hosted payment
    Buyer->>API: Return URL - status read only
    Pay->>API: Signed event
    API->>DB: Inbox dedupe by provider and environment and event
    API->>Pay: Verify authoritative identity and captured totals
    API->>DB: Transaction - capture and journal and license intent and outbox
    alt Delivery interrupted
      Worker->>DB: Retry pending license intent without recapture
    end
    alt Webhook delayed
      Worker->>Pay: Reconcile existing checkout
      Worker->>DB: Same conditional verified transition
    end
  end
```

## 6 Multi-seller order and commission allocation

```mermaid
flowchart TD
  Cart[Buyer cart - proposed] --> Currency{Single supported currency?}
  Currency -->|No| Deny[Reject unsupported flow]
  Currency -->|Yes| Capability{Provider and all sellers eligible?}
  Capability -->|No| Deny
  Capability -->|Yes| Snap[Order items snapshot product versions and price]
  Snap --> Rules[Versioned commission and tax and discount policy]
  Rules --> Allocation[Deterministic integer allocation and remainder rule]
  Allocation --> A[Seller A payable and item fees]
  Allocation --> B[Seller B payable and item fees]
  A & B --> Balance[Validate items equal order capture per currency]
  Balance --> Journal[Atomic balanced journal and transfer intents]
  Journal --> Retry[Idempotent provider operations - reconcile unknown outcomes]
```

## 7 Transfer and bank payout reconciliation

```mermaid
flowchart LR
  Capture[Verified captured payment] --> Journal[Balanced clearing and payable journal]
  Journal --> Eligible{Approved settlement policy and seller eligible?}
  Eligible -->|No| Hold[Unsettled payable with reason - no invented escrow]
  Eligible -->|Yes| Reserve[Atomic allocation reservation and unique transfer key]
  Reserve --> Transfer[Provider transfer request]
  Transfer --> Unknown[Timeout or failure - reconcile same operation]
  Unknown --> Confirm[Provider-confirmed transfer]
  Transfer --> Confirm
  Confirm --> Post[Transfer journal - distinct from bank payout]
  Post --> Payout[Provider bank payout event]
  Payout --> Reconcile[Provider statements and daily reconciliation]
  Reconcile --> Match[Matched payout record and audit]
  Reconcile --> Case[Discrepancy case and alert - manual review]
```

## 8 Ratings and reputation

```mermaid
flowchart TD
  Customer[Authenticated customer] --> Eligible{Verified eligible purchase and not self-review?}
  Eligible -->|No| Denied[Reject and record safe abuse signal]
  Eligible -->|Yes| Product[Product review - unique buyer and purchased item]
  Eligible -->|Yes| Seller[Separate seller review]
  Product & Seller --> Moderation[Versioned edit and moderation policy]
  Moderation --> Public[Approved text and rating distribution]
  Public --> Rank[Sample-size-aware reputation ranking]
  Moderation --> Private[Private fraud signals and coordinated abuse review]
  Public --> Response[Seller response - cannot edit buyer review]
  Public --> Report[Report and appeal with removal reasons]
```

## 9 Refund and dispute lifecycle

```mermaid
flowchart TD
  Claim[Buyer complaint or provider dispute] --> Ticket[Owned case and evidence and deadlines]
  Ticket --> Responses[Buyer and seller responses - permission checked]
  Responses --> Decision[Policy and authorized admin or seller decision]
  Decision --> Deny[Reason and appeal]
  Decision --> Reserve[Atomic refundable item amount reservation]
  Reserve --> Provider[Idempotent provider refund or reversal]
  Provider --> Pending[Unknown outcome - retry reconciliation]
  Provider --> Confirmed[Verified successful refund]
  Pending --> Confirmed
  Confirmed --> Journal[Compensating journal and commission adjustments]
  Journal --> Entitlement[Explicit per-item preserve or restrict or revoke policy]
  Journal --> Balance[Reverse eligible transfer or record negative payable]
  Balance --> Ops[Settlement recovery case without deleting debt or audit]
```

## 10 Seller suspension and appeals

```mermaid
flowchart TD
  Signals[Private health metrics and substantiated violations] --> Review[Proportional policy review and evidence]
  Review --> Warning[Warning with corrective actions]
  Review --> Restricted[RESTRICTED - block relevant capabilities]
  Restricted --> Suspended[SUSPENDED - stop new sales and publication]
  Suspended --> Closed[CLOSED - retained history and obligations]
  Warning & Restricted & Suspended & Closed --> Appeal[Seller appeal with deadline and evidence]
  Appeal --> Human[Authorized independent reviewer]
  Human --> Uphold[Uphold with reason]
  Human --> Restore[Reactivation conditions and ACTIVE decision]
  Suspended & Closed --> Buyers[Preserve existing purchases and explicit takedown policy]
  Suspended & Closed --> Finance[Reconcile refunds and outstanding settlements]
```

## 11 Database entity relationships

```mermaid
erDiagram
  User ||--o| SellerApplication : applies
  SellerApplication ||--o| SellerAccount : approval_activates
  SellerAccount ||--|| SellerStore : owns
  SellerAccount ||--o{ SellerVerification : references
  SellerAccount ||--o{ SellerPayoutAccountReference : links
  SellerAccount ||--o{ Listing : owns
  Listing ||--o{ ListingVersion : versions
  ListingVersion ||--|{ ProductAsset : references
  User ||--o{ Order : buys
  Order ||--|{ OrderItem : contains
  OrderItem }o--|| ListingVersion : snapshots
  Order ||--o{ Payment : confirms
  OrderItem ||--o{ Refund : adjusts
  OrderItem ||--o{ Entitlement : licenses
  Payment ||--|{ LedgerEntry : journals
  Refund ||--|{ LedgerEntry : reverses
  SellerAccount ||--o{ Transfer : allocated
  SellerAccount ||--o{ Payout : bank_settlement
  Transfer ||--|{ LedgerEntry : posts
  Payout ||--|{ LedgerEntry : reconciles
  OrderItem ||--o| ProductReview : eligible_for
  OrderItem ||--o| SellerReview : separate_review
  SellerAccount ||--o{ SellerMetrics : projects
  OrderItem ||--o{ Dispute : contested
  OrderItem ||--o{ SupportTicket : supported
  SellerApplication ||--o{ ModerationCase : reviewed
  SellerAccount ||--o{ SellerNotification : informed
  SellerAccount ||--o{ AuditEvent : audited
```

## 12 API calls and asynchronous event sequence

```mermaid
sequenceDiagram
  actor Applicant
  participant GW as Gateway
  participant MP as Marketplace application services
  participant Auth as Auth email/session owner
  participant Admin as Authorized Admin
  participant DB as Owned records and embedded outbox
  participant Social as Existing notification consumer
  Applicant->>GW: Save application with expected version
  GW->>MP: Validated session and bounded request
  MP->>Auth: Verify current account and email proof
  MP->>DB: CAS save encrypted draft
  Applicant->>GW: Submit complete current revision
  GW->>MP: CSRF and authorization
  MP->>DB: Immutable submission and pending event atomically
  MP-->>Applicant: Submitted safe status
  Admin->>MP: Decision with explicit permission and expected version
  MP->>DB: CAS decision and activation plus outbox
  loop Until acknowledged or dead-lettered
    MP->>Social: Signed safe event and stable event ID
    Social->>Social: Inbox dedupe and authorized recipient
    Social-->>MP: Acknowledge durable acceptance
  end
  MP->>DB: Mark delivery acknowledged
  Note over MP,DB: Storage or delivery failure never manufactures approval or sends private KYC fields
```
