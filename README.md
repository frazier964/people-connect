# People Connect

A responsive people-discovery app built with React, Vite, Tailwind CSS, and Firebase. Every member has one personal account. Public profile browsing reads only the privacy-filtered `publicProfiles` collection; private account details live in owner-only `users` documents. Public posts are readable by anyone, but only their authors can edit or delete them. There is no seeded or mock community data.

## Local setup

1. Create a Firebase project and register a Web app.
2. Enable **Email/Password** in Authentication, configure the verification email template and authorized domains, and create a Cloud Firestore database.
3. Create a Supabase Free project and three public Storage buckets: `community-profile-images` (5 MB; JPG/PNG/WebP), `community-post-images` (10 MB; JPEG/PNG/WebP/GIF), and `community-post-videos` (50 MB; MP4/WebM/QuickTime). The Free plan currently includes 1 GB of file storage, 500,000 Edge Function invocations, and 5 GB each of cached and uncached egress; inactive projects may pause after a week.
4. Copy `frontend/.env.example` to `frontend/.env.local`. Add the Firebase Web app settings and Supabase project URL and publishable key. Find the Supabase URL and publishable key under **Project Settings → API** in the Supabase dashboard. The publishable key is intended for browser use; never put a `service_role` or secret key in a `VITE_*` variable.
5. In one terminal, install and start the frontend:

   ```sh
   cd frontend
   npm install
   npm run dev
   ```

6. (Optional) Set up and start the Express API in a second terminal if you use its API routes:

   ```sh
   cd backend
   npm install
   copy .env.example .env
   npm run dev
   ```

   The API listens on port 5000 and reports logs in this terminal. For Firebase-backed routes, put a service account JSON file in `backend/` and set `FIREBASE_SERVICE_ACCOUNT_PATH=./serviceAccountKey.json` in `backend/.env`, or configure Application Default Credentials. The server can start without credentials, but Firebase-protected routes need them. The emulator smoke checks run with `npm test` from `backend/`.

   Membership checkout, account review, and payment review require the Express API and Firebase Admin credentials. Set `MPESA_PAYMENT_NUMBER=0114720935` and `SUPERADMIN_UID=<verified-official-firebase-uid>` in `backend/.env`; set `VITE_API_BASE_URL=http://localhost:5000` in `frontend/.env.local`. Set the Superadmin UID only from a trusted deployment environment. Provision the role with `npm run provision:superadmin` from `backend/` after configuring Firebase Admin credentials and the verified official account UID. This guarded command checks the official email and refuses to provision if another account already has the Superadmin claim.

   New accounts remain pending until the official Superadmin approves them; existing profiles without an account status are treated as approved. Only approved accounts can submit membership requests. The payment flow is a manual phone transfer: members send the exact package amount to the server-configured number, submit the receipt reference, and the Superadmin independently checks the official M-Pesa account before marking payment verified. Membership activation is a separate approval action, and duration starts when it is approved. A verified payment rejected for membership enters refund resolution. Do not approve from a user-submitted reference or screenshot alone. The destination is currently handled as a manual phone-number transfer; do not enable Daraja PayBill, Till, or STK Push APIs until the number's registered payment type is verified. Payment verification fails closed if the API is unavailable.

   Packages are Basic (KES 300/7 days), Premium (KES 500/7 days), VIP Weekly (KES 1,000/7 days), and VIP Monthly (KES 2,000/30 days). Payment records, references, subscriptions, audit entries, and account decisions are written by the backend. Transaction references are unique and submission alone never triggers membership. There is no separate plans table or pre-existing subscription/payment schema in this repository, so no schema migration is required. Deploy `backend/firestore.rules` and redeploy the `media` Supabase Edge Function after setting its `FIREBASE_PROJECT_ID` and `SUPERADMIN_UID` secrets.

   The Superadmin pages are `/superadmin/sign-in` and `/superadmin/dashboard`. The media Edge Function uses the same configured Superadmin UID to authorize moderation media deletion.

