# Security Specification: PrintDesk

## 1. Data Invariants
1. **Shop Ownership**: Every `/shops/{shopId}` document is editable strictly by the verified shop admin (`hudamedicals.sevenwells@gmail.com` with `email_verified == true` or presence in `/admins/{uid}`).
2. **Job Relational Integrity**: Every `/shops/{shopId}/jobs/{jobId}` document must reference an existing shop parent (`shopId` matches path), match `jobId` to doc ID, and keep `customerId`, `shopId`, `jobId`, and `createdAt` immutable after creation.
3. **Zero PII in Queue Documents**: Print jobs never store customer email addresses, phone numbers, or street addresses—only a display label (`customerName`), token, and pickup OTP.
4. **Tiered Identity Transitions**:
   - **Customer (creator)**: Can read only their own jobs (`resource.data.customerId == request.auth.uid`), create jobs starting strictly with `status == 'queued'`, `paymentStatus == 'unpaid'`, `source == 'qr'`, and cancel their own job strictly while `status == 'queued'`.
   - **Shop Admin**: Can list/read all jobs, log `'counter'` walk-in jobs, advance print status, mark payment status `'paid'`/`'unpaid'`, or correct states.
5. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Admin Email Spoof**: Request with `email: "hudamedicals.sevenwells@gmail.com"` and `email_verified: false` updating `/shops/main`. Must return `PERMISSION_DENIED`.
2. **Customer Privilege Escalation (Pre-Paid Job)**: Customer creates a job with `paymentStatus: "paid"`. Must return `PERMISSION_DENIED`.
3. **Customer Status Skip**: Customer creates a job with `status: "ready"`. Must return `PERMISSION_DENIED`.
4. **Identity Spoofing on Create**: Customer creates a job with `customerId: "victim-uid"`. Must return `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: Customer creates a job containing extra key `isApproved: true`. Must return `PERMISSION_DENIED`.
6. **Cross-Customer Read / Scrape**: Customer A runs `list` on `/shops/main/jobs` without `where('customerId', '==', uidA)`. Must return `PERMISSION_DENIED`.
7. **Customer Marking Own Job Paid**: Customer updates `paymentStatus` to `"paid"` on their own job. Must return `PERMISSION_DENIED`.
8. **Customer Cancelling Already-Printing Job**: Customer updates `status` to `"cancelled"` when existing `status == "printing"`. Must return `PERMISSION_DENIED`.
9. **Terminal State Overwrite by Non-Admin**: Updating a job whose `status == "completed"`. Must return `PERMISSION_DENIED`.
10. **Path Variable Poisoning**: Creating `/shops/main/jobs/bad$id!with/junk` or >128-char ID. Must return `PERMISSION_DENIED`.
11. **Value Poisoning (Oversized String / Negative Copies)**: Creating a job with `copies: 0` or `fileName` > 160 chars or `notes` > 300 chars. Must return `PERMISSION_DENIED`.
12. **Client Timestamp Tampering**: Creating a job with `createdAt` set to a forged past timestamp instead of `request.time`. Must return `PERMISSION_DENIED`.
