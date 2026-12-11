# People Connect

A responsive people-discovery app built with React, Vite, Tailwind CSS, and Firebase. Every member has one personal account. Public profile browsing reads only the privacy-filtered `publicProfiles` collection; private account details live in owner-only `users` documents. Public posts are readable by anyone, but only their authors can edit or delete them. There is no seeded or mock community data.

## Local setup

1. Create a Firebase project and register a Web app.
2. Enable **Email/Password** in Authentication, configure the verification-email template and authorized domains, create a Cloud Firestore database, and enable Firebase Storage.
3. Copy `.env.example` to `.env.local` and add the Firebase Web app configuration values.
4. Deploy the Firestore and Storage rules and the required Firestore indexes from the `backend` directory:

   ```sh
   cd backend
   firebase deploy --project people-connect-dee79 --only firestore:rules,firestore:indexes,storage
   cd ..
   ```

5. Install dependencies and start Vite:

   ```sh
   npm install
   npm run dev
   ```

Firebase's web configuration is public client configuration, not an authorization boundary. Keep access control in the deployed Firebase rules. Configure Firebase Authentication email templates and your authorized domains before launch.

## Features

- Public profile discovery with search, location/interest filters, availability filtering, newest-first ordering, and cursor pagination.
- Personal email/password registration with required password confirmation and terms acceptance, unique usernames, email verification, password reset, logout, and persistent Firebase Auth sessions. Unverified members are limited to the email-verification screen.
- Private account dashboard with profile editing, Firebase Storage photo uploads, profile publishing/hiding, field-level visibility controls, private-by-default contact/schedule data, profile completion, and account deletion.
- A live public post feed. Signed-in verified members can publish posts; only the author can edit or delete a post. Visitors can read posts without signing in.
- Connection requests with accept, reject, cancel, reconnect after a declined/canceled request, connection removal, and real-time notifications.
- Account deletion with reauthentication and removal of profile, request, connection, and avatar data.

## Data and privacy model

- `users/{uid}`: personal account and profile fields readable only by that signed-in user. New accounts have the fixed ordinary-user role `user`; it grants no privileges. Updates require a verified email.
- `publicProfiles/{uid}`: a projection of fields individually approved by the profile owner. Public reads are allowed only while `isPublic` is true. Phone, email, and availability/schedule are private by default and included only when explicitly enabled.
- `usernames/{username}`: a transactionally reserved username claim that prevents duplicate usernames.
- `posts/{postId}`: public text posts. Verified users can create them; rules lock author identity and allow only the author to edit or delete.
- `connectionRequests/{senderId_recipientId}`: private to the sender and recipient; only the recipient can accept/reject and only the sender can cancel.
- `connections/{sortedParticipantIds}`: readable/removable by either participant; creation is tied by rules to an accepted request.
- `notifications/{notificationId}`: readable by the recipient and created only alongside a matching request or acceptance.
- `profilePictures/{uid}/avatar`: each verified user can upload or replace only their own image, limited to image content types and 5 MB.

The Firebase CLI configuration, rules, and indexes are in `backend/`. Deploy them from that directory. The browser Firebase initializer (`src/firebase/firebase.js`) and `.env.local` remain at the repository root/frontend boundary because Vite needs them to connect to Firebase. Firestore records and uploaded images live in Firebase Cloud, not in this repository. Do not launch publicly before verifying rules against your Firebase project and configuring production Authentication domains.

## Commands

- `npm run dev` — local development server
- `npm run build` — production build
- `npm run lint` — Oxlint
- `npm run preview` — preview the production build
- `npm run test:firebase` — exercise registration, verification, profile privacy, image upload, posts, and password reset against local Firebase emulators