7. Deploy media signing once with the Supabase CLI. From the repository root, run `npx supabase login`, `npx supabase link --project-ref <your-supabase-project-ref>` (the project ref is the subdomain in your Supabase URL), `npx supabase secrets set FIREBASE_PROJECT_ID=people-connect-dee79`, and `npx supabase functions deploy media`. The function verifies Firebase ID tokens itself; Supabase provides its service-role key to the function runtime. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to Vercel's environment variables and redeploy. Deploy the updated Firestore rules with `npm --prefix backend run deploy`.

Firebase's web configuration is public client configuration, not an authorization boundary. Keep access control in the deployed Firebase rules. Configure Firebase Authentication email templates and your authorized domains before launch.

Existing media URLs stored in Firestore still point to Firebase Storage and are not copied automatically. Re-upload original files that are no longer accessible.
## Features

- Public profile discovery with search, location/interest filters, availability filtering, newest-first ordering, and cursor pagination.
- Personal email/password registration with required password confirmation and terms acceptance, unique usernames, email verification, password reset, logout, and persistent Firebase Auth sessions. Unverified members are limited to the email-verification screen.
- Mandatory account approval for new registrations; existing profiles without an account status are grandfathered as approved. Superadmin-only account decisions are recorded with reasons and audit history.
- Paid memberships (Basic KES 300/7 days, Premium KES 500/7 days, VIP Weekly KES 1,000/7 days, VIP Monthly KES 2,000/30 days) with a server-configured M-Pesa destination, manual renewal, distinct payment-verification and membership-approval stages, refund resolution, and expiry enforcement.
- A single Superadmin dashboard for account review, membership and payment approvals, post reports, and audit history. Access requires the configured Firebase custom claim and official verified account; public Superadmin registration is not available.
- Private account dashboard with profile editing, Supabase Storage photo uploads, profile publishing/hiding, field-level visibility controls, private-by-default contact/schedule data, profile completion, and account deletion.
- A live public post feed. Signed-in verified members can publish posts; only the author can edit or delete a post. Visitors can read posts without signing in.
- Connection requests with accept, reject, cancel, reconnect after a declined/canceled request, connection removal, and real-time notifications.
- Account deletion with reauthentication and removal of profile, request, connection, and Supabase media data.

## Data and privacy model

- `users/{uid}`: personal account and profile fields readable only by that signed-in user. New accounts have the fixed ordinary-user role `user` and pending account status; client updates cannot change account-decision metadata. Existing profiles without a status are treated as approved. Updates require a verified email.
- `publicProfiles/{uid}`: a projection of fields individually approved by the profile owner. Public reads are allowed only while `isPublic` is true. Phone, email, and availability/schedule are private by default and included only when explicitly enabled.
- `usernames/{username}`: a transactionally reserved username claim that prevents duplicate usernames.
- `posts/{postId}`: public text posts. Verified users can create them; rules lock author identity and allow only the author to edit or delete.
- `connectionRequests/{senderId_recipientId}`: private to the sender and recipient; only the recipient can accept/reject and only the sender can cancel.
- `connections/{sortedParticipantIds}`: readable/removable by either participant; creation is tied by rules to an accepted request.
- `notifications/{notificationId}`: readable by the recipient and created only alongside a matching request or acceptance.
- `profilePictures/{uid}/avatar`: each verified user can upload or replace only their own image, limited to image content types and 5 MB.

The Express API, API routes, Firebase Admin setup, CLI configuration, rules, indexes, and backend dependencies are in `backend/`. Frontend code, assets, and frontend dependencies are in `frontend/`. Run `npm run dev` in `frontend/` for Vite and in `backend/` for the API. Run `npm run dev:emulators` in `backend/` to start local Firebase emulators. Firestore records and uploaded images live in Firebase Cloud, not in this repository. Do not launch publicly before verifying rules against your Firebase project and configuring production Authentication domains.

## Commands

- In `frontend/`: `npm run dev`, `npm run build`, `npm run lint`, `npm run preview`, `npm run test:firebase`
- In `backend/`: `npm run dev` starts the Express API; `npm run dev:emulators` starts Auth, Firestore, and Storage emulators; `npm run deploy` deploys rules and indexes; `npm run test:unit` runs membership pricing/expiry unit tests; `npm test` runs unit tests and Firebase emulator smoke/security checks


